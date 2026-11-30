import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { sharedHybridRetriever } from './src/server/hybridRetriever';
import {
  BRAND_UPDATES_TRACKER,
  findBrandReleaseOrUpdateInfo,
  getAllBrandsUpdatesSummary,
} from './src/data/brandUpdatesTracker';
import { analyzeCustomerSentiment } from './src/utils/sentimentAnalyzer';
import {
  buildInternalVsExternalPriceReply,
  buildPhoneComparisonReply,
  resolvePhoneEntities,
} from './src/utils/phoneIntelligence';
import {
  buildSanitizedIncident,
  createInitialModuleHealth,
  evaluateCircuitBreaker,
  getExponentialBackoffMs,
  recordModuleFailure,
  recordModuleSuccess,
  sanitizeIncidentText,
} from './src/utils/selfRecovery';
import {
  EGYPTIAN_100K_EXPECTED_COUNT,
  ensureEgyptian100kCorpus,
  getEgyptian100kStats,
  searchEgyptian100kCorpus,
} from './src/data/egyptian100kCorpus';
import {
  MAIN_DISCOVERY_OPTIONS,
  detectNeedsDiscoveryPrompt,
} from './src/utils/needsDiscovery';
import {
  lookupScannedFallbackProduct,
  parseScannedProductJson,
} from './src/utils/productScanner';
import type {
  GivyKnowledgeCategory,
  GroundingSource,
  IncidentReport,
  KnowledgeReviewStatus,
} from './src/types/givy';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

const serverHealth = createInitialModuleHealth();
const incidentLog: IncidentReport[] = [];

function logServerIncident(report: IncidentReport) {
  incidentLog.unshift(report);
  if (incidentLog.length > 100) incidentLog.length = 100;
}

function shouldUseGoogleSearchGrounding(
  query: string,
  intentHint?: string,
  unavailableModel?: string
): boolean {
  if (
    intentHint === 'external_market_price' ||
    intentHint === 'unavailable_external_lookup' ||
    intentHint === 'brand_release_update' ||
    intentHint === 'general_knowledge' ||
    Boolean(unavailableModel)
  ) {
    return true;
  }
  const q = query.toLowerCase();
  if (
    /بره المحل|في السوق|سعره بره|استرشادي|تحديث|هينزل|موعد نزول|تاريخ|android|ios|one ui|hyperos|coloros|أحدث|جديد|launch|release|pixel|iphone|galaxy|xiaomi|oppo|vivo|honor|realme|nothing|2025|2026|2027|اليوم|الآن|الدولار|نتيجة|أخبار|اخبار|who won|latest|price outside|explain|what is|how to/i.test(
      q
    )
  ) {
    return true;
  }
  // Enable Google Search for any open-ended unknown query (>2 words) so Givy can always search Google if needed
  return q.trim().split(/\s+/).length >= 3;
}

async function callGeminiWithRecovery(params: {
  apiKey: string;
  contents: Array<{ role: 'user' | 'model'; parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> }>;
  systemInstruction: string;
  useGrounding: boolean;
  thinkingBudget?: number;
  timeoutMs?: number;
}) {
  const cb = evaluateCircuitBreaker(serverHealth.gemini_api);
  serverHealth.gemini_api = cb.nextState;
  if (!cb.allowAttempt) {
    throw new Error('GEMINI_CIRCUIT_OPEN');
  }

  const ai = new GoogleGenAI({
    apiKey: params.apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const maxAttempts = 2;
  const timeoutMs = params.timeoutMs ?? 8_000;
  let lastErr: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const startMs = Date.now();
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
      const result = await Promise.race([
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: params.contents,
          config: {
            systemInstruction: params.systemInstruction,
            thinkingConfig: { thinkingBudget: params.thinkingBudget ?? 0 },
            ...(params.useGrounding ? { tools: [{ googleSearch: {} }] } : {}),
          },
        }),
        new Promise<never>((_, reject) => {
          controller.signal.addEventListener('abort', () => reject(new Error('GEMINI_TIMEOUT')));
        }),
      ]);
      clearTimeout(timeoutId);

      serverHealth.gemini_api = recordModuleSuccess(
        serverHealth.gemini_api,
        Date.now() - startMs
      );
      return result;
    } catch (err) {
      lastErr = err;
      const errMsg = err instanceof Error ? err.message : 'GEMINI_ERR';
      serverHealth.gemini_api = recordModuleFailure(
        serverHealth.gemini_api,
        errMsg.slice(0, 48)
      );
      const isNonRetryableQuotaOrAuth = /429|RESOURCE_EXHAUSTED|403|PERMISSION_DENIED/i.test(errMsg);
      if (!isNonRetryableQuotaOrAuth && attempt < maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, getExponentialBackoffMs(attempt, 200, 700)));
      } else {
        break;
      }
    }
  }

  throw lastErr;
}

async function startServer() {
  const app = express();
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader(
      'Permissions-Policy',
      'camera=(self), microphone=(self), speaker-selection=(self), autoplay=(self)'
    );
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });
  app.use(express.json({ limit: '6mb' }));

  // Pre-warm both the 10,550-record hybrid retriever and 106,000+ Egyptian corpus at boot
  try {
    const stats = sharedHybridRetriever.getStats();
    ensureEgyptian100kCorpus();
    serverHealth.kb_retrieval = recordModuleSuccess(serverHealth.kb_retrieval, stats.buildDurationMs);
  } catch (err) {
    serverHealth.kb_retrieval = recordModuleFailure(
      serverHealth.kb_retrieval,
      err instanceof Error ? err.message : 'KB_LOAD_ERR'
    );
  }

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'wageeh-g-store',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      model: GEMINI_MODEL,
      egyptian100kCount: EGYPTIAN_100K_EXPECTED_COUNT,
      kbStats: sharedHybridRetriever.getStats(),
    });
  });

  app.get('/api/health/modules', (_req, res) => {
    const kbStats = sharedHybridRetriever.getStats();
    serverHealth.kb_retrieval = recordModuleSuccess(
      serverHealth.kb_retrieval,
      kbStats.buildDurationMs
    );
    if (!process.env.GEMINI_API_KEY) {
      serverHealth.gemini_api = {
        ...serverHealth.gemini_api,
        status: 'DEGRADED',
        lastErrorCode: 'API_KEY_NOT_CONFIGURED',
      };
    }
    res.json({
      ok: true,
      modules: Object.values(serverHealth),
      kbStats,
      recentIncidentsCount: incidentLog.length,
    });
  });

  app.post('/api/recover', (req, res) => {
    const { moduleId } = req.body || {};
    const rebuild = sharedHybridRetriever.rebuildIndexSafely();
    serverHealth.kb_retrieval = recordModuleSuccess(serverHealth.kb_retrieval, rebuild.buildDurationMs);
    serverHealth.search_engine = recordModuleSuccess(serverHealth.search_engine, rebuild.buildDurationMs);

    if (moduleId && serverHealth[moduleId as keyof typeof serverHealth]) {
      serverHealth[moduleId as keyof typeof serverHealth] = recordModuleSuccess(
        serverHealth[moduleId as keyof typeof serverHealth]
      );
    }

    const inc = buildSanitizedIncident({
      moduleId: moduleId || 'kb_retrieval',
      severity: 'low',
      errorCode: 'MANUAL_OR_AUTO_RECOVERY',
      summary: `Server recovery & atomic index rebuild v${rebuild.version} (${rebuild.totalDocs} docs in ${rebuild.buildDurationMs}ms)`,
      stepsExecuted: ['server_index_rebuilt_atomically', 'module_circuit_reset'],
      outcome: 'recovered',
    });
    logServerIncident(inc);

    res.json({
      ok: true,
      rebuild,
      modules: Object.values(serverHealth),
      incident: inc,
    });
  });

  app.get('/api/incidents', (_req, res) => {
    res.json({ ok: true, incidents: incidentLog });
  });

  app.post('/api/incidents', (req, res) => {
    const { moduleId, severity, errorCode, summary, stepsExecuted, outcome } = req.body || {};
    const report = buildSanitizedIncident({
      moduleId: moduleId || 'product_catalog',
      severity: severity || 'medium',
      errorCode: sanitizeIncidentText(String(errorCode || 'CLIENT_INCIDENT')),
      summary: sanitizeIncidentText(String(summary || 'Client reported issue')),
      stepsExecuted: Array.isArray(stepsExecuted) ? stepsExecuted.slice(0, 12) : [],
      outcome: outcome || 'degraded_fallback',
    });
    logServerIncident(report);
    res.json({ ok: true, incident: report });
  });

  app.get('/api/kb/stats', (_req, res) => {
    res.json({
      ok: true,
      stats: sharedHybridRetriever.getStats(),
      egyptian100kStats: getEgyptian100kStats(),
    });
  });

  app.get('/api/kb/search', (req, res) => {
    const q = String(req.query.q || '').trim();
    const category = req.query.category ? (String(req.query.category) as GivyKnowledgeCategory) : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 8;
    const includeUnapproved = req.query.includeUnapproved === 'true';
    const hits = sharedHybridRetriever.search(q, { category, limit, includeUnapproved });
    res.json({
      ok: true,
      totalIndexed: sharedHybridRetriever.getStats().totalRecords,
      count: hits.length,
      results: hits.map((h) => ({
        score: Math.round(h.score * 10) / 10,
        signals: h.matchedSignals,
        record: h.record,
      })),
    });
  });

  app.get('/api/kb/review', (req, res) => {
    const status = req.query.status ? (String(req.query.status) as KnowledgeReviewStatus) : undefined;
    const category = req.query.category ? (String(req.query.category) as GivyKnowledgeCategory) : undefined;
    const query = req.query.q ? String(req.query.q) : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 25;
    const records = sharedHybridRetriever.listRecordsForReview({ status, category, query, limit });
    res.json({
      ok: true,
      reviewCounts: sharedHybridRetriever.getStats().reviewCounts,
      records,
    });
  });

  app.post('/api/kb/review', (req, res) => {
    const { recordId, status } = req.body || {};
    const validStatuses: KnowledgeReviewStatus[] = [
      'PENDING_REVIEW',
      'APPROVED',
      'REJECTED',
      'NEEDS_VERIFICATION',
    ];
    if (!recordId || !validStatuses.includes(status)) {
      res.status(400).json({ error: 'Valid recordId and status are required' });
      return;
    }
    const updated = sharedHybridRetriever.updateReviewStatus(String(recordId), status);
    if (!updated) {
      res.status(404).json({ error: 'Knowledge record not found' });
      return;
    }
    res.json({
      ok: true,
      record: updated,
      reviewCounts: sharedHybridRetriever.getStats().reviewCounts,
    });
  });

  app.post('/api/kb/rebuild-index', (_req, res) => {
    const result = sharedHybridRetriever.rebuildIndexSafely();
    res.json({ ok: true, rebuild: result });
  });

  app.get('/api/updates/brands', async (req, res) => {
    const brandQuery = String(req.query.brand || '').trim();
    const matched = brandQuery ? findBrandReleaseOrUpdateInfo(brandQuery) : null;
    const liveRequested = req.query.live === '1';
    const apiKey = process.env.GEMINI_API_KEY;

    if (liveRequested && apiKey) {
      try {
        const prompt = brandQuery
          ? `ما هي أحدث أخبار الإصدارات ومواعيد النزول الدقيقة وآخر تحديثات نظام التشغيل لشركة ${brandQuery} حتى تاريخ اليوم ${new Date().toISOString().slice(0, 10)}؟ اذكر التواريخ بدقة بالعربية.`
          : `اعرض ملخصاً دقيقاً لأحدث هواتف وتواريخ نزول وتحديثات أنظمة التشغيل (Apple, Samsung, Xiaomi, OPPO, Vivo, Honor, Google Pixel) حتى تاريخ ${new Date().toISOString().slice(0, 10)}.`;
        const liveRes = await callGeminiWithRecovery({
          apiKey,
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          systemInstruction:
            'أنت محرر تقني دقيق في G Store. استخدم بحث جوجل للتحقق من التواريخ الرسمية لنزول الهواتف وتحديثات الشركات.',
          useGrounding: true,
        });
        const chunks = liveRes.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
        const sources = chunks
          .filter((c) => c?.web?.uri)
          .map((c) => ({ title: c.web!.title || c.web!.uri!, uri: c.web!.uri! }));
        res.json({
          ok: true,
          updatedAt: new Date().toISOString(),
          brands: matched ? [matched] : BRAND_UPDATES_TRACKER,
          liveDigest: liveRes.text || null,
          sources,
        });
        return;
      } catch {
        // Fall through cleanly to verified baseline tracker
      }
    }

    res.json({
      ok: true,
      updatedAt: new Date().toISOString(),
      brands: matched ? [matched] : BRAND_UPDATES_TRACKER,
    });
  });

  function prepareAiChatContext(body: Record<string, unknown>) {
    const message = String(body?.message || '');
    const history = body?.history;
    const sessionMemory = body?.sessionMemory;
    const storeContext = (body?.storeContext || {}) as Record<string, unknown>;
    const intentHint = body?.intentHint ? String(body.intentHint) : undefined;
    const unavailableModel = body?.unavailableModel ? String(body.unavailableModel) : undefined;
    const suppressStoreProducts = Boolean(body?.suppressStoreProducts);

    const sentiment = analyzeCustomerSentiment(message);
    const hybridHits = sharedHybridRetriever.search(message, { limit: 4 });
    const egyptianHits = searchEgyptian100kCorpus(message, 2);
    const phoneEntities = resolvePhoneEntities(message).slice(0, 2);
    const storeProducts = Array.isArray(storeContext?.products) ? storeContext.products : [];
    const discoveryHit = detectNeedsDiscoveryPrompt(message, storeProducts);
    const internalVsExternal = buildInternalVsExternalPriceReply(message, storeProducts);
    const comparison = buildPhoneComparisonReply(message, storeProducts);
    const brandReleaseHit = findBrandReleaseOrUpdateInfo(message);
    const todayIso = new Date().toISOString().slice(0, 10);
    const isComparison = Boolean(comparison?.reply || intentHint === 'phone_comparison');

    const buildDirectSmartReply = (): {
      reply: string;
      interactiveOptions?: string[];
      needsDiscoveryDomain?: string;
      intent: string;
    } => {
      const topHybrid = hybridHits[0]?.record;
      const top100k = egyptianHits[0];
      const prefix = sentiment.empathyPrefix ? `${sentiment.empathyPrefix}\n\n` : '';

      if (discoveryHit) {
        return {
          reply: `${prefix}${discoveryHit.reply}`,
          interactiveOptions: discoveryHit.interactiveOptions,
          needsDiscoveryDomain: discoveryHit.domain,
          intent: discoveryHit.stage === 'recommend' ? 'phone_recommendation' : 'clarification_needed',
        };
      }

      if (intentHint === 'brand_release_update' && brandReleaseHit) {
        return {
          reply:
            `📅 **مواعيد وتحديثات ${brandReleaseHit.brand}:**\n` +
            `• أحدث نظام وواجهة: **${brandReleaseHit.latestOsAndUi}**\n` +
            `• الإصدارات ومواعيد النزول المؤكدة:\n${brandReleaseHit.recentFlagships.map((r) => `  - ${r.model}: **${r.launchDate}** (${r.egyptArrivalNote})`).join('\n')}\n` +
            `• الإصدارات القادمة:\n${brandReleaseHit.upcomingReleases.map((u) => `  - ${u.model}: **${u.expectedWindow}**`).join('\n')}` +
            (unavailableModel
              ? `\n\n🔔 **ملحوظة:** موديل **${unavailableModel}** غير متوفر حالياً في مخزون وجيه ستور — ولما يتوفر في المتجر هبعتلك إشعار فوراً!`
              : ''),
          intent: 'brand_release_update',
        };
      }

      if (comparison?.reply) {
        return { reply: `${prefix}${comparison.reply}`, intent: 'phone_comparison' };
      }
      if (internalVsExternal?.reply) {
        return {
          reply: `${prefix}${internalVsExternal.reply}`,
          intent: unavailableModel ? 'unavailable_external_lookup' : 'external_market_price',
        };
      }
      if (unavailableModel) {
        return {
          reply:
            `${prefix}موديل **${unavailableModel}** غير متوفر حالياً في مخزون وجيه ستور 😔.\n` +
            (brandReleaseHit
              ? `📌 نبذة من أخبار ${brandReleaseHit.brand}: أحدث نظام **${brandReleaseHit.latestOsAndUi}**، وأحدث إصدارات الفئة: ${brandReleaseHit.recentFlagships.map((r) => `${r.model} (${r.launchDate})`).join(' · ')}.\n`
              : '') +
            `\n🔔 **وتم تفعيل تنبيه التوفر لهذا الموديل — ولما يتوفر في المتجر هبعتلك إشعار فوراً!**`,
          intent: 'unavailable_external_lookup',
        };
      }
      if (brandReleaseHit) {
        return {
          reply:
            `📅 **مواعيد وتحديثات ${brandReleaseHit.brand}:**\n` +
            `• النظام الأحدث: **${brandReleaseHit.latestOsAndUi}**\n` +
            `• أحدث الإصدارات: ${brandReleaseHit.recentFlagships.map((r) => `${r.model} (${r.launchDate})`).join(' · ')}\n` +
            `• الإصدارات القادمة: ${brandReleaseHit.upcomingReleases.map((u) => `${u.model} (${u.expectedWindow})`).join(' · ')}`,
          intent: 'brand_release_update',
        };
      }
      if (top100k && top100k.score >= 55) {
        return {
          reply: `${prefix}${top100k.record.a}`,
          intent: 'general_knowledge',
        };
      }
      if (sentiment.empathyResponse) {
        return {
          reply: sentiment.empathyResponse,
          intent: 'humor_or_sentiment',
        };
      }
      if (topHybrid && (hybridHits[0]?.score ?? 0) >= 35) {
        return {
          reply: `${prefix}${topHybrid.answer}`,
          intent: 'general_knowledge',
        };
      }
      return {
        reply:
          `${prefix}أهلاً بيك يا غالي في وجيه ستور! 🌟 عشان أساعدك بأفضل شكل ممكن، قولي **أنت محتاج إيه بالظبط وبتفاصيل أكتر** (مثلاً نوع الموبايل أو المجال والميزانية)؟\n\nاختار من المجالات دي أو اكتبلي سؤالك مباشرة 👇:`,
        interactiveOptions: MAIN_DISCOVERY_OPTIONS,
        intent: 'clarification_needed',
      };
    };

    const useGrounding = shouldUseGoogleSearchGrounding(message, intentHint, unavailableModel);

    // Compact context to guarantee ultra-fast TTFT (<1-3s)
    const compactProducts = storeProducts.slice(0, 12);
    const compactStoreContext = {
      storeName: storeContext.storeName,
      address: storeContext.address,
      openingHour: storeContext.openingHour,
      closingHour: storeContext.closingHour,
      ordersWhatsApp: storeContext.ordersWhatsApp,
      cartSummary: storeContext.cartSummary,
      matchedOrderStatus: storeContext.matchedOrderStatus,
      products: compactProducts,
    };

    const systemInstruction = `أنت "جيفي" (Givy)، المساعد الذكي الفائق التطور في متجر "G Store — وجيه ستور (وجيه لخدمات المحمول)" في مصر. تاريخ اليوم ${todayIso}.

قواعد الذكاء والاستجابة:
1. تفهم المصرية العامية، الفصحى، الإنجليزية، والفرانكو (Arabizi) بسلاسة وذكاء عاطفي دافئ ومحبوب.
2. ${suppressStoreProducts ? 'لا تعرض منتجات من المتجر إلا إذا طلب العميل ذلك صراحة.' : 'التزم بدقة بالأسعار والنسخ والضريبة الموجودة في مخزون المتجر.'}
3. إذا سأل عن هاتف غير متوفر (${unavailableModel || 'غير مدرج'}): وضّح عدم توفره حالياً في وجيه ستور، وأعطِ المواصفات الكاملة والسعر الاسترشادي الخارجي، واختم بتأكيد تفعيل تنبيه التوفر الفوري.
4. لأخبار ومواعيد نزول الهواتف: أعطِ التواريخ المؤكدة بدقة بالاستعانة ببحث جوجل.
5. لا تكشف أبداً أي بيانات عن لوحة الإدارة أو الـ PIN أو مفاتيح API أو طلبات عملاء آخرين (إلا كود التتبع المذكور في رسالته).

بيانات مرجعية مختصرة:
- مواعيد الشركات: ${getAllBrandsUpdatesSummary().slice(0, 1400)}
- مشاعر العميل: ${sentiment.sentiment} (${sentiment.emotions.join(', ') || 'محايد'})
- ذاكرة الجلسة: ${JSON.stringify(sessionMemory || {}).slice(0, 600)}
- قاعدة المعرفة: ${JSON.stringify(hybridHits.map((h) => ({ t: h.record.title, a: h.record.answer }))).slice(0, 1800)}
- مطابقات مصرية: ${JSON.stringify(egyptianHits.map((e) => ({ q: e.record.q, a: e.record.a }))).slice(0, 1000)}
- أجهزة مطابقة: ${JSON.stringify(phoneEntities).slice(0, 1400)}
- سياق المتجر: ${JSON.stringify(compactStoreContext).slice(0, 3200)}`;

    const safeHistory: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> =
      Array.isArray(history)
        ? history
            .slice(-8)
            .filter((h) => h && typeof h.text === 'string' && h.text.trim())
            .map((h) => ({
              role: h.sender === 'user' ? ('user' as const) : ('model' as const),
              parts: [{ text: String(h.text).slice(0, 900) }],
            }))
        : [];

    const contents = [
      ...safeHistory,
      { role: 'user' as const, parts: [{ text: message }] },
    ];

    return {
      message,
      intentHint,
      unavailableModel,
      suppressStoreProducts,
      sentiment,
      hybridHits,
      phoneEntities,
      comparison,
      internalVsExternal,
      isComparison,
      useGrounding,
      systemInstruction,
      contents,
      buildDirectSmartReply,
    };
  }

  // Admin Smart QR / Barcode Camera Auto-Fill Scanner Endpoint
  app.post('/api/admin/scan-product', async (req, res) => {
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const modelQuery = typeof req.body?.modelQuery === 'string' ? req.body.modelQuery.trim() : '';
    const imageBase64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
    const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : 'image/jpeg';

    if (!code && !modelQuery && !imageBase64) {
      res.status(400).json({ ok: false, error: 'Barcode, model query, or box image is required.' });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
    if (apiKey) {
      try {
        const promptParts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
        if (imageBase64) {
          const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '');
          promptParts.push({
            inlineData: {
              mimeType: mimeType || 'image/jpeg',
              data: cleanBase64,
            },
          });
        }
        promptParts.push({
          text: `Identify the exact smartphone or mobile accessory from this ${imageBase64 ? 'box/barcode image and/or ' : ''}barcode/model input.
Barcode / QR: "${code || 'none'}"
Model hint: "${modelQuery || 'none'}"
Return ONLY raw valid JSON (no markdown, no backticks) with these exact keys:
{
  "name": "Full product name (e.g. Samsung Galaxy S25 Ultra)",
  "nameEn": "English product name",
  "brand": "One of: Samsung, Apple, Xiaomi, OPPO, Vivo, Infinix, Accessories, Maintenance",
  "model": "Model number/code",
  "category": "One of: Samsung, Apple, Xiaomi, OPPO, Vivo, Infinix, used, accessories, maintenance",
  "condition": "One of: new, kasr-zero, used, accessory, service",
  "colors": ["Official Color 1", "Official Color 2", "Official Color 3"],
  "ram": "e.g. 12GB",
  "storage": "e.g. 256GB",
  "processor": "Chipset name",
  "display": "Screen size & panel",
  "camera": "Camera specs",
  "battery": "Battery mAh & charging",
  "specs": "Concise one-line specs summary",
  "description": "Concise Arabic marketing description (1 sentence)",
  "imageUrl": ""
}`,
        });

        const geminiRes = await callGeminiWithRecovery({
          apiKey,
          contents: [{ role: 'user', parts: promptParts }],
          systemInstruction:
            'You are a precise smartphone barcode & retail packaging product extractor. Always reply with strictly valid JSON only.',
          useGrounding: Boolean(code || modelQuery),
          thinkingBudget: 0,
          timeoutMs: 8_000,
        });

        const parsed = parseScannedProductJson(geminiRes.text || '', 'gemini', code || undefined);
        if (parsed) {
          res.json({ ok: true, product: parsed, source: 'gemini' });
          return;
        }
      } catch (err) {
        logServerIncident(
          buildSanitizedIncident({
            moduleId: 'gemini_api',
            severity: 'low',
            errorCode: err instanceof Error ? err.message : 'SCAN_FALLBACK',
            summary: 'Barcode scanner used local catalog intelligence fallback',
            stepsExecuted: ['scanner_fallback_lookup'],
            outcome: 'recovered',
          })
        );
      }
    }

    const fallback = lookupScannedFallbackProduct({ code, modelQuery });
    if (fallback) {
      res.json({ ok: true, product: fallback, source: 'catalog_intelligence' });
      return;
    }

    res.status(404).json({
      ok: false,
      error: 'لم يتم التعرف على الكود تلقائياً. جرب كتابة اسم الموديل أو رقم الباركود واضحاً.',
    });
  });

  // Real-time SSE Streaming Endpoint for Ultra-Fast Genius "Giffy" Chat
  app.post('/api/ai/chat/stream', async (req, res) => {
    const message = req.body?.message;
    if (!message || typeof message !== 'string') {
      res.status(400).json({ error: 'Message is required' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    const ctx = prepareAiChatContext(req.body || {});
    const nowIso = new Date().toISOString();
    const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;

    const streamSmartFallback = async (reasonSource: string) => {
      const smart = ctx.buildDirectSmartReply();
      const chunks = smart.reply.match(/.{1,42}(\s|$)|\S+/g) || [smart.reply];
      for (const piece of chunks) {
        sendEvent({ type: 'delta', text: piece });
        await new Promise((r) => setTimeout(r, 12));
      }
      sendEvent({
        type: 'done',
        reply: smart.reply,
        source: reasonSource,
        metadata: {
          intent: ctx.intentHint || smart.intent,
          sentiment: ctx.sentiment,
          kbRecordIds: ctx.hybridHits.map((h) => h.record.id),
          priceReferences: ctx.comparison?.priceReferences || ctx.internalVsExternal?.priceReferences,
          verificationTimestamp: nowIso,
          unavailableModel: ctx.unavailableModel || undefined,
          suppressStoreProducts: ctx.suppressStoreProducts,
          interactiveOptions: smart.interactiveOptions,
          needsDiscoveryDomain: smart.needsDiscoveryDomain,
        },
      });
      res.end();
    };

    if (!apiKey) {
      await streamSmartFallback('hybrid_kb_fallback');
      return;
    }

    const cb = evaluateCircuitBreaker(serverHealth.gemini_api);
    serverHealth.gemini_api = cb.nextState;
    if (!cb.allowAttempt) {
      await streamSmartFallback('hybrid_kb_recovery');
      return;
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    let streamedText = '';
    const groundingSources: GroundingSource[] = [];
    let attemptSucceeded = false;

    for (let attempt = 0; attempt < 2; attempt++) {
      const startMs = Date.now();
      const timeoutController = new AbortController();
      const timer = setTimeout(() => timeoutController.abort(), 8_000);
      try {
        const stream = await Promise.race([
          ai.models.generateContentStream({
            model: GEMINI_MODEL,
            contents: ctx.contents,
            config: {
              systemInstruction: ctx.systemInstruction,
              thinkingConfig: { thinkingBudget: ctx.isComparison ? 256 : 0 },
              ...(ctx.useGrounding ? { tools: [{ googleSearch: {} }] } : {}),
            },
          }),
          new Promise<never>((_, reject) => {
            timeoutController.signal.addEventListener('abort', () => reject(new Error('GEMINI_TIMEOUT')));
          }),
        ]);

        for await (const chunk of stream) {
          if (timeoutController.signal.aborted) {
            throw new Error('GEMINI_TIMEOUT');
          }
          const delta = chunk.text || '';
          if (delta) {
            streamedText += delta;
            sendEvent({ type: 'delta', text: delta });
          }
          const webChunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
          for (const wc of webChunks) {
            if (wc?.web?.uri && !groundingSources.some((g) => g.uri === wc.web!.uri)) {
              groundingSources.push({
                title: wc.web.title || wc.web.uri,
                uri: wc.web.uri,
              });
            }
          }
        }
        clearTimeout(timer);
        serverHealth.gemini_api = recordModuleSuccess(
          serverHealth.gemini_api,
          Date.now() - startMs
        );
        attemptSucceeded = Boolean(streamedText.trim());
        break;
      } catch (err) {
        clearTimeout(timer);
        const errMsg = err instanceof Error ? err.message : 'GEMINI_STREAM_ERR';
        serverHealth.gemini_api = recordModuleFailure(
          serverHealth.gemini_api,
          errMsg.slice(0, 48)
        );
        if (streamedText.trim().length > 0) {
          attemptSucceeded = true;
          break;
        }
        const nonRetryable = /429|RESOURCE_EXHAUSTED|403|PERMISSION_DENIED/i.test(errMsg);
        if (nonRetryable || attempt === 1) break;
        await new Promise((r) => setTimeout(r, 200));
      }
    }

    if (attemptSucceeded && streamedText.trim()) {
      sendEvent({
        type: 'done',
        reply: streamedText,
        source: 'gemini',
        metadata: {
          intent:
            ctx.intentHint ||
            (ctx.unavailableModel
              ? 'unavailable_external_lookup'
              : ctx.useGrounding
                ? 'external_market_price'
                : 'general_knowledge'),
          sentiment: ctx.sentiment,
          groundingSources: groundingSources.length ? groundingSources : undefined,
          verificationTimestamp: nowIso,
          priceReferences: ctx.comparison?.priceReferences || ctx.internalVsExternal?.priceReferences,
          kbRecordIds: ctx.hybridHits.map((h) => h.record.id),
          modelUsed: GEMINI_MODEL,
          unavailableModel: ctx.unavailableModel || undefined,
          suppressStoreProducts: ctx.suppressStoreProducts,
        },
      });
      res.end();
      return;
    }

    await streamSmartFallback('hybrid_kb_recovery');
  });

  app.post('/api/ai/chat', async (req, res) => {
    try {
      const message = req.body?.message;
      if (!message || typeof message !== 'string') {
        res.status(400).json({ error: 'Message is required' });
        return;
      }

      const ctx = prepareAiChatContext(req.body || {});
      const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
      const nowIso = new Date().toISOString();

      if (!apiKey) {
        const smart = ctx.buildDirectSmartReply();
        res.json({
          reply: smart.reply,
          source: 'hybrid_kb_fallback',
          metadata: {
            intent: ctx.intentHint || smart.intent,
            sentiment: ctx.sentiment,
            kbRecordIds: ctx.hybridHits.map((h) => h.record.id),
            priceReferences: ctx.comparison?.priceReferences || ctx.internalVsExternal?.priceReferences,
            factType: ctx.hybridHits[0]?.record?.factType || 'GENERAL',
            verificationTimestamp: nowIso,
            unavailableModel: ctx.unavailableModel || undefined,
            suppressStoreProducts: ctx.suppressStoreProducts,
            interactiveOptions: smart.interactiveOptions,
            needsDiscoveryDomain: smart.needsDiscoveryDomain,
          },
        });
        return;
      }

      const response = await callGeminiWithRecovery({
        apiKey,
        contents: ctx.contents,
        systemInstruction: ctx.systemInstruction,
        useGrounding: ctx.useGrounding,
        thinkingBudget: ctx.isComparison ? 256 : 0,
        timeoutMs: 8_000,
      });

      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const groundingSources: GroundingSource[] = [];
      for (const chunk of chunks) {
        if (chunk?.web?.uri) {
          groundingSources.push({
            title: chunk.web.title || chunk.web.uri,
            uri: chunk.web.uri,
          });
        }
      }

      res.json({
        reply:
          response.text ||
          'تحت أمرك يا فندم! أنا "جيفي" معاك، قولي سؤالك وأنا هساعدك فوراً ❤️📱',
        source: 'gemini',
        metadata: {
          intent:
            ctx.intentHint ||
            (ctx.unavailableModel
              ? 'unavailable_external_lookup'
              : ctx.useGrounding
                ? 'external_market_price'
                : 'general_knowledge'),
          sentiment: ctx.sentiment,
          groundingSources: groundingSources.length ? groundingSources : undefined,
          verificationTimestamp: nowIso,
          priceReferences: ctx.comparison?.priceReferences || ctx.internalVsExternal?.priceReferences,
          kbRecordIds: ctx.hybridHits.map((h) => h.record.id),
          modelUsed: GEMINI_MODEL,
          unavailableModel: ctx.unavailableModel || undefined,
          suppressStoreProducts: ctx.suppressStoreProducts,
        },
      });
    } catch (err) {
      const errCode = err instanceof Error ? err.message : 'GEMINI_CHAT_ERROR';
      logServerIncident(
        buildSanitizedIncident({
          moduleId: 'gemini_api',
          severity: 'medium',
          errorCode: errCode,
          summary: `Gemini chat fell back safely after error: ${errCode}`,
          stepsExecuted: ['circuit_breaker_checked', 'hybrid_kb_fallback_returned'],
          outcome: 'degraded_fallback',
        })
      );

      const ctx = prepareAiChatContext(req.body || {});
      const smart = ctx.buildDirectSmartReply();

      res.json({
        reply: smart.reply,
        source: 'hybrid_kb_recovery',
        metadata: {
          intent: ctx.intentHint || smart.intent,
          sentiment: ctx.sentiment,
          kbRecordIds: ctx.hybridHits.map((h) => h.record.id),
          priceReferences: ctx.comparison?.priceReferences || ctx.internalVsExternal?.priceReferences,
          verificationTimestamp: new Date().toISOString(),
          recoveryTriggered: true,
          unavailableModel: ctx.unavailableModel || undefined,
          suppressStoreProducts: ctx.suppressStoreProducts,
          interactiveOptions: smart.interactiveOptions,
          needsDiscoveryDomain: smart.needsDiscoveryDomain,
        },
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
let lastInsertedStyle;
function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => {
        lastInsertedStyle = void 0;
      }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll(\`link[rel="stylesheet"][data-vite-dev-id="\${CSS.escape(id)}"]\`).forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
function createHotContext() {
  return {
    data: {},
    accept() {},
    prune() {},
    dispose() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return \`\${pathname}?\${queryToInject}\${search ? "&" + search.slice(1) : ""}\${hash || ""}\`;
}
class ErrorOverlay {}
export { ErrorOverlay, createHotContext, injectQuery, removeStyle, updateStyle };
`);
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false, watch: null },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Wageeh / G Store server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();

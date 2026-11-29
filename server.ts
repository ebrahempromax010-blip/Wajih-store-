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
import type {
  GivyKnowledgeCategory,
  GroundingSource,
  IncidentReport,
  KnowledgeReviewStatus,
} from './src/types/givy';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-4-hydrogen';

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
  contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>;
  systemInstruction: string;
  useGrounding: boolean;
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
  let lastErr: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const startMs = Date.now();
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 22_000);
      const result = await Promise.race([
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: params.contents,
          config: {
            systemInstruction: params.systemInstruction,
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
        await new Promise((r) => setTimeout(r, getExponentialBackoffMs(attempt, 250, 1200)));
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
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });
  app.use(express.json({ limit: '2mb' }));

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

  app.post('/api/ai/chat', async (req, res) => {
    try {
      const {
        message,
        history,
        sessionMemory,
        storeContext,
        intentHint,
        unavailableModel,
        suppressStoreProducts,
      } = req.body || {};
      if (!message || typeof message !== 'string') {
        res.status(400).json({ error: 'Message is required' });
        return;
      }

      const sentiment = analyzeCustomerSentiment(message);
      const hybridHits = sharedHybridRetriever.search(message, { limit: 6 });
      const egyptianHits = searchEgyptian100kCorpus(message, 4);
      const phoneEntities = resolvePhoneEntities(message);
      const storeProducts = Array.isArray(storeContext?.products) ? storeContext.products : [];
      const discoveryHit = detectNeedsDiscoveryPrompt(message, storeProducts);
      const internalVsExternal = buildInternalVsExternalPriceReply(message, storeProducts);
      const comparison = buildPhoneComparisonReply(message, storeProducts);
      const brandReleaseHit = findBrandReleaseOrUpdateInfo(message);
      const todayIso = new Date().toISOString().slice(0, 10);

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

      const apiKey = process.env.GEMINI_API_KEY;
      const nowIso = new Date().toISOString();

      if (!apiKey) {
        const smart = buildDirectSmartReply();
        res.json({
          reply: smart.reply,
          source: 'hybrid_kb_fallback',
          metadata: {
            intent: intentHint || smart.intent,
            sentiment,
            kbRecordIds: hybridHits.map((h) => h.record.id),
            priceReferences: comparison?.priceReferences || internalVsExternal?.priceReferences,
            factType: hybridHits[0]?.record?.factType || 'GENERAL',
            verificationTimestamp: nowIso,
            unavailableModel: unavailableModel || undefined,
            suppressStoreProducts: Boolean(suppressStoreProducts),
            interactiveOptions: smart.interactiveOptions,
            needsDiscoveryDomain: smart.needsDiscoveryDomain,
          },
        });
        return;
      }

      const useGrounding = shouldUseGoogleSearchGrounding(
        message,
        intentHint,
        unavailableModel
      );

      const systemInstruction = `أنت "جيفي" (Givy)، المساعد الذكي الفائق التطور في متجر "G Store — جي ستور / وجيه ستور (وجيه لخدمات المحمول)" في مصر. تاريخ اليوم الفعلي هو ${todayIso}.

هويتك وذكاءك البشري المتقدم:
1. الفهم متعدد اللغات والصيغ والمعاني:
   - تفهم أي سؤال بأي صيغة، وأي لغة (المصرية العامية، الفصحى، الإنجليزية، الفرانكو/Arabizi مثل el s25u bkam، أو لغات أخرى) حتى مع الأخطاء الإملائية أو الاختصارات.
   - إذا كان السؤال يحتمل أكثر من معنى أو ناقصاً لتحديد دقيق: اشرح المعاني باختصار ذكي واطرح سؤالاً توضيحياً لطيفاً يساعد المستخدم (مثال: الرد بسؤال توضيحي ذكي).
2. الذكاء العاطفي والأسلوب المحبوب:
   - اقرأ مشاعر العميل بدقة (زعل، ضيق، توتر، غضب، حيرة، فرح، هزار). رد دائماً بأسلوب بشري دافئ، محبوب، خفيف الظل ومتعاطف بصدق مع إيموجيهات جميلة متزنة.
   - إذا جمع العميل بين شعور وسؤال (مثلاً "أنا مخنوق بس قولي...")، طيّب خاطره أولاً بجملة حنونة ثم أجب على سؤاله كاملاً!
3. قاعدة حاسمة لعرض المنتجات ("لا تعرض منتجاً إلا إذا طُلب"):
   - ${suppressStoreProducts ? 'تنبيه هام لهذه الرسالة: العميل لم يطلب استعراض منتجات المتجر، فلا تقحم عروض بيع أو ترشيحات من المتجر إلا إذا طلبها صراحة.' : 'العميل يستفسر عن منتج أو ترشيح؛ التزم بدقة بمطابقة النسخة والسعة والضريبة من الكتالوج.'}
4. المنتجات غير المتوفرة في المتجر (${unavailableModel ? `المطلوب غير متوفر: ${unavailableModel}` : 'عند عدم توفر منتج'}):
   - إذا سأل عن هاتف غير موجود في \`storeContext.products\` (أو متعلم unavailableModel): قل بوضوح إن الموديل **غير متوفر حالياً في مخزون وجيه ستور**، ثم اجلب **كل تفاصيله من المصادر الخارجية وبحث جوجل** (المواصفات الكاملة، المعالج، الشاشة، الكاميرا، البطارية، حالة التوفر/الإصدار، وأسعاره العالمية والمصرية كـ **"سعر استرشادي خارجي"** واضح المصدر)، واختم بوضوح: **"🔔 وتم تفعيل تنبيه التوفر لك — ولما يتوفر في المتجر هبعتلك إشعار فوراً!"**.
5. تحديثات جميع شركات الموبايلات ومواعيد نزول الهواتف الجديدة:
   - لديك أحدث جدول لإصدارات وتحديثات الشركات + بحث جوجل اللحظي (\`googleSearch\`). عند السؤال "الهاتف الفلاني هينزل إمتى؟" أو عن تحديثات أي شركة (Apple, Samsung, Xiaomi, OPPO, Vivo, Honor, Realme, OnePlus, Google Pixel, Infinix, Tecno)، تحقق عبر البحث وأعطِ **التاريخ المظبوط والدقيق** (أو النافذة الرسمية المؤكدة) بأسلوب بشري واضح بدون تخمين.
6. عزل الأدمن والأمان والصدق:
   - لا تكشف أبداً أي بيانات عن لوحة الإدارة أو الـ PIN (10 أرقام) أو مفاتيح API أو طلبات عملاء آخرين (إلا لو ذكر كود تتبع \`WG-...\` الخاص به في سياق المتجر).
   - إذا واجهت استفساراً صحياً عاماً: قدّم توعية عامة مع تنبيه أنها ليست بديلاً عن الطبيب المختص.
   - لا تختلق روابط أو مصادر؛ اعتمد على الحقائق وبحث جوجل.

ملخص مواعيد وتحديثات شركات الموبايلات (${todayIso}):
${getAllBrandsUpdatesSummary()}

حالة المشاعر المكتشفة: ${JSON.stringify({
        sentiment: sentiment.sentiment,
        emotions: sentiment.emotions,
        empathyPrefix: sentiment.empathyPrefix,
      })}
ذاكرة الجلسة للمستخدم: ${JSON.stringify(sessionMemory || {})}
نتائج قاعدة المعرفة الهجينة (10,550+ سجل): ${JSON.stringify(
        hybridHits.map((h) => ({
          id: h.record.id,
          title: h.record.title,
          answer: h.record.answer,
          warnings: h.record.warnings,
          factType: h.record.factType,
        }))
      ).slice(0, 4500)}
مطابقات قاعدة الأسئلة المصرية الواسعة (106,000+ سؤال): ${JSON.stringify(
        egyptianHits.map((e) => ({
          id: e.record.id,
          domain: e.record.domain,
          q: e.record.q,
          a: e.record.a,
        }))
      ).slice(0, 2500)}
مواصفات الأجهزة المطابقة: ${JSON.stringify(phoneEntities).slice(0, 3500)}
سياق التطبيق الكامل (المتجر + الكتالوج + السلة + شريط الأخبار + الطلبات): ${JSON.stringify(
        storeContext || {}
      ).slice(0, 10000)}`;

      const safeHistory: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> =
        Array.isArray(history)
          ? history
              .slice(-10)
              .filter((h) => h && typeof h.text === 'string' && h.text.trim())
              .map((h) => ({
                role: h.sender === 'user' ? ('user' as const) : ('model' as const),
                parts: [{ text: h.text.slice(0, 1500) }],
              }))
          : [];

      const contents = [
        ...safeHistory,
        { role: 'user' as const, parts: [{ text: message }] },
      ];

      const response = await callGeminiWithRecovery({
        apiKey,
        contents,
        systemInstruction,
        useGrounding,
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
            intentHint ||
            (unavailableModel
              ? 'unavailable_external_lookup'
              : useGrounding
                ? 'external_market_price'
                : 'general_knowledge'),
          sentiment,
          groundingSources: groundingSources.length ? groundingSources : undefined,
          verificationTimestamp: nowIso,
          priceReferences: comparison?.priceReferences || internalVsExternal?.priceReferences,
          kbRecordIds: hybridHits.map((h) => h.record.id),
          modelUsed: GEMINI_MODEL,
          unavailableModel: unavailableModel || undefined,
          suppressStoreProducts: Boolean(suppressStoreProducts),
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

      const message = String(req.body?.message || '');
      const intentHint = req.body?.intentHint;
      const unavailableModel = req.body?.unavailableModel;
      const suppressStoreProducts = Boolean(req.body?.suppressStoreProducts);
      const sentiment = analyzeCustomerSentiment(message);
      const hybridHits = sharedHybridRetriever.search(message, { limit: 4 });
      const topHit = hybridHits[0]?.record;
      const egyptianHits = searchEgyptian100kCorpus(message, 3);
      const top100k = egyptianHits[0];
      const storeProducts = Array.isArray(req.body?.storeContext?.products)
        ? req.body.storeContext.products
        : [];
      const discoveryHit = detectNeedsDiscoveryPrompt(message, storeProducts);
      const comparison = buildPhoneComparisonReply(message, storeProducts);
      const extFallback = buildInternalVsExternalPriceReply(message, storeProducts);
      const brandHit = findBrandReleaseOrUpdateInfo(message);
      const prefix = sentiment.empathyPrefix ? `${sentiment.empathyPrefix}\n\n` : '';

      let fallbackReply = '';
      let fallbackOptions: string[] | undefined;
      let fallbackDomain: string | undefined;
      let resolvedIntent: string = unavailableModel ? 'unavailable_external_lookup' : 'general_knowledge';

      if (discoveryHit) {
        fallbackReply = `${prefix}${discoveryHit.reply}`;
        fallbackOptions = discoveryHit.interactiveOptions;
        fallbackDomain = discoveryHit.domain;
        resolvedIntent = discoveryHit.stage === 'recommend' ? 'phone_recommendation' : 'clarification_needed';
      } else if (intentHint === 'brand_release_update' && brandHit) {
        fallbackReply =
          `📅 **مواعيد وتحديثات ${brandHit.brand}:**\n` +
          `• أحدث نظام وواجهة: **${brandHit.latestOsAndUi}**\n` +
          `• الإصدارات ومواعيد النزول المؤكدة:\n${brandHit.recentFlagships.map((r) => `  - ${r.model}: **${r.launchDate}** (${r.egyptArrivalNote})`).join('\n')}\n` +
          `• الإصدارات القادمة:\n${brandHit.upcomingReleases.map((u) => `  - ${u.model}: **${u.expectedWindow}**`).join('\n')}`;
        if (unavailableModel) {
          fallbackReply += `\n\n🔔 **ملحوظة:** موديل **${unavailableModel}** غير متوفر حالياً بالمخزون — ولما يتوفر في المتجر هبعتلك إشعار فوراً!`;
        }
        resolvedIntent = 'brand_release_update';
      } else if (comparison?.reply) {
        fallbackReply = `${prefix}${comparison.reply}`;
        resolvedIntent = 'phone_comparison';
      } else if (extFallback?.reply) {
        fallbackReply = `${prefix}${extFallback.reply}`;
        resolvedIntent = unavailableModel ? 'unavailable_external_lookup' : 'external_market_price';
      } else if (unavailableModel) {
        fallbackReply =
          `${prefix}موديل **${unavailableModel}** غير متوفر حالياً في مخزون وجيه ستور 😔.\n` +
          (brandHit
            ? `📌 نبذة من أخبار ${brandHit.brand}: أحدث نظام **${brandHit.latestOsAndUi}**، وأحدث إصدارات الفئة: ${brandHit.recentFlagships.map((r) => `${r.model} (${r.launchDate})`).join(' · ')}.\n`
            : '') +
          `\n🔔 **وتم تفعيل تنبيه التوفر لهذا الموديل — ولما يتوفر في المتجر هبعتلك إشعار فوراً!**`;
      } else if (brandHit) {
        fallbackReply =
          `📅 **مواعيد وتحديثات ${brandHit.brand}:**\n` +
          `• النظام الأحدث: **${brandHit.latestOsAndUi}**\n` +
          `• أحدث الإصدارات: ${brandHit.recentFlagships.map((r) => `${r.model} (${r.launchDate})`).join(' · ')}\n` +
          `• القادم: ${brandHit.upcomingReleases.map((u) => `${u.model} (${u.expectedWindow})`).join(' · ')}`;
        resolvedIntent = 'brand_release_update';
      } else if (top100k && top100k.score >= 55) {
        fallbackReply = `${prefix}${top100k.record.a}`;
      } else if (sentiment.empathyResponse) {
        fallbackReply = sentiment.empathyResponse;
        resolvedIntent = 'humor_or_sentiment';
      } else if (topHit && (hybridHits[0]?.score ?? 0) >= 35) {
        fallbackReply = `${prefix}${topHit.answer}`;
      } else {
        fallbackReply =
          `${prefix}أهلاً بيك يا غالي في وجيه ستور! 🌟 عشان أفهم طلبك بدقة وأجيبلك أنسب حاجة على مقاسك، قولي **أنت عايز إيه بالظبط بتفاصيل أكتر** (مثلاً عايزه للشغل ولا اللعب ولا البرمجة ولا المونتاج ولا استفسار عام)؟ 👇`;
        fallbackOptions = MAIN_DISCOVERY_OPTIONS;
        resolvedIntent = 'clarification_needed';
      }

      res.json({
        reply: fallbackReply,
        source: 'hybrid_kb_recovery',
        metadata: {
          intent: resolvedIntent,
          sentiment,
          kbRecordIds: hybridHits.map((h) => h.record.id),
          priceReferences: comparison?.priceReferences || extFallback?.priceReferences,
          verificationTimestamp: new Date().toISOString(),
          recoveryTriggered: true,
          unavailableModel: unavailableModel || undefined,
          suppressStoreProducts,
          interactiveOptions: fallbackOptions,
          needsDiscoveryDomain: fallbackDomain,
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

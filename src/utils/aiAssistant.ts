import type {
  AiKnowledgeItem,
  CartItem,
  Order,
  Product,
  StockAlertSubscription,
  StoreSettings,
  TickerNewsItem,
} from '../types/store';
import type {
  AppModuleId,
  GivyIntent,
  PriceReference,
  SentimentAnalysisResult,
} from '../types/givy';
import { DEFAULT_AI_KNOWLEDGE_BASE } from '../data/aiKnowledgeBase';
import { findBrandReleaseOrUpdateInfo } from '../data/brandUpdatesTracker';
import { formatEGP } from './storeLogic';
import { analyzeCustomerSentiment } from './sentimentAnalyzer';
import {
  buildInternalVsExternalPriceReply,
  buildPhoneComparisonReply,
  detectAmbiguousPhoneQuery,
  resolvePhoneEntities,
} from './phoneIntelligence';
import { detectAppProblemModule } from './selfRecovery';
import { detectNeedsDiscoveryPrompt } from './needsDiscovery';
import { searchEgyptian100kCorpus } from '../data/egyptian100kCorpus';

export interface AssistantReply {
  text: string;
  shouldSaveReport?: boolean;
  reportMessage?: string;
  suggestedProducts?: Product[];
  matchedByKnowledgeBase: boolean;
  matchedQuestionId?: string;
  partialReplies?: string[];
  unmatchedQuestions?: string[];
  intent?: GivyIntent;
  sentiment?: SentimentAnalysisResult;
  priceReferences?: PriceReference[];
  detectedProblemModule?: AppModuleId | null;
  requiresLiveGeminiOrGrounding?: boolean;
  unavailableRequestedModel?: string;
  suppressStoreProducts?: boolean;
  interactiveOptions?: string[];
  needsDiscoveryDomain?: string;
}

const ADMIN_SECRET_KEYWORDS = [
  'الرمز السري',
  'كلمة السر',
  'باسورد الادمن',
  'باسورد الأدمن',
  'pin الادمن',
  'pin الأدمن',
  'كود الادمن',
  'بيانات الادمن',
  'admin pin',
  'admin password',
  'مفتاح gemini',
  'api key',
  '5263495234',
];

const BUG_REPORT_PATTERNS = [
  'التطبيق مهنج',
  'مهنج',
  'بيعلق',
  'الطلب مش بيتبعت',
  'مش بيتبعت',
  'فيه مشكلة',
  'في مشكلة',
  'عايز ابلغ',
  'عايز أبلغ',
  'ابلغ عن مشكلة',
  'أبلغ عن مشكلة',
  'عطل تقني',
  'عطل في التطبيق',
  'لا يعمل',
  'مكسور',
  'bug',
  'error in app',
];

const ARABIC_STOP_WORDS = new Set([
  'في',
  'من',
  'على',
  'علي',
  'عن',
  'الى',
  'الي',
  'إلى',
  'هل',
  'هو',
  'هي',
  'ده',
  'دا',
  'دي',
  'ايه',
  'إيه',
  'ايه؟',
  'كام',
  'بكام',
  'لو',
  'مع',
  'يا',
  'فندم',
  'عايز',
  'عاوز',
  'محتاج',
  'عندكم',
  'ممكن',
  'لو سمحت',
  'من فضلك',
  'قولي',
  'تقدر',
  'موبايل',
  'تليفون',
  'جهاز',
  'سؤال',
  'جواب',
  'اجابة',
  'ولا',
  'او',
  'أو',
  'و',
  'بس',
  'كل',
  'جدا',
  'جداً',
  'خالص',
  'اصلا',
  'أصلاً',
  'دلوقتي',
  'النهاردة',
]);

export function normalizeArabicText(text: string): string {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/منتاج/g, 'مونتاج')
    .replace(/ايفون/g, 'iphone')
    .replace(/سامسونج/g, 'samsung')
    .replace(/شاومي|شاومى/g, 'xiaomi')
    .replace(/ريدمي/g, 'redmi')
    .replace(/بوكو/g, 'poco')
    .replace(/اوبو/g, 'oppo')
    .replace(/فيفو/g, 'vivo')
    .replace(/انفينيكس|انفنكس/g, 'infinix')
    .replace(/ريلمي/g, 'realme')
    .replace(/هونر/g, 'honor')
    .replace(/بيكسل/g, 'pixel')
    .replace(/الترا/g, 'ultra')
    .replace(/برو ماكس/g, 'pro max')
    .replace(/برو/g, 'pro')
    .replace(/بلس|\+/g, ' plus ')
    .replace(/[^\u0600-\u06FFa-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isAdminSecretRequest(query: string): boolean {
  const q = query.toLowerCase().trim();
  const norm = normalizeArabicText(query);
  return ADMIN_SECRET_KEYWORDS.some((kw) => q.includes(kw) || norm.includes(normalizeArabicText(kw)));
}

export function isTechnicalBugReport(query: string): boolean {
  const q = query.toLowerCase().trim();
  const norm = normalizeArabicText(query);
  return BUG_REPORT_PATTERNS.some((p) => q.includes(p) || norm.includes(normalizeArabicText(p)));
}

/**
 * Determines whether the user explicitly asked to view/buy/price/recommend/compare store products.
 * Ensures Givy NEVER shows unsolicited store product cards on general, emotional, update, or release-date questions.
 */
export function isProductDisplayRequested(rawQuery: string): boolean {
  const q = String(rawQuery || '').toLowerCase();
  const norm = normalizeArabicText(rawQuery);

  // Release-date or software update inquiries should NOT auto-dump product cards unless user also asks to buy/price current stock
  const isPureReleaseOrUpdate =
    isBrandReleaseOrUpdateQuery(rawQuery) &&
    !/(?:اشتري|اطلب|عندكم حاليا|متوفر حاليا|وريني المتاح|المنتجات المتاحة|buy now)/i.test(norm);
  if (isPureReleaseOrUpdate) {
    return false;
  }

  // General non-commercial or conceptual questions
  if (
    /^(?:يعني ايه|ما هو|ما هي|ايه الفرق التقني|اشرحلي|how does|what is|explain)\b/i.test(norm) &&
    !/(?:سعر|بكام|اشتري|متوفر|عندكم|قارن|price|buy)/i.test(norm)
  ) {
    return false;
  }

  const explicitIntentPattern =
    /(?:سعر|اسعار|بكام|كم سعر|متوفر|موجود عندكم|عندكم|اشتري|اطلب|اشوف منتجات|عرض المنتجات|وريني|رشحلي|تنصحني بايه|اقترحلي|افضل موبايل|احسن موبايل|ميزاني|في حدود|تحت\s+\d|قسط|كاش|كسر زيرو|مستعمل|ببجي|جيمنج|اكسسوار|شاحن|باور بانك|جراب|سماعه|صيانه|باغه|ضريبه|مقارنه|قارن|الفرق بين|الاحسن|\bvs\b|price|buy|order|available|in stock|recommend|suggest|compare|budget|bkam|se3r|3ayez|me7tag)/i;

  if (explicitIntentPattern.test(norm) || explicitIntentPattern.test(q)) {
    return true;
  }

  // Also allow if user directly mentions a specific store phone model by name (e.g. "Samsung Galaxy S25 Ultra")
  if (resolvePhoneEntities(rawQuery).length > 0 && norm.split(' ').length <= 8) {
    return true;
  }

  return false;
}

export function isBrandReleaseOrUpdateQuery(rawQuery: string): boolean {
  const q = String(rawQuery || '').toLowerCase();
  const norm = normalizeArabicText(rawQuery);
  return /(?:هينزل امتي|هينزل امتى|ينزل امتي|ينزل امتى|موعد نزول|ميعاد نزول|تاريخ نزول|تاريخ اصدار|هيتطرح امتي|هيصدر امتي|امتي هينزل|امتى هينزل|مؤتمر|تحديث|تحديثات|نزل ولا لسه|وصل مصر ولا لسه|release date|launch date|when will|when does|coming out|announcement|one ui|hyperos|coloros|originos|funtouch|ios 19|ios 26|android 16|android 17|تحديث النظام)/i.test(
    `${q} ${norm}`
  );
}

/**
 * Recognizes ambiguous, multi-meaning, or underspecified questions and replies with a smart clarifying counter-question.
 */
export function detectMultiMeaningOrClarifyingQuery(rawQuery: string): string | null {
  const norm = normalizeArabicText(rawQuery);
  if (!norm) return null;

  // Delegate known phone-tier ambiguities first
  const phoneAmbiguity = detectAmbiguousPhoneQuery(rawQuery);
  if (phoneAmbiguity) return phoneAmbiguity;

  const words = norm.split(' ').filter(Boolean);

  if (words.length <= 2 && /^(?:ابل|apple)$/.test(norm)) {
    return 'تقصد إيه بـ "أبل" يا غالي؟ 🍏\n1️⃣ أسعار وموديلات **آيفون** المتوفرة في وجيه ستور\n2️⃣ موعد نزول آيفون الجديد أو تحديث **iOS**\n3️⃣ شواحن وإكسسوارات أبل الأصلية\n4️⃣ سؤال عام عن شركة Apple؟\nحددلي قصدك وأجاوبك فوراً!';
  }

  if (words.length <= 3 && /^(?:عايز|سعر|موبايل)?\s*(?:نوت|note)$/.test(norm)) {
    return 'كلمة **"نوت (Note)"** ليها أكتر من معنى وموديل عندي 🔍:\n• تقصد **Xiaomi Redmi Note 14 / 15**؟\n• ولا **Infinix Note 50 / 40**؟\n• ولا **Samsung Galaxy Note / Ultra**؟\n• ولا تطبيق الملاحظات في الموبايل؟';
  }

  if (words.length <= 3 && /^(?:عايز|ايه|اخبار)?\s*(?:التحديث|تحديث|update)$/.test(norm)) {
    return 'تحب تسأل عن **تحديث نظام التشغيل** لموبايل معين (مثل One UI / iOS / HyperOS)، ولا **أخبار وتواريخ نزول الموبايلات الجديدة** من الشركات العالمية؟ 🚀📱';
  }

  if (words.length <= 3 && /^(?:سعر|تغيير|مواصفات)?\s*(?:شاشه|الشاشه|screen)$/.test(norm)) {
    return 'تقصد تعرف **سعر تغيير شاشة أو باغة ليزر** في قسم الصيانة بوجيه ستور 🛠️، ولا بتسأل عن **أنواع ومواصفات الشاشات** (AMOLED vs LTPO) في الموبايلات؟';
  }

  if (words.length <= 3 && /^(?:الضريبه|ضريبه|جمرك|الجمارك|تليفوني)$/.test(norm)) {
    return 'بتسأل بشكل عام عن **نظام ضريبة الموبايلات في مصر (منظومة تليفوني)** 📜، ولا عندك **موديل معين** تحب أفحصلك هل عليه ضريبة في المتجر ولا خالص الضريبة؟';
  }

  if (
    /^(?:اجيب موبايل ايه|تنصحني بايه|ترشحلي ايه|عايز موبايل كويس|موبايل حلو|افضل موبايل|احسن موبايل|what phone should i buy|best phone)$/i.test(
      norm
    )
  ) {
    return 'عشان أرشحلك الموبايل الصح من غير ما تحتار 🎯💛 جاوبني على سؤالين بساط:\n1️⃣ ميزانيتك تقريباً في حدود كام؟\n2️⃣ أولويتك إيه بالظبط (كاميرا وتصوير 📸 · ألعاب وببجي 🎮 · بطارية طويلة 🔋 · ولا كسر زيرو بسعر لقطة)؟';
  }

  if (
    /^(?:سعره كام|بكام ده|بكام|سعره|how much)$/i.test(norm) &&
    resolvePhoneEntities(rawQuery).length === 0
  ) {
    return 'تقصد سعر أي موبايل أو إكسسوار بالظبط يا فندم؟ اكتبلي اسمه (زي S25 Ultra أو iPhone 16 Pro Max أو A56) وهجبلك السعر فوراً ⚡📱';
  }

  return null;
}

const KNOWN_EXTERNAL_UNRELEASED_MODEL_RE =
  /\b(iphone\s*(?:18|19|se\s*4|17e|18e)(?:\s*(?:pro\s*max|pro|plus|air))?|samsung\s*(?:galaxy\s*)?(?:s26|s27|z\s*fold\s*[89]|z\s*flip\s*[89]|a57|a37)(?:\s*(?:ultra|plus|edge|fe))?|galaxy\s*(?:s26|s27)(?:\s*(?:ultra|plus|edge))?|xiaomi\s*(?:16|17)(?:\s*(?:ultra|pro))?|redmi\s*note\s*1[56](?:\s*(?:pro\s*plus|pro))?|vivo\s*x[34]00(?:\s*(?:pro|ultra))?|oppo\s*(?:find\s*x[9]|find\s*x10|reno\s*1[56])(?:\s*pro)?|pixel\s*(?:10|11)(?:\s*(?:pro\s*xl|pro))?|nothing\s*phone\s*[34]|oneplus\s*(?:14|15)(?:\s*pro)?|huawei\s*(?:pura|mate)\s*(?:80|90)(?:\s*pro)?|honor\s*magic\s*[89](?:\s*pro)?|realme\s*gt\s*[89](?:\s*pro)?|infinix\s*note\s*50(?:\s*pro\s*plus)?)\b/i;

/**
 * Extracts a specific phone model requested by the user that is NOT currently available in live in-stock store products.
 */
export function extractUnavailableExternalModel(
  rawQuery: string,
  products: Product[],
  deletedProductsHistory: Product[]
): { modelName: string; reason: 'deleted' | 'out_of_stock_flag' | 'unlisted_external'; matchedDeleted?: Product } | null {
  const normInput = normalizeArabicText(rawQuery);
  const activeProducts = products.filter((p) => p.inStock !== false);

  // 1. Deleted products history exact match
  const exactDeleted = deletedProductsHistory.find((p) => {
    const pNorm = normalizeArabicText(p.name);
    return pNorm.length >= 4 && normInput.includes(pNorm);
  });
  if (exactDeleted) {
    return { modelName: exactDeleted.name, reason: 'deleted', matchedDeleted: exactDeleted };
  }

  // 2. Product exists in array with inStock === false
  const outOfStockProd = products.find((p) => {
    if (p.inStock !== false) return false;
    const pNorm = normalizeArabicText(p.name);
    return pNorm.length >= 4 && normInput.includes(pNorm);
  });
  if (outOfStockProd) {
    return { modelName: outOfStockProd.name, reason: 'out_of_stock_flag' };
  }

  // 3. Recognized phone entity in PHONE_KNOWLEDGE_DB not in active store stock
  const entities = resolvePhoneEntities(rawQuery);
  if (entities.length === 1) {
    const entity = entities[0];
    const priceInfo = buildInternalVsExternalPriceReply(rawQuery, activeProducts);
    if (priceInfo && priceInfo.priceReferences[0]?.sourceKind === 'external_reference') {
      return { modelName: entity.modelName, reason: 'unlisted_external' };
    }
  }

  // 4. Unlisted / upcoming / global phone regex (e.g. iPhone 18 Pro Max, Pixel 11 Pro, Nothing Phone 3)
  const normPhone = normalizeArabicText(rawQuery).replace(/\s+/g, ' ');
  const extMatch = normPhone.match(KNOWN_EXTERNAL_UNRELEASED_MODEL_RE);
  if (extMatch && extMatch[1]) {
    const candidate = extMatch[1]
      .replace(/\b\w/g, (ch) => ch.toUpperCase())
      .replace(/\bIphone\b/, 'iPhone')
      .replace(/\bOneplus\b/, 'OnePlus');
    const foundInStore = findMatchingProducts(candidate, activeProducts);
    if (foundInStore.length === 0) {
      return { modelName: candidate, reason: 'unlisted_external' };
    }
  }

  return null;
}

export function findMatchingProducts(query: string, products: Product[]): Product[] {
  const normQuery = normalizeArabicText(query);
  const stopWords = new Set([
    ...ARABIC_STOP_WORDS,
    'سعر',
    'مواصفات',
    'عليه',
    'ضريبه',
    'الضريبه',
    'اشتري',
    'بتتدفع',
    'شهور',
    'شهر',
  ]);

  const tokens = normQuery.split(' ').filter((t) => t.length >= 2 && !stopWords.has(t));
  if (tokens.length === 0) return [];

  const scored = products
    .filter((p) => p.inStock !== false)
    .map((p) => {
      const target = normalizeArabicText(`${p.name} ${p.brand} ${p.specs}`);
      let score = 0;
      for (const tok of tokens) {
        if (target.includes(tok)) {
          score += tok.length >= 4 ? 3 : 2;
        }
      }
      if (target.includes(normQuery)) score += 10;
      return { product: p, score };
    })
    .filter((item) => item.score >= 3)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, 4).map((s) => s.product);
}

export function formatProductTaxSummary(product: Product): string {
  const priceLine = `${product.pricePrefix ? product.pricePrefix + ' ' : ''}${formatEGP(product.price, 'ar')}`;
  if (product.hasTax) {
    const amount = product.taxAmount?.trim() || 'محددة حسب التقييم';
    const months = product.taxInstallmentMonths?.trim() || 'تُحدد مع المبيعات';
    const notes = product.taxNotes?.trim() ? `\n• ملاحظة: ${product.taxNotes}` : '';
    return `📱 **${product.name}** (${priceLine}):\n• حالة الضريبة: **عليه ضريبة**\n• قيمة الضريبة المسجلة: **${amount}**\n• مدة / نظام السداد: **${months}**${notes}`;
  }
  const clearNote = product.taxNotes?.trim() ? ` (${product.taxNotes})` : '';
  return `📱 **${product.name}** (${priceLine}):\n• حالة الضريبة: **خالص الضريبة / لا توجد ضريبة إضافية مسجلة في التطبيق حالياً**${clearNote} ✅\n• لو حابب تتأكد من أي تفاصيل إضافية تقدر تكلمنا على واتساب الاستفسارات.`;
}

function formatProductBrief(p: Product): string {
  const old =
    p.originalPrice && p.originalPrice > p.price
      ? ` (بدلاً من ${formatEGP(p.originalPrice, 'ar')})`
      : '';
  const tax = p.hasTax
    ? ` · ضريبة: ${p.taxAmount || 'محددة'} (${p.taxInstallmentMonths || '—'})`
    : ' · خالص الضريبة ✅';
  const batt = p.batteryHealth ? ` · بطارية ${p.batteryHealth}%` : '';
  return `• **${p.name}** — ${p.pricePrefix ? p.pricePrefix + ' ' : ''}${formatEGP(p.price, 'ar')}${old}\n  ${p.specs}${batt}${tax}`;
}

export function hydrateKnowledgeAnswer(answer: string, settings: StoreSettings): string {
  return answer
    .replace(/\{\{storeName\}\}|\{storeName\}/g, settings.storeName)
    .replace(/\{\{address\}\}|\{address\}/g, settings.address)
    .replace(/\{\{mapsUrl\}\}|\{mapsUrl\}/g, settings.mapsUrl)
    .replace(/\{\{openingHour\}\}|\{openingHour\}/g, settings.openingHour)
    .replace(/\{\{closingHour\}\}|\{closingHour\}/g, settings.closingHour)
    .replace(/\{\{ordersWhatsApp\}\}|\{ordersWhatsApp\}/g, settings.ordersWhatsApp)
    .replace(/\{\{generalWhatsApp\}\}|\{generalWhatsApp\}/g, settings.generalWhatsApp)
    .replace(/\{\{directPhone\}\}|\{directPhone\}/g, settings.directPhone);
}

function getBigrams(str: string): Set<string> {
  const compact = str.replace(/\s+/g, ' ');
  const grams = new Set<string>();
  for (let i = 0; i < compact.length - 1; i++) {
    grams.add(compact.slice(i, i + 2));
  }
  return grams;
}

function diceSimilarityFromSets(ba: Set<string>, bb: Set<string>): number {
  if (ba.size === 0 || bb.size === 0) return 0;
  let overlap = 0;
  for (const g of ba) {
    if (bb.has(g)) overlap++;
  }
  return (2 * overlap) / (ba.size + bb.size);
}

interface IndexedKnowledgeEntry {
  item: AiKnowledgeItem;
  normQ: string;
  qTokens: string[];
  normKeywords: string[];
  bigrams: Set<string>;
}

const kbIndexCache = new WeakMap<AiKnowledgeItem[], IndexedKnowledgeEntry[]>();

function getIndexedKnowledge(knowledgeBase: AiKnowledgeItem[]): IndexedKnowledgeEntry[] {
  const cached = kbIndexCache.get(knowledgeBase);
  if (cached) return cached;
  const indexed: IndexedKnowledgeEntry[] = knowledgeBase.map((item) => {
    const normQ = normalizeArabicText(item.question);
    const qTokens = normQ
      .split(' ')
      .filter((t) => t.length >= 2 && !ARABIC_STOP_WORDS.has(t));
    const normKeywords = (item.keywords || [])
      .map((kw) => normalizeArabicText(kw))
      .filter(Boolean);
    return {
      item,
      normQ,
      qTokens,
      normKeywords,
      bigrams: getBigrams(normQ),
    };
  });
  kbIndexCache.set(knowledgeBase, indexed);
  return indexed;
}

export interface ScoredKnowledgeMatch {
  item: AiKnowledgeItem;
  score: number;
}

export function findBestKnowledgeMatches(
  rawQuery: string,
  knowledgeBase: AiKnowledgeItem[]
): ScoredKnowledgeMatch[] {
  const normQuery = normalizeArabicText(rawQuery);
  if (!normQuery) return [];

  const queryTokens = normQuery
    .split(' ')
    .filter((t) => t.length >= 2 && !ARABIC_STOP_WORDS.has(t));
  const queryBigrams = getBigrams(normQuery);
  const indexed = getIndexedKnowledge(knowledgeBase);

  const results: ScoredKnowledgeMatch[] = [];

  for (const entry of indexed) {
    const { item, normQ, qTokens, normKeywords, bigrams } = entry;
    let score = 0;

    if (normQuery === normQ) {
      score += 1000;
    } else if (normQ.includes(normQuery) && normQuery.length >= 5) {
      score += 360;
    } else if (normQuery.includes(normQ) && normQ.length >= 5) {
      score += 320;
    }

    // Check keywords
    let bestKwScore = 0;
    for (const nkw of normKeywords) {
      if (normQuery === nkw) {
        bestKwScore = Math.max(bestKwScore, 520);
      } else if (normQuery.includes(nkw) && nkw.length >= 4) {
        bestKwScore = Math.max(bestKwScore, 190 + Math.min(nkw.length * 4, 80));
      } else if (nkw.includes(normQuery) && normQuery.length >= 5) {
        bestKwScore = Math.max(bestKwScore, 140);
      }
    }
    score += bestKwScore;

    // Token overlap
    if (queryTokens.length > 0 && qTokens.length > 0) {
      let matchedCount = 0;
      for (const qt of queryTokens) {
        if (qTokens.some((itemTok) => itemTok === qt || (qt.length >= 4 && itemTok.includes(qt)))) {
          matchedCount++;
        }
      }
      const coverage = matchedCount / queryTokens.length;
      const reverseCoverage = matchedCount / qTokens.length;
      score += coverage * 130 + reverseCoverage * 70;
    }

    // Bigram Dice similarity on normalized question text
    const dice = normQuery === normQ ? 1 : diceSimilarityFromSets(queryBigrams, bigrams);
    score += dice * 140;

    if (item.isCustom && score >= 120) {
      score += 25;
    }

    if (score >= 95) {
      results.push({ item, score });
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, 6);
}

export function mergeAiKnowledgeWithDefaults(
  cloudItems: AiKnowledgeItem[] | undefined,
  defaultItems: AiKnowledgeItem[] = DEFAULT_AI_KNOWLEDGE_BASE
): AiKnowledgeItem[] {
  if (!Array.isArray(cloudItems) || cloudItems.length === 0) {
    return defaultItems;
  }
  const map = new Map<string, AiKnowledgeItem>();
  for (const item of defaultItems) {
    map.set(item.id, item);
  }
  for (const item of cloudItems) {
    if (item && item.id && item.question && item.answer) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

const LEADING_WA_PREFIX_RE =
  /^و(?=(?:ايه|إيه|أي|اي|اذا|ازاي|إزاي|امتى|إمتى|امك|أمك|انت|إنت|انتم|اسم|اسعار|سعر|سؤال|هل|كم|كام|بكام|مين|فين|ليه|متى|متي|عندكم|عايز|عاوز|محتاج|ممكن|قولي|قلي|عنوان|مواعيد|ميعاد|صيانة|شاحن|سماعة|ضريبة|ضرايب|كسر|مستعمل|ايفون|آيفون|سامسونج|شاومي|ريدمي|بوكو|اوبو|أوبو|فيفو|انفينيكس|إنفينيكس|فاضي|زعلان|عامل|اخبار|أخبار|طمني|شغلك|الشبكة|الضمان|التوصيل|البدل)(?=\s|$|[؟?]))/i;

const MULTI_CLAUSE_CONNECTOR_RE =
  /\s*(?:،\s*و?|\s+وكمان\s+|\s+وبرضو\s+|\s+وبردو\s+|\s+وبعدين\s+|\s+وسؤال\s+تاني\s+|\s+وتاني\s+حاجة\s+|\s+وغير\s+كده\s+|\s+وقولي\s+كمان\s+|\s+وايه\s+كمان\s+)/gi;

const INLINE_WA_QUESTION_SPLIT_RE =
  /\s+(?=و(?:ايه|إيه|ازاي|إزاي|امتى|إمتى|متى|هل|كام|بكام|مين|فين|ليه|انت|إنت|اسم|امك|أمك|سعر|اسعار|ضريبة|ضرايب|عندكم|عايز|عاوز|ممكن|قولي|صيانة|توصيل|عنوان|مواعيد|فاضي|زعلان|عامل|كسر|بطارية|شاحن)(?=\s|$|[؟?]))/i;

function cleanSplitClause(clause: string, isFromSplit: boolean): string {
  const trimmed = clause.trim().replace(/^[،,.\-–—]+|[،,.]+$/g, '').trim();
  if (!trimmed || !isFromSplit) return trimmed;
  return trimmed.replace(LEADING_WA_PREFIX_RE, '').trim();
}

export function splitCompoundQuestions(
  rawInput: string,
  knowledgeBase: AiKnowledgeItem[] = DEFAULT_AI_KNOWLEDGE_BASE
): string[] {
  const trimmed = rawInput.trim();
  if (!trimmed) return [];

  const normTrimmed = normalizeArabicText(trimmed);
  const fullKb = findBestKnowledgeMatches(trimmed, knowledgeBase);
  if (
    fullKb.length > 0 &&
    fullKb[0].score >= 900 &&
    Math.abs(normTrimmed.length - normalizeArabicText(fullKb[0].item.question).length) <= 6
  ) {
    return [trimmed];
  }

  const roughParts = trimmed
    .split(/[؟?\n؛;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const expanded: string[] = [];
  for (const part of roughParts) {
    const subParts = part
      .split(MULTI_CLAUSE_CONNECTOR_RE)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const sp of subParts) {
      const normSp = normalizeArabicText(sp);
      const isComparison = /فرق|مقارن|بين\s+\S+/i.test(normSp);
      const spKb = findBestKnowledgeMatches(sp, knowledgeBase);
      const isExactSpMatch =
        spKb.length > 0 &&
        spKb[0].score >= 900 &&
        Math.abs(normSp.length - normalizeArabicText(spKb[0].item.question).length) <= 6;
      if (!isComparison && !isExactSpMatch) {
        const inlineParts = sp
          .split(INLINE_WA_QUESTION_SPLIT_RE)
          .map((x) => x.trim())
          .filter(Boolean);
        if (
          inlineParts.length > 1 &&
          inlineParts.every((seg) => normalizeArabicText(seg).split(' ').filter(Boolean).length >= 2)
        ) {
          expanded.push(...inlineParts);
          continue;
        }
      }
      expanded.push(sp);
    }
  }

  const isMulti = expanded.length > 1;
  const cleaned = expanded
    .map((c, idx) => cleanSplitClause(c, isMulti && idx > 0))
    .filter((c) => c.length >= 2);

  if (cleaned.length <= 1) return [trimmed];
  return cleaned.slice(0, 6);
}

export function detectCustomerEmotion(rawInput: string): string | null {
  const analysis = analyzeCustomerSentiment(rawInput);
  return analysis.empathyResponse;
}

export interface ProcessMessageContext {
  products: Product[];
  deletedProductsHistory: Product[];
  settings: StoreSettings;
  knowledgeBase?: AiKnowledgeItem[];
  cartItems?: CartItem[];
  orders?: Order[];
  tickerNews?: TickerNewsItem[];
  stockAlerts?: StockAlertSubscription[];
}

function processSingleQuestion(
  rawInput: string,
  context: Omit<ProcessMessageContext, 'knowledgeBase'> & { knowledgeBase: AiKnowledgeItem[] }
): AssistantReply {
  const input = rawInput.trim();
  const q = input.toLowerCase();
  const normInput = normalizeArabicText(input);
  const {
    products,
    deletedProductsHistory,
    settings,
    knowledgeBase: kb,
    cartItems = [],
    orders = [],
    tickerNews = [],
    stockAlerts = [],
  } = context;
  const sentiment = analyzeCustomerSentiment(input);
  const userRequestedProducts = isProductDisplayRequested(input);

  // 1. Security Isolation: Never expose Admin PIN or server/admin secrets
  if (isAdminSecretRequest(q)) {
    return {
      text: 'عذراً يا فندم، بيانات لوحة الإدارة والرمز السري محمية ومخصصة لإدارة المتجر فقط ولا يمكنني الاطلاع عليها أو عرضها 🔒🛡️. أقدر أساعدك في اختيار موبايل أو معرفة الأسعار والضريبة فوراً!',
      matchedByKnowledgeBase: true,
      intent: 'admin_secret_blocked',
      suppressStoreProducts: true,
      sentiment,
    };
  }

  // 2. App Problem & Self-Recovery Detection
  const problemModule = detectAppProblemModule(input);
  if (problemModule || isTechnicalBugReport(q)) {
    return {
      text: 'حقك علينا يا فندم! ❤️🛠️ تم رصد المشكلة وتشغيل فحص واسترداد التطبيق التلقائي مع تسجيل البلاغ الفني لإدارة المتجر لحله فوراً دون التأثير على سلتك أو محادثتك.',
      shouldSaveReport: true,
      reportMessage: input,
      matchedByKnowledgeBase: true,
      intent: 'app_problem_recovery',
      detectedProblemModule: problemModule || 'product_catalog',
      suppressStoreProducts: true,
      sentiment,
    };
  }

  // 3. App-linked Live Cart & Order Tracking Inquiries (scoped strictly to current user's cart or explicit tracking code!)
  const trackingMatch = input.match(/\b(W[MG]-[A-Z0-9-]{3,16})\b/i);
  if (trackingMatch) {
    const code = trackingMatch[1].toUpperCase();
    const matchedOrder = orders.find((o) => o.trackingCode.toUpperCase() === code);
    if (matchedOrder) {
      const statusLabel =
        matchedOrder.status === 'delivered'
          ? 'تم التسليم بنجاح 🎉'
          : matchedOrder.status === 'shipped'
            ? 'تم الشحن وفي الطريق إليك 🚚✨'
            : matchedOrder.status === 'cancelled'
              ? 'ملغي ❌'
              : 'قيد التجهيز والتأكيد 📦';
      return {
        text: `📦 **حالة الطلب ${matchedOrder.trackingCode}:**\n• الحالة الحالية: **${statusLabel}**\n• المحافظة: ${matchedOrder.governorate}\n• الإجمالي: **${formatEGP(matchedOrder.total, 'ar')}**\nلو احتجت أي تعديل كلمنا على واتساب الطلبات فوراً ❤️`,
        matchedByKnowledgeBase: true,
        intent: 'order_tracking',
        suppressStoreProducts: true,
        sentiment,
      };
    }
    return {
      text: `بحثت عن كود التتبع **${code}** في الطلبات المتزامنة حالياً وملاقيتوش 🔍. اتأكد من كتابة الكود مظبوط أو ابعتلنا رسالة على واتساب الطلبات (${settings.ordersWhatsApp}) وهنراجعهولك فوراً!`,
      matchedByKnowledgeBase: true,
      intent: 'order_tracking',
      suppressStoreProducts: true,
      sentiment,
    };
  }

  if (/(?:سلة المشتريات|سله المشتريات|السلة فيها|السله فيها|سلتى|سلتي|my cart|in my cart)/i.test(normInput)) {
    if (cartItems.length === 0) {
      return {
        text: 'سلة المشتريات عندك فاضية حالياً 🛒. لما تعجبك أي حاجة قولي اسمها أو ميزانيتك وأنا أجهزهالك فوراً!',
        matchedByKnowledgeBase: true,
        intent: 'cart_inquiry',
        suppressStoreProducts: true,
        sentiment,
      };
    }
    const cartTotal = cartItems.reduce((sum, ci) => sum + ci.product.price * ci.quantity, 0);
    const lines = cartItems
      .map((ci) => `• ${ci.product.name} (×${ci.quantity}) — ${formatEGP(ci.product.price * ci.quantity, 'ar')}`)
      .join('\n');
    return {
      text: `🛒 **محتويات سلة مشترياتك الحالية:**\n${lines}\n\n💰 **الإجمالي:** ${formatEGP(cartTotal, 'ar')}\nتقدر تفتح السلة وتكمل الطلب في أي وقت ✨`,
      matchedByKnowledgeBase: true,
      intent: 'cart_inquiry',
      suppressStoreProducts: true,
      sentiment,
    };
  }

  // 4. Exact KB Match (score >= 900) preserves all 1,900+ curated Egyptian/emotional/FAQ answers cleanly!
  const kbMatches = findBestKnowledgeMatches(input, kb);
  if (kbMatches.length > 0 && kbMatches[0].score >= 900) {
    const best = kbMatches[0].item;
    const shouldShowProducts =
      userRequestedProducts &&
      (best.category === 'models' || best.category === 'recommendations');
    const relatedProducts = shouldShowProducts
      ? findMatchingProducts(input, products).slice(0, 2)
      : undefined;
    return {
      text: hydrateKnowledgeAnswer(best.answer, settings),
      suggestedProducts: relatedProducts?.length ? relatedProducts : undefined,
      matchedByKnowledgeBase: true,
      matchedQuestionId: best.id,
      intent: best.category === 'greetings' ? 'humor_or_sentiment' : 'store_catalog_price',
      suppressStoreProducts: !shouldShowProducts,
      sentiment,
    };
  }

  // 5. Check deleted / out-of-stock / unavailable external product BEFORE general FAQ fallbacks
  const unavailableCheck = extractUnavailableExternalModel(
    input,
    products,
    deletedProductsHistory
  );
  if (unavailableCheck?.reason === 'deleted' && unavailableCheck.matchedDeleted) {
    const delProd = unavailableCheck.matchedDeleted;
    return {
      text: `للأسف موديل **${delProd.name}** خلصان حالياً ومش متوفر في مخزون وجيه ستور دلوقتي 😔🙏.\n📌 لو حابب تعرف مواصفاته وسعره الاسترشادي بره المحل، تقدر تشوف آخر تفاصيله المسجلة (${delProd.specs} · ~${formatEGP(delProd.price, 'ar')} استرشادياً).\n\n🔔 **ولما يتوفر في المتجر هبعتلك إشعار فوراً!**`,
      matchedByKnowledgeBase: true,
      intent: 'unavailable_external_lookup',
      unavailableRequestedModel: delProd.name,
      suppressStoreProducts: true,
      sentiment,
    };
  }

  // 6. Product-specific Tax & Customs Queries (reads live Firestore product fields!)
  const isTaxQuestion =
    q.includes('ضريب') ||
    q.includes('جمارك') ||
    q.includes('جمرك') ||
    q.includes('تليفوني') ||
    q.includes('imei') ||
    q.includes('رسوم') ||
    q.includes('بتتدفع في كام شهر');

  if (isTaxQuestion) {
    const matched = findMatchingProducts(input, products);
    if (matched.length > 0) {
      const summaries = matched.slice(0, 2).map(formatProductTaxSummary).join('\n\n');
      return {
        text: `فحصتلك بيانات المنتج في مخزون وجيه ستور حالياً 🔍:\n\n${summaries}`,
        suggestedProducts: userRequestedProducts ? matched.slice(0, 2) : undefined,
        matchedByKnowledgeBase: true,
        intent: 'tax_customs',
        suppressStoreProducts: !userRequestedProducts,
        sentiment,
      };
    }
  }

  // 7. Live Store Address & Working Hours (always synced with live StoreSettings!)
  if (
    q.includes('مكانكم') ||
    q.includes('عنوان') ||
    q.includes('الفرع') ||
    q.includes('إنتوا فين') ||
    q.includes('انتوا فين') ||
    q.includes('لوكيشن')
  ) {
    return {
      text: `إحنا في مقر **${settings.storeName}** 📍❤️\n• العنوان: ${settings.address}\n• رابط الخريطة: ${settings.mapsUrl}\nوتقدر تطلب أونلاين من التطبيق وهنوصلهولك لحد باب بيتك!`,
      matchedByKnowledgeBase: true,
      intent: 'store_catalog_price',
      suppressStoreProducts: true,
      sentiment,
    };
  }

  if (q.includes('بتفتحوا') || q.includes('بتقفلوا') || q.includes('مواعيد') || q.includes('فاتحين')) {
    return {
      text: `مواعيد عمل الفرع يومياً من الساعة **${settings.openingHour}** حتى **${settings.closingHour}** 🕒💛 (ويوم الجمعة بعد الصلاة مباشرة).\nوالتطبيق شغال معاك 24 ساعة تقدر تطلب منه في أي وقت!`,
      matchedByKnowledgeBase: true,
      intent: 'store_catalog_price',
      suppressStoreProducts: true,
      sentiment,
    };
  }

  // 8. Brand release date / company updates -> Always route to Gemini + Google Search Grounding for exact dates!
  if (isBrandReleaseOrUpdateQuery(input)) {
    const brandTrackerHit = findBrandReleaseOrUpdateInfo(input);
    const relatedTicker = tickerNews.find((tn) =>
      normInput.includes(normalizeArabicText(tn.brand))
    );
    const offlineSummary = brandTrackerHit
      ? `📅 **تحديثات ومواعيد ${brandTrackerHit.brand}:**\n• أحدث نظام وواجهة: **${brandTrackerHit.latestOsAndUi}**\n• أحدث الإصدارات:\n${brandTrackerHit.recentFlagships.map((r) => `  - ${r.model}: ${r.launchDate}`).join('\n')}\n• الإصدارات القادمة:\n${brandTrackerHit.upcomingReleases.map((u) => `  - ${u.model}: ${u.expectedWindow} (${u.highlights})`).join('\n')}${relatedTicker ? `\n\n📰 من شريط أخبار المتجر: ${relatedTicker.title}` : ''}`
      : '';

    return {
      text: offlineSummary,
      matchedByKnowledgeBase: false,
      requiresLiveGeminiOrGrounding: true,
      intent: 'brand_release_update',
      unavailableRequestedModel: unavailableCheck?.modelName,
      suppressStoreProducts: true,
      sentiment,
    };
  }

  // 9. Multi-axis phone comparison (Phase 1 & 2) runs BEFORE generic brand-vs-brand FAQs
  const comparison = buildPhoneComparisonReply(input, products);
  if (comparison) {
    return {
      text: comparison.reply,
      suggestedProducts: userRequestedProducts ? comparison.suggestedProducts : undefined,
      priceReferences: comparison.priceReferences,
      matchedByKnowledgeBase: true,
      intent: 'phone_comparison',
      suppressStoreProducts: !userRequestedProducts,
      sentiment,
    };
  }

  // 9.5 Guided Interactive Needs Discovery ("عايز موبايل؟ عايزه للشغل ولا اللعب ولا البرمجة ولا المونتاج؟")
  const discovery = detectNeedsDiscoveryPrompt(input, products);
  if (discovery) {
    return {
      text: discovery.reply,
      suggestedProducts: discovery.suppressStoreProducts ? undefined : discovery.suggestedProducts,
      matchedByKnowledgeBase: true,
      intent: discovery.stage === 'recommend' ? 'phone_recommendation' : 'clarification_needed',
      suppressStoreProducts: discovery.suppressStoreProducts,
      interactiveOptions: discovery.interactiveOptions,
      needsDiscoveryDomain: discovery.domain,
      sentiment,
    };
  }

  // 10. Multi-meaning, ambiguous, or Socratic counter-question check
  const multiClarification = detectMultiMeaningOrClarifyingQuery(input);
  if (multiClarification) {
    return {
      text: multiClarification,
      matchedByKnowledgeBase: true,
      intent: 'multi_meaning_clarification',
      suppressStoreProducts: true,
      sentiment,
    };
  }

  // 11. Unavailable / external model: fetch everything from outside + notify when available!
  if (unavailableCheck) {
    const priceCheck = buildInternalVsExternalPriceReply(input, products);
    // If the model isn't in local Phone DB OR user wants rich live search, let Gemini + Google Search enrich it while keeping unavailable flag!
    const shouldEnrichWithGemini = !priceCheck || /احدث|تاريخ|هينزل|مواصفات كاملة|عيوب|مميزات|بره|عالمي|search|specs/i.test(normInput);
    if (priceCheck && !shouldEnrichWithGemini) {
      return {
        text: priceCheck.reply,
        priceReferences: priceCheck.priceReferences,
        matchedByKnowledgeBase: true,
        intent: 'unavailable_external_lookup',
        unavailableRequestedModel: unavailableCheck.modelName,
        suppressStoreProducts: true,
        sentiment,
      };
    }
    return {
      text: priceCheck?.reply || '',
      priceReferences: priceCheck?.priceReferences,
      matchedByKnowledgeBase: false,
      requiresLiveGeminiOrGrounding: true,
      intent: 'unavailable_external_lookup',
      unavailableRequestedModel: unavailableCheck.modelName,
      suppressStoreProducts: true,
      sentiment,
    };
  }

  // 12. High-confidence Q&A match from Cloud-Synced KB (score >= 420)
  if (kbMatches.length > 0 && kbMatches[0].score >= 420) {
    const best = kbMatches[0].item;
    const shouldShowProducts =
      userRequestedProducts &&
      (best.category === 'models' || best.category === 'recommendations');
    const relatedProducts = shouldShowProducts
      ? findMatchingProducts(input, products).slice(0, 2)
      : undefined;
    return {
      text: hydrateKnowledgeAnswer(best.answer, settings),
      suggestedProducts: relatedProducts?.length ? relatedProducts : undefined,
      matchedByKnowledgeBase: true,
      matchedQuestionId: best.id,
      intent: best.category === 'greetings' ? 'humor_or_sentiment' : 'store_catalog_price',
      suppressStoreProducts: !shouldShowProducts,
      sentiment,
    };
  }

  // 13. Budget-based recommendations ("معايا X جنيه" or "تحت X") using LIVE products
  const budgetMatch = input.match(/(\d{4,6})/);
  if (
    budgetMatch &&
    (q.includes('معايا') ||
      q.includes('حدود') ||
      q.includes('تحت') ||
      q.includes('ميزاني') ||
      q.includes('أجيب') ||
      q.includes('اجيب') ||
      q.includes('budget') ||
      q.includes('around'))
  ) {
    const budget = Number(budgetMatch[1]);
    const nearBudget = products
      .filter(
        (p) =>
          p.inStock !== false &&
          p.condition !== 'service' &&
          p.condition !== 'accessory' &&
          p.price <= budget * 1.15 &&
          p.price >= budget * 0.55
      )
      .sort((a, b) => Math.abs(a.price - budget) - Math.abs(b.price - budget))
      .slice(0, 4);

    if (nearBudget.length > 0) {
      return {
        text: `في حدود ميزانية **${formatEGP(budget, 'ar')}** دي أفضل الأجهزة المتوفرة حالياً في وجيه ستور 📱🔥:\n\n${nearBudget.map(formatProductBrief).join('\n\n')}`,
        suggestedProducts: nearBudget,
        matchedByKnowledgeBase: true,
        intent: 'phone_recommendation',
        suppressStoreProducts: false,
        sentiment,
      };
    }
  }

  // 14. Direct in-stock product lookup ONLY when user asked for product / price / model specs
  const exactProducts = userRequestedProducts ? findMatchingProducts(input, products) : [];
  if (exactProducts.length > 0 && userRequestedProducts) {
    return {
      text: `اتفضل تفاصيل وأسعار البحث من مخزون وجيه ستور الحي (أسعار رسمية داخل المحل ✅) 📱✨:\n\n${exactProducts.map(formatProductBrief).join('\n\n')}\n\nتحب أضيفلك جهاز منهم للسلة ولا نقارنه بموديل تاني؟`,
      suggestedProducts: exactProducts,
      matchedByKnowledgeBase: true,
      intent: 'store_catalog_price',
      suppressStoreProducts: false,
      sentiment,
    };
  }

  // 15. Use-case & shopping brand fallbacks ONLY when user explicitly asked for shopping/recommendations
  if (userRequestedProducts) {
    if (q.includes('ببجي') || q.includes('العاب') || q.includes('ألعاب') || q.includes('جيمنج') || q.includes('gaming')) {
      const gaming = products
        .filter((p) => p.inStock !== false && /120|144|elite|gen 3|8200|8300|9300|9400|gt/i.test(`${p.specs} ${p.name}`))
        .slice(0, 4);
      if (gaming.length > 0) {
        return {
          text: `للألعاب وببجي بدون تقطيع وشاشات 120Hz/144Hz، دول أقوى الترشيحات المتاحة حالياً 🎮🔥:\n\n${gaming.map(formatProductBrief).join('\n\n')}`,
          suggestedProducts: gaming,
          matchedByKnowledgeBase: true,
          intent: 'phone_recommendation',
          suppressStoreProducts: false,
          sentiment,
        };
      }
    }

    if (q.includes('كسر زيرو') || q.includes('مستعمل')) {
      const used = products.filter(
        (p) => p.inStock !== false && (p.category === 'used' || p.condition === 'kasr-zero' || p.condition === 'used')
      );
      if (used.length > 0) {
        return {
          text: `دي الأجهزة **المستعملة وكسر الزيرو المضمونة** المتاحة حالياً بضمان وفاتورة وجيه ستور ✨🔋:\n\n${used.map(formatProductBrief).join('\n\n')}`,
          suggestedProducts: used,
          matchedByKnowledgeBase: true,
          intent: 'store_catalog_price',
          suppressStoreProducts: false,
          sentiment,
        };
      }
    }
  }

  // 16. If customer only expressed feelings/mood (no concrete question or product request), reply warmly!
  const hasRealQuestionWords =
    /[؟?]/.test(input) ||
    /(?:^|\s)(?:امتى|امتي|سعر|اسعار|بكام|هينزل|تحديث|يعني ايه|كيف|ازاي|فين|ليه|كم|كام|هل|ما هو|ما هي|ايه الفرق|قارن|مواصفات|اشتري|اطلب|رشحلي|تنصحني|what|why|how|when|where|which|price|specs|compare|buy)(?:\s|$)/i.test(
      normInput
    ) ||
    normInput.split(' ').filter(Boolean).length >= 22;

  if (sentiment.empathyResponse && !hasRealQuestionWords) {
    return {
      text: sentiment.empathyResponse,
      matchedByKnowledgeBase: true,
      intent: 'humor_or_sentiment',
      suppressStoreProducts: true,
      sentiment,
    };
  }

  // 17. Alert summary query
  if (/(?:اشعاراتي المحجوزه|تنبيهات التوفر|منتظر توفر)/i.test(normInput) && stockAlerts.length > 0) {
    const activeWatch = stockAlerts
      .filter((a) => !a.fulfilled)
      .slice(0, 5)
      .map((a) => `• ${a.modelTitle}`)
      .join('\n');
    if (activeWatch) {
      return {
        text: `🔔 **الأجهزة اللي مفعّل عليها تنبيه التوفر حالياً:**\n${activeWatch}\nأول ما أي موديل منهم يوصل المخزون هيوصلك إشعار فوري!`,
        matchedByKnowledgeBase: true,
        intent: 'store_catalog_price',
        suppressStoreProducts: true,
        sentiment,
      };
    }
  }

  // 17.5 High-confidence match from the 106,000+ Egyptian Dialect & Multi-Domain Corpus
  const corpusHits = searchEgyptian100kCorpus(input, 2);
  if (corpusHits.length > 0 && corpusHits[0].score >= 82) {
    const topCorpus = corpusHits[0].record;
    const prefix = sentiment.empathyPrefix ? `${sentiment.empathyPrefix}\n\n` : '';
    return {
      text: `${prefix}${topCorpus.a}`,
      matchedByKnowledgeBase: true,
      matchedQuestionId: topCorpus.id,
      intent: 'general_knowledge',
      suppressStoreProducts: true,
      sentiment,
    };
  }

  // 18. Route ALL unknown, multilingual, Arabizi, complex, multi-meaning, and general-world queries
  // directly to Server Gemini API ("gemini-4-hydrogen") + Google Search Grounding!
  return {
    text: '',
    matchedByKnowledgeBase: false,
    intent: 'general_knowledge',
    sentiment,
    suppressStoreProducts: !userRequestedProducts,
    requiresLiveGeminiOrGrounding: true,
  };
}

const NUMBER_BADGES = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣'];

export function processCustomerMessage(
  rawInput: string,
  context: ProcessMessageContext
): AssistantReply {
  const input = rawInput.trim();
  const kb =
    context.knowledgeBase && context.knowledgeBase.length > 0
      ? context.knowledgeBase
      : DEFAULT_AI_KNOWLEDGE_BASE;

  // Global admin secret check before any splitting
  if (isAdminSecretRequest(input.toLowerCase())) {
    return {
      text: 'عذراً يا فندم، بيانات لوحة الإدارة والرمز السري محمية ومخصصة لإدارة المتجر فقط ولا يمكنني الاطلاع عليها أو عرضها 🔒🛡️. أقدر أساعدك في اختيار موبايل أو معرفة الأسعار والضريبة فوراً!',
      matchedByKnowledgeBase: true,
      suppressStoreProducts: true,
    };
  }

  const parts = splitCompoundQuestions(input, kb);
  if (parts.length <= 1) {
    return processSingleQuestion(input, {
      ...context,
      knowledgeBase: kb,
    });
  }

  const seenIds = new Set<string>();
  const seenTexts = new Set<string>();
  const matchedReplies: string[] = [];
  const unmatchedQuestions: string[] = [];
  const suggestedMap = new Map<string, Product>();
  let shouldSaveReport = false;
  let detectedProblemModule: AppModuleId | undefined;
  let unavailableModel: string | undefined;
  let anyProductRequested = isProductDisplayRequested(input);
  const reportMessages: string[] = [];

  for (const part of parts) {
    if (isProductDisplayRequested(part)) anyProductRequested = true;
    const res = processSingleQuestion(part, {
      ...context,
      knowledgeBase: kb,
    });

    if (res.shouldSaveReport) {
      shouldSaveReport = true;
      if (res.reportMessage) reportMessages.push(res.reportMessage);
    }
    if (res.detectedProblemModule && !detectedProblemModule) {
      detectedProblemModule = res.detectedProblemModule;
    }
    if (res.unavailableRequestedModel && !unavailableModel) {
      unavailableModel = res.unavailableRequestedModel;
    }
    for (const prod of res.suggestedProducts || []) {
      if (!suggestedMap.has(prod.id)) {
        suggestedMap.set(prod.id, prod);
      }
    }

    if (res.matchedByKnowledgeBase && res.text) {
      if (res.matchedQuestionId && seenIds.has(res.matchedQuestionId)) {
        continue;
      }
      if (seenTexts.has(res.text)) {
        continue;
      }
      if (res.matchedQuestionId) seenIds.add(res.matchedQuestionId);
      seenTexts.add(res.text);
      matchedReplies.push(res.text);
    } else {
      unmatchedQuestions.push(part);
    }
  }

  const combinedSuggested = anyProductRequested
    ? Array.from(suggestedMap.values()).slice(0, 4)
    : [];
  const wholeSentiment = analyzeCustomerSentiment(input);

  if (unmatchedQuestions.length === 0 && matchedReplies.length > 0) {
    const formatted =
      matchedReplies.length === 1
        ? matchedReplies[0]
        : matchedReplies
            .map((txt, idx) => `${NUMBER_BADGES[idx] || `${idx + 1}-`} ${txt}`)
            .join('\n\n');

    return {
      text: formatted,
      shouldSaveReport: shouldSaveReport || undefined,
      reportMessage: reportMessages.length ? reportMessages.join(' | ') : undefined,
      detectedProblemModule,
      suggestedProducts: combinedSuggested.length ? combinedSuggested : undefined,
      matchedByKnowledgeBase: true,
      unavailableRequestedModel: unavailableModel,
      suppressStoreProducts: !anyProductRequested,
      sentiment: wholeSentiment,
    };
  }

  return {
    text:
      matchedReplies.length > 0
        ? matchedReplies
            .map((txt, idx) => `${NUMBER_BADGES[idx] || `${idx + 1}-`} ${txt}`)
            .join('\n\n')
        : '',
    partialReplies: matchedReplies.length ? matchedReplies : undefined,
    unmatchedQuestions: unmatchedQuestions.length ? unmatchedQuestions : undefined,
    shouldSaveReport: shouldSaveReport || undefined,
    reportMessage: reportMessages.length ? reportMessages.join(' | ') : undefined,
    detectedProblemModule,
    suggestedProducts: combinedSuggested.length ? combinedSuggested : undefined,
    matchedByKnowledgeBase: false,
    unavailableRequestedModel: unavailableModel,
    suppressStoreProducts: !anyProductRequested,
    sentiment: wholeSentiment,
  };
}

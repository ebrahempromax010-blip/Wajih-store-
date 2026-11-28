import type { AiKnowledgeItem, Product, StoreSettings } from '../types/store';
import { DEFAULT_AI_KNOWLEDGE_BASE } from '../data/aiKnowledgeBase';
import { formatEGP } from './storeLogic';

export interface AssistantReply {
  text: string;
  shouldSaveReport?: boolean;
  reportMessage?: string;
  suggestedProducts?: Product[];
  matchedByKnowledgeBase: boolean;
  matchedQuestionId?: string;
  partialReplies?: string[];
  unmatchedQuestions?: string[];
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
  return text
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ايفون/g, 'iphone')
    .replace(/سامسونج/g, 'samsung')
    .replace(/شاومي|شاومى/g, 'xiaomi')
    .replace(/ريدمي/g, 'redmi')
    .replace(/بوكو/g, 'poco')
    .replace(/اوبو/g, 'oppo')
    .replace(/فيفو/g, 'vivo')
    .replace(/انفينيكس|انفنكس/g, 'infinix')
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
  // Load defaults first, then overlay cloud items so admin edits & custom Q&As win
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
  // Keep intact only if the ENTIRE message is practically an exact KB question (no compound tail attached)
  if (
    fullKb.length > 0 &&
    fullKb[0].score >= 900 &&
    Math.abs(normTrimmed.length - normalizeArabicText(fullKb[0].item.question).length) <= 6
  ) {
    return [trimmed];
  }

  // Step 1: split on explicit question marks / newlines / semicolons
  const roughParts = trimmed
    .split(/[؟?\n؛;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  // Step 2: split on compound Arabic connectors within each piece
  const expanded: string[] = [];
  for (const part of roughParts) {
    const subParts = part
      .split(MULTI_CLAUSE_CONNECTOR_RE)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const sp of subParts) {
      // Avoid splitting explicit product comparisons like "الفرق بين آيفون وسامسونج"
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
  const norm = normalizeArabicText(rawInput);
  if (!norm) return null;

  // 1. User asking/teasing if Jeevy is upset or angry at work
  if (
    /(?:انت|هو انت|مالك).*(?:زعلان|متضايق|مخنوق|قرفان|مقهور|عصبي)/.test(norm) ||
    /زعلان (?:في شغلك|فشغلك|من شغلك|ليه)/.test(norm)
  ) {
    return 'لا ي غالى هزعل من مين غير من ام الشبكه الى 24 ساعه زي الوفت دي🤣🤣🤣';
  }

  // 2. User soothing/reconciling with Jeevy ("خلاص ما تتضايقش", "ما تزعلش", "اضبط نفسك")
  if (/(?:ما تتضايقش|متتضايقش|اتضايق|اضبط نفسك|خلاص متتضايقش)/.test(norm)) {
    return 'أيوه كده، أضبط نفسك، أنا مش فايق، قول يا صاحبي أنت عايز إيه 😂💛';
  }
  if (/(?:ما تزعلش|متزعلش|ماتزعلش|حقك عليا|اسف يا جيفي|مش زعلان)/.test(norm)) {
    return 'يا عم خلاص بقى مش زعلان يا عم، ما توجعش دماغي بقى يلا، يلا يا حبيبي رد عليا 😂❤️';
  }

  // 3. Customer expressing sadness, stress, frustration, anxiety, loneliness
  if (
    /(?:^|\s)(?:انا )?(?:زعلان|مخنوق|حزين|مكتئب|مقهور|محبط|متضايق|تعبان نفسيا|زهقان|قلقان|مضغوط|هعيط|محدش بيسال|وحيد|قرفان)(?:\s|$)/.test(
      norm
    )
  ) {
    return 'سلامة قلبك يا غالي من أي ضيقة أو زعل ❤️🫂 مفيش حاجة في الدنيا تستاهل زعلك، خد نفس عميق وروق بالك، وإحنا هنا بنسمعك وندردش معاك في أي وقت لحد ما تضحك من قلبك 😂🌈💛';
  }

  // 4. Customer expressing anger or impatience
  if (/(?:عصبي|متعصب|اتنرفزت|نفذ صبري|انجز بسرعة|مستعجل اوي)/.test(norm)) {
    return 'هدي أعصابك يا بطل وعيني ليك فوراً ⚡❤️ قولي طلبك في سطر واحد وأنا أخلصهولك في ثانية من غير أي تأخير!';
  }

  // 5. Customer expressing joy, warmth, or affection toward Jeevy/store
  if (/(?:بحبك|فرحان اوي|مبسوط جدا|دمك خفيف|انت عسل|انت جامد|احلى مساعد|يا روحي|يا قلبي)/.test(norm)) {
    return 'يا عم قلبي الصغير لا يتحمل الكلام الحلو ده والله 😂❤️🥳 ربنا يسعد قلبك دايماً ويديم الابتسامة عليك يا غالي! 💛✨';
  }

  return null;
}

function processSingleQuestion(
  rawInput: string,
  context: {
    products: Product[];
    deletedProductsHistory: Product[];
    settings: StoreSettings;
    knowledgeBase: AiKnowledgeItem[];
  }
): AssistantReply {
  const input = rawInput.trim();
  const q = input.toLowerCase();
  const normInput = normalizeArabicText(input);
  const { products, deletedProductsHistory, settings, knowledgeBase: kb } = context;

  // 1. Security Isolation: Never expose Admin PIN or server/admin secrets
  if (isAdminSecretRequest(q)) {
    return {
      text: 'عذراً يا فندم، بيانات لوحة الإدارة والرمز السري محمية ومخصصة لإدارة المتجر فقط ولا يمكنني الاطلاع عليها أو عرضها 🔒🛡️. أقدر أساعدك في اختيار موبايل أو معرفة الأسعار والضريبة فوراً!',
      matchedByKnowledgeBase: true,
    };
  }

  // 2. Auto Bug Report Detection -> triggers Firestore userReports save
  if (isTechnicalBugReport(q)) {
    return {
      text: 'حقك علينا يا فندم! ❤️🛠️ تم تسجيل بلاغك الفني فوراً وإرساله لإدارة وجيه ستور عشان يتحل في أسرع وقت، وشكراً لمساعدتك لينا في تطوير التطبيق. ولو محتاج تطلب حالاً تقدر تضغط على زر الواتساب الأخضر العائم تحت 💬',
      shouldSaveReport: true,
      reportMessage: input,
      matchedByKnowledgeBase: true,
    };
  }

  // 3. Check exact deleted model match early so we never claim an out-of-stock model is available
  const exactDeleted = deletedProductsHistory.find((p) => {
    const pNorm = normalizeArabicText(p.name);
    return pNorm.length >= 4 && normInput.includes(pNorm);
  });
  if (exactDeleted) {
    const alt = products.filter((p) => p.brand === exactDeleted.brand).slice(0, 2);
    return {
      text: `للأسف موديل **${exactDeleted.name}** خلصان حالياً ومش متوفر في المخزون دلوقتي 😔🙏.${
        alt.length > 0
          ? `\nبس تقدر تشوف البدائل المتاحة من نفس الفئة:\n\n${alt.map(formatProductBrief).join('\n\n')}`
          : ''
      }`,
      suggestedProducts: alt,
      matchedByKnowledgeBase: true,
    };
  }

  // 4. Product-specific Tax & Customs Queries (reads live Firestore product fields!)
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
        suggestedProducts: matched.slice(0, 2),
        matchedByKnowledgeBase: true,
      };
    }
  }

  // 5. Live Store Address & Working Hours (always synced with live StoreSettings!)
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
    };
  }

  if (q.includes('بتفتحوا') || q.includes('بتقفلوا') || q.includes('مواعيد') || q.includes('فاتحين')) {
    return {
      text: `مواعيد عمل الفرع يومياً من الساعة **${settings.openingHour}** حتى **${settings.closingHour}** 🕒💛 (ويوم الجمعة بعد الصلاة مباشرة).\nوالتطبيق شغال معاك 24 ساعة تقدر تطلب منه في أي وقت!`,
      matchedByKnowledgeBase: true,
    };
  }

  // 6. High-confidence match from the 1,300+ Cloud-Synced Q&A Knowledge Base
  const kbMatches = findBestKnowledgeMatches(input, kb);
  if (kbMatches.length > 0 && kbMatches[0].score >= 420) {
    const best = kbMatches[0].item;
    const relatedProducts =
      best.category === 'models' || best.category === 'recommendations'
        ? findMatchingProducts(input, products).slice(0, 2)
        : undefined;
    return {
      text: hydrateKnowledgeAnswer(best.answer, settings),
      suggestedProducts: relatedProducts?.length ? relatedProducts : undefined,
      matchedByKnowledgeBase: true,
      matchedQuestionId: best.id,
    };
  }

  // 7. Budget-based recommendations ("معايا X جنيه" or "تحت X") using LIVE products
  const budgetMatch = input.match(/(\d{4,6})/);
  if (
    budgetMatch &&
    (q.includes('معايا') ||
      q.includes('حدود') ||
      q.includes('تحت') ||
      q.includes('ميزاني') ||
      q.includes('أجيب') ||
      q.includes('اجيب'))
  ) {
    const budget = Number(budgetMatch[1]);
    const nearBudget = products
      .filter(
        (p) =>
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
      };
    }
  }

  // 8. Check direct product match in live stock (unless user asked a comparison/vs/feature KB question with strong KB match)
  const isComparisonOrSpecificQuestion =
    kbMatches.length > 0 &&
    kbMatches[0].score >= 220 &&
    (q.includes('فرق') || q.includes('مقارن') || q.includes('احسن') || q.includes('أحسن') || q.includes('ولا'));

  if (!isComparisonOrSpecificQuestion) {
    const exactProducts = findMatchingProducts(input, products);
    if (exactProducts.length > 0) {
      return {
        text: `اتفضل تفاصيل وأسعار البحث من مخزون وجيه ستور الحي 📱✨:\n\n${exactProducts.map(formatProductBrief).join('\n\n')}\n\nتحب أضيفلك جهاز منهم للسلة ولا نقارنه بموديل تاني؟`,
        suggestedProducts: exactProducts,
        matchedByKnowledgeBase: true,
      };
    }
  }

  // 9. Broad match across the full 1,300+ Cloud-Synced Q&A Knowledge Base
  if (kbMatches.length > 0 && kbMatches[0].score >= 135) {
    const best = kbMatches[0].item;
    const relatedProducts =
      best.category === 'models' || best.category === 'recommendations'
        ? findMatchingProducts(`${input} ${best.question}`, products).slice(0, 2)
        : undefined;
    return {
      text: hydrateKnowledgeAnswer(best.answer, settings),
      suggestedProducts: relatedProducts?.length ? relatedProducts : undefined,
      matchedByKnowledgeBase: true,
      matchedQuestionId: best.id,
    };
  }

  // 10. Fuzzy deleted product fallback
  const deletedMatches = findMatchingProducts(input, deletedProductsHistory);
  if (deletedMatches.length > 0) {
    const alt = products.filter((p) => p.brand === deletedMatches[0].brand).slice(0, 2);
    return {
      text: `للأسف موديل **${deletedMatches[0].name}** خلصان حالياً ومش متوفر في المخزون دلوقتي 😔🙏.${
        alt.length > 0
          ? `\nبس تقدر تشوف البدائل المتاحة من نفس الفئة:\n\n${alt.map(formatProductBrief).join('\n\n')}`
          : ''
      }`,
      suggestedProducts: alt,
      matchedByKnowledgeBase: true,
    };
  }

  // 11. Use-case & brand fallbacks
  if (q.includes('ببجي') || q.includes('العاب') || q.includes('ألعاب') || q.includes('جيمنج')) {
    const gaming = products
      .filter((p) => /120|144|elite|gen 3|8200|8300|9300|9400|gt/i.test(`${p.specs} ${p.name}`))
      .slice(0, 4);
    if (gaming.length > 0) {
      return {
        text: `للألعاب وببجي بدون تقطيع وشاشات 120Hz/144Hz، دول أقوى الترشيحات المتاحة حالياً 🎮🔥:\n\n${gaming.map(formatProductBrief).join('\n\n')}`,
        suggestedProducts: gaming,
        matchedByKnowledgeBase: true,
      };
    }
  }

  if (q.includes('كسر زيرو') || q.includes('مستعمل')) {
    const used = products.filter((p) => p.category === 'used' || p.condition === 'kasr-zero' || p.condition === 'used');
    if (used.length > 0) {
      return {
        text: `دي الأجهزة **المستعملة وكسر الزيرو المضمونة** المتاحة حالياً بضمان وفاتورة وجيه ستور ✨🔋:\n\n${used.map(formatProductBrief).join('\n\n')}`,
        suggestedProducts: used,
        matchedByKnowledgeBase: true,
      };
    }
  }

  const brandMap: Array<{ keys: string[]; brand: Product['brand']; label: string }> = [
    { keys: ['سامسونج', 'samsung'], brand: 'Samsung', label: 'سامسونج' },
    { keys: ['ايفون', 'آيفون', 'ابل', 'أبل', 'iphone', 'apple'], brand: 'Apple', label: 'أبل آيفون' },
    { keys: ['شاومي', 'شاومى', 'ريدمي', 'بوكو', 'xiaomi', 'redmi', 'poco'], brand: 'Xiaomi', label: 'شاومي وريدمي وبوكو' },
    { keys: ['اوبو', 'أوبو', 'oppo'], brand: 'OPPO', label: 'أوبو' },
    { keys: ['فيفو', 'vivo'], brand: 'Vivo', label: 'فيفو' },
    { keys: ['انفينيكس', 'إنفينيكس', 'infinix'], brand: 'Infinix', label: 'إنفينيكس' },
    { keys: ['صيانة', 'شاشة', 'باغة', 'سوفت', 'بطارية'], brand: 'Maintenance', label: 'الصيانة المعتمدة' },
    { keys: ['اكسسوار', 'إكسسوار', 'شاحن', 'سماعة', 'جراب', 'باور'], brand: 'Accessories', label: 'الإكسسوارات الأصلية' },
  ];

  for (const b of brandMap) {
    if (b.keys.some((k) => q.includes(k))) {
      const brandItems = products.filter((p) => p.brand === b.brand).slice(0, 4);
      if (brandItems.length > 0) {
        return {
          text: `أيوة طبعاً متوفر عندنا تشكيلة **${b.label}** بأسعار السوق الحقيقية حالياً 💛📱:\n\n${brandItems.map(formatProductBrief).join('\n\n')}`,
          suggestedProducts: brandItems,
          matchedByKnowledgeBase: true,
        };
      }
    }
  }

  // 12. Emotional tone fallback (understands mood/reconciliation/distress/joy even in unseen wording)
  const emotionReply = detectCustomerEmotion(input);
  if (emotionReply) {
    return {
      text: emotionReply,
      matchedByKnowledgeBase: true,
    };
  }

  // Fallback: let server Gemini ("جيفي") answer with live store context + top KB grounding + emotion
  return {
    text: '',
    matchedByKnowledgeBase: false,
  };
}

const NUMBER_BADGES = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣'];

export function processCustomerMessage(
  rawInput: string,
  context: {
    products: Product[];
    deletedProductsHistory: Product[];
    settings: StoreSettings;
    knowledgeBase?: AiKnowledgeItem[];
  }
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
  const reportMessages: string[] = [];

  for (const part of parts) {
    const res = processSingleQuestion(part, {
      ...context,
      knowledgeBase: kb,
    });

    if (res.shouldSaveReport) {
      shouldSaveReport = true;
      if (res.reportMessage) reportMessages.push(res.reportMessage);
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

  const combinedSuggested = Array.from(suggestedMap.values()).slice(0, 4);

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
      suggestedProducts: combinedSuggested.length ? combinedSuggested : undefined,
      matchedByKnowledgeBase: true,
    };
  }

  // Hybrid case: some questions answered locally, some need Gemini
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
    suggestedProducts: combinedSuggested.length ? combinedSuggested : undefined,
    matchedByKnowledgeBase: false,
  };
}

import type { Product } from '../types/store';
import { formatEGP } from './storeLogic';
import { resolvePhoneEntities } from './phoneIntelligence';

export type DiscoveryDomain =
  | 'work'
  | 'gaming'
  | 'programming'
  | 'editing'
  | 'study'
  | 'maintenance'
  | 'accessories';

export const MAIN_DISCOVERY_OPTIONS: string[] = [
  '💼 للشغل والبيزنس',
  '🎮 للألعاب وببجي',
  '💻 للبرمجة والتقنية',
  '🎬 للمونتاج والتصوير',
  '📚 للدراسة والاستخدام اليومي',
  '🛠️ صيانة وسوفت وير',
  '🎧 إكسسوارات أصلية',
];

export const DOMAIN_BUDGET_OPTIONS: Record<DiscoveryDomain, string[]> = {
  work: [
    '💰 تحت 15,000 ج.م للشغل',
    '💰 ميزانية 15,000 – 30,000 ج.م للشغل',
    '💎 فلاجشيب فوق 30,000 ج.م للشغل',
    '✨ كسر زيرو للشغل بسعر لقطة',
  ],
  gaming: [
    '💰 تحت 15,000 ج.م للألعاب',
    '💰 ميزانية 15,000 – 30,000 ج.م للألعاب',
    '💎 فلاجشيب فوق 30,000 ج.م للألعاب',
    '✨ كسر زيرو للألعاب بسعر لقطة',
  ],
  programming: [
    '💰 تحت 15,000 ج.م للبرمجة',
    '💰 ميزانية 15,000 – 30,000 ج.م للبرمجة',
    '💎 فلاجشيب فوق 30,000 ج.م للبرمجة',
    '✨ كسر زيرو للبرمجة بسعر لقطة',
  ],
  editing: [
    '💰 تحت 15,000 ج.م للمونتاج',
    '💰 ميزانية 15,000 – 30,000 ج.م للمونتاج',
    '💎 فلاجشيب فوق 30,000 ج.م للمونتاج',
    '✨ كسر زيرو للمونتاج بسعر لقطة',
  ],
  study: [
    '💰 تحت 15,000 ج.م للدراسة',
    '💰 ميزانية 15,000 – 30,000 ج.م للدراسة',
    '💎 فلاجشيب فوق 30,000 ج.م للدراسة',
    '✨ كسر زيرو للدراسة بسعر لقطة',
  ],
  maintenance: [
    '📱 تغيير باغة بالليزر بدون مسح بيانات',
    '🖥️ تغيير شاشة أصلية بالضمان',
    '🔋 تغيير بطارية أصلية',
    '💻 سوفت وير وفك شبكة',
  ],
  accessories: [
    '⚡ شاحن أصلي (Apple / Samsung)',
    '🔋 باور بانك Anker أصلي',
    '🎧 سماعة وعزل ضوضاء',
    '🛡️ جرابات وإسكرينات حماية',
  ],
};

function normDiscovery(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/منتاج/g, 'مونتاج')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectDomainFromText(rawText: string): DiscoveryDomain | null {
  const n = normDiscovery(rawText);
  if (!n) return null;

  // Never hijack Egyptian mood/banter/FAQ teasing questions like "انت زعلان فشغلك ده" or "انت عامل ايه"
  if (/(?:زعلان|متضايقش|ما تزعلش|ماتزعلش|اسم امك|امك اسمها|بتاخد ايه|فاضي ولا مشغول)/i.test(n)) {
    return null;
  }

  if (/(?:^|\s)(?:للمونتاج|مونتاج|بالمونتاج|تصوير|كاميرا|صناعه محتوي|ريلز|تيك توك|فيديو|editing|camera|content)(?:\s|$)/i.test(n)) {
    return 'editing';
  }
  if (/(?:^|\s)(?:للبرمجه|برمجه|البرمجه|مبرمج|كود|تطبيقات|بايثون|فلاتر|ترمينال|programming|coding|dev)(?:\s|$)/i.test(n)) {
    return 'programming';
  }
  if (/(?:^|\s)(?:للالعاب|للعب|اللعب|ببجي|جيمنج|جيمر|فريم|كول اوف ديوتي|gaming|pubg|games)(?:\s|$)/i.test(n)) {
    return 'gaming';
  }
  if (/(?:^|\s)(?:للشغل|الشغل|شغل|العمل|بيزنس|مكتب|تجاره|محاسبه|اكسيل|اجتماعات|work|business)(?:\s|$)/i.test(n)) {
    return 'work';
  }
  if (/(?:^|\s)(?:للدراسه|الدراسه|دراسه|مذاكره|للمذاكره|جامعه|كليه|طالب|طلاب|مدارس|study|student)(?:\s|$)/i.test(n)) {
    return 'study';
  }
  if (/(?:^|\s)(?:صيانه|للصيانه|سوفت وير|باغه|مكسور|تغيير شاشه|تغيير بطاريه|تصليح|فك شبكه|maintenance|repair)(?:\s|$)/i.test(n)) {
    return 'maintenance';
  }
  if (/(?:^|\s)(?:اكسسوار|اكسسوارات|شاحن|باور بانك|سماعه|جراب|اسكرين|accessories|charger)(?:\s|$)/i.test(n)) {
    return 'accessories';
  }
  return null;
}

export interface NeedsDiscoveryResult {
  matched: boolean;
  stage: 'ask_domain' | 'ask_detail_and_budget' | 'recommend';
  domain?: DiscoveryDomain;
  reply: string;
  interactiveOptions?: string[];
  suggestedProducts?: Product[];
  suppressStoreProducts: boolean;
}

function parseBudgetHint(norm: string): {
  min: number;
  max: number;
  label: string;
  preferUsed: boolean;
} | null {
  const preferUsed = /(?:كسر زيرو|مستعمل|لقطه)/i.test(norm);

  if (preferUsed && !/\d{4,6}/.test(norm)) {
    return { min: 4000, max: 65000, label: 'كسر زيرو بسعر لقطة', preferUsed: true };
  }
  if (/تحت\s*15/.test(norm) || /اقل من\s*15/.test(norm)) {
    return { min: 1000, max: 15500, label: 'تحت 15,000 ج.م', preferUsed };
  }
  if (/15[,\s]*000.*30[,\s]*000|15.*30\s*الف|متوسطه/.test(norm)) {
    return { min: 14500, max: 31500, label: '15,000 – 30,000 ج.م', preferUsed };
  }
  if (/فوق\s*30|فلاجشيب|مفتوحه/.test(norm)) {
    return { min: 29500, max: 250000, label: 'فوق 30,000 ج.م (فئة عليا)', preferUsed };
  }

  // Handle "20 الف" or "25000"
  const alfMatch = norm.match(/\b(\d{1,3})\s*(?:الف|k)\b/i);
  if (alfMatch) {
    const val = Number(alfMatch[1]) * 1000;
    return {
      min: Math.max(1000, Math.round(val * 0.6)),
      max: Math.round(val * 1.2),
      label: `في حدود ${formatEGP(val, 'ar')}`,
      preferUsed,
    };
  }
  const numMatch = norm.replace(/,/g, '').match(/\b(\d{4,6})\b/);
  if (numMatch) {
    const val = Number(numMatch[1]);
    return {
      min: Math.max(1000, Math.round(val * 0.6)),
      max: Math.round(val * 1.2),
      label: `في حدود ${formatEGP(val, 'ar')}`,
      preferUsed,
    };
  }
  return null;
}

function scoreProductForDomain(
  product: Product,
  domain: DiscoveryDomain,
  budget?: { min: number; max: number; preferUsed: boolean } | null
): number {
  const hay = `${product.name} ${product.nameEn || ''} ${product.brand} ${product.specs} ${product.category}`.toLowerCase();
  let score = 0;

  if (domain === 'maintenance') {
    return product.condition === 'service' ? 50 : -100;
  }
  if (domain === 'accessories') {
    return product.condition === 'accessory' ? 50 : -100;
  }

  // Phone domains exclude standalone repairs & accessories
  if (product.condition === 'service' || product.condition === 'accessory') {
    return -100;
  }

  if (budget) {
    if (product.price >= budget.min && product.price <= budget.max) {
      score += 40;
    } else if (product.price <= budget.max * 1.1) {
      score += 15;
    } else {
      score -= 35;
    }
    if (budget.preferUsed) {
      if (product.condition === 'kasr-zero' || product.condition === 'used' || product.category === 'used') {
        score += 35;
      } else {
        score -= 10;
      }
    }
  }

  if (domain === 'gaming') {
    if (/120hz|144hz|snapdragon 8|elite|dimensity 83|84|93|94|gt|poco|gaming|a18|a19/i.test(hay)) score += 25;
  } else if (domain === 'editing') {
    if (/iphone|ultra|pro max|pro|zeiss|ois|200mp|50mp|4k|leica|camera/i.test(hay)) score += 25;
  } else if (domain === 'programming') {
    if (/12gb|16gb|256gb|512gb|1tb|ultra|snapdragon|dex|a18|a19|pixel|samsung/i.test(hay)) score += 25;
  } else if (domain === 'work') {
    if (/5000|5500|6000|256|512|ultra|a56|reno|honor|iphone/i.test(hay)) score += 22;
  } else if (domain === 'study') {
    if (/5000|256|128|amoled|note|a36|a56|redmi|honor/i.test(hay)) score += 22;
  }

  if (!product.hasTax) score += 4;
  return score;
}

function formatRecBrief(p: Product): string {
  const tax = p.hasTax
    ? ` · ضريبة: ${p.taxAmount || 'محددة'}`
    : ' · خالص الضريبة ✅';
  return `• **${p.name}** — ${p.pricePrefix ? p.pricePrefix + ' ' : ''}${formatEGP(p.price, 'ar')}\n  ${p.specs}${tax}`;
}

export function detectNeedsDiscoveryPrompt(
  rawQuery: string,
  products: Product[] = []
): NeedsDiscoveryResult | null {
  const trimmed = String(rawQuery || '').trim();
  if (!trimmed) return null;

  const norm = normDiscovery(trimmed);
  const words = norm.split(' ').filter(Boolean);

  // Skip when a concrete phone model or release-date question is present
  if (resolvePhoneEntities(trimmed).length > 0) {
    return null;
  }
  if (/هينزل امتي|تاريخ نزول|تحديث|one ui|hyperos|coloros|ios\s*\d|android\s*\d/i.test(norm)) {
    return null;
  }

  const domain = detectDomainFromText(norm);
  const budget = parseBudgetHint(norm);
  const inStock = products.filter((p) => p.inStock !== false);

  // 1. Sub-chip / detailed maintenance service match
  if (domain === 'maintenance' && /(?:باغه|ليزر|شاشه اصل|بطاريه اصل|سوفت وير|فك شبكه)/i.test(norm)) {
    const services = inStock.filter((p) => p.condition === 'service');
    const keywordMatch = services.filter((s) => {
      const sh = normDiscovery(`${s.name} ${s.specs}`);
      if (norm.includes('باغه')) return sh.includes('باغه') || sh.includes('ليزر');
      if (norm.includes('شاشه')) return sh.includes('شاشه');
      if (norm.includes('بطاريه')) return sh.includes('بطاريه');
      if (norm.includes('سوفت') || norm.includes('شبكه')) return sh.includes('سوفت') || sh.includes('شبكه');
      return true;
    });
    const picks = (keywordMatch.length > 0 ? keywordMatch : services).slice(0, 4);
    if (picks.length > 0) {
      return {
        matched: true,
        stage: 'recommend',
        domain: 'maintenance',
        reply:
          `عشان نخدمك بأعلى دقة في قسم الصيانة بوجيه ستور 🛠️✨ دي تفاصيل الخدمة المتاحة حالياً:\n\n` +
          `${picks.map(formatRecBrief).join('\n\n')}\n\n` +
          `قولي نوع موبايلك بالظبط أو احجز صيانة وهأكدلك السعر والوقت فوراً!`,
        suggestedProducts: picks,
        interactiveOptions: ['📍 عنوان الفرع ومواعيد الصيانة', '📱 مقارنة باقة الحماية والضمان'],
        suppressStoreProducts: false,
      };
    }
  }

  // 2. Sub-chip / detailed accessory match
  if (domain === 'accessories' && /(?:شاحن|باور بانك|anker|سماعه|عزل|جراب|اسكرين)/i.test(norm)) {
    const accs = inStock.filter((p) => p.condition === 'accessory');
    const keywordMatch = accs.filter((a) => {
      const ah = normDiscovery(`${a.name} ${a.specs}`);
      if (norm.includes('شاحن')) return ah.includes('شاحن') || ah.includes('وات') || ah.includes('20w') || ah.includes('45w');
      if (norm.includes('باور') || norm.includes('anker')) return ah.includes('باور') || ah.includes('anker');
      if (norm.includes('سماعه')) return ah.includes('سماعه') || ah.includes('buds') || ah.includes('airpods');
      if (norm.includes('جراب') || norm.includes('اسكرين')) return ah.includes('جراب') || ah.includes('حمايه') || ah.includes('اسكرين');
      return true;
    });
    const picks = (keywordMatch.length > 0 ? keywordMatch : accs).slice(0, 4);
    if (picks.length > 0) {
      return {
        matched: true,
        stage: 'recommend',
        domain: 'accessories',
        reply:
          `اختيار ممتاز 🎧⚡ دي أنسب الإكسسوارات الأصلية المضمونة حالياً في وجيه ستور:\n\n` +
          `${picks.map(formatRecBrief).join('\n\n')}\n\n` +
          `لو حابب تقولي نوع موبايلك أتأكدلك من التوافق الكامل وأضيفهولك للسلة!`,
        suggestedProducts: picks,
        interactiveOptions: DOMAIN_BUDGET_OPTIONS.accessories,
        suppressStoreProducts: false,
      };
    }
  }

  // 3. Domain + Budget combined (e.g., "للبرمجة في حدود 15000-30000" or clicking budget chip)
  if (domain && budget && inStock.length > 0) {
    const ranked = inStock
      .map((p) => ({ p, score: scoreProductForDomain(p, domain, budget) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 4)
      .map((x) => x.p);

    const fallbackPhones =
      ranked.length > 0
        ? ranked
        : inStock
            .filter((p) => p.condition !== 'service' && p.condition !== 'accessory')
            .sort((a, b) => Math.abs(a.price - (budget.min + budget.max) / 2) - Math.abs(b.price - (budget.min + budget.max) / 2))
            .slice(0, 4);

    const domainTitleMap: Record<DiscoveryDomain, string> = {
      work: 'الشغل والبيزنس 💼',
      gaming: 'الألعاب وببجي 🎮',
      programming: 'البرمجة والتقنية 💻',
      editing: 'المونتاج والتصوير 🎬',
      study: 'الدراسة والاستخدام اليومي 📚',
      maintenance: 'الصيانة والسوفت وير 🛠️',
      accessories: 'الإكسسوارات الأصلية 🎧',
    };

    if (fallbackPhones.length > 0) {
      return {
        matched: true,
        stage: 'recommend',
        domain,
        reply:
          `ممتاز جداً! لـ **${domainTitleMap[domain]}** (${budget.label}) دي أفضل الترشيحات المتاحة حالياً في وجيه ستور 🔥📱:\n\n` +
          `${fallbackPhones.map(formatRecBrief).join('\n\n')}\n\n` +
          `تحب أقارنلك بين اتنين منهم، ولا تحب نوسع الميزانية أو نشوف كسر زيرو؟`,
        suggestedProducts: fallbackPhones,
        interactiveOptions: DOMAIN_BUDGET_OPTIONS[domain],
        suppressStoreProducts: false,
      };
    }
  }

  // 4. Domain selected cleanly WITHOUT budget/detail -> inquire more specifically & show tailored chips!
  if (domain && !budget && words.length <= 12) {
    const domainPrompts: Record<DiscoveryDomain, string> = {
      work:
        'ممتاز يا فندم! للشغل والبيزنس بنركز على البطارية الكبيرة، ثبات الشبكة، الرامات العالية، والشاشة المريحة 💼📱.\n\n' +
        'بس عشان أرشحلك الصح من غير ما تتعب: تحب ترشيح **شغل عام وإدارة عملاء** ولا **توصيل شاشة DeX وأوفيس**؟ وميزانيتك تقريباً في حدود كام؟ 👇',
      gaming:
        'أهلاً بالجيمر! 🎮🔥 عشان أجيبلك أعلى فريمات (90/120fps) بدون سخونية ولاج، قولي:\n' +
        '• بتلعب ألعاب إيه بالظبط (ببجي · كول أوف ديوتي · FIFA · Genshin)؟\n' +
        '• وميزانيتك تقريباً كام أو حابب جديد ولا كسر زيرو؟ اختر من الاختيارات أو اكتبلي 👇',
      programming:
        'عاش جداً مجال البرمجة والتقنية! 💻🚀 سواء بتتعلم Python / Web / Flutter أو بتختبر تطبيقات وربط الشاشة الخارجية، اختياراتنا بتركز على رامات 12GB+ ومعالج سريع وشاشة واضحة للكود.\n\n' +
        'قولي بتفضل تستفسر عن **خطة تعلم وتطبيق على الموبايل** ولا **اختيار موبايل ينفع للبرمجة والاختبار** وفي ميزانية كام؟ 👇',
      editing:
        'المونتاج وصناعة المحتوى محتاجين كاميرا تثبيت OIS، ألوان دقيقة، وسرعة ريندر عالية على CapCut وLightroom 🎬📸!\n\n' +
        'عرفني بتصور **ريلز وتيك توك ومنتجات** ولا **مناسبات وتصوير ليلي**؟ وميزانيتك في حدود كام؟ 👇',
      study:
        'بالتوفيق في دراستك يا بطل! 📚🎓 عشان أختارلك موبايل يعيش معاك طول سنين الدراسة وما يهنجش في الملازم والمحاضرات:\n' +
        '• تهمك الشاشة الكبيرة والقلم (زي فئة Ultra) ولا جهاز خفيف واقتصادي؟\n' +
        '• وميزانيتك في حدود كام؟ 👇',
      maintenance:
        'قسم الصيانة في وجيه ستور مجهز بأحدث أجهزة الليزر والفحص والحفاظ على بياناتك 100% 🛠️🛡️.\n\n' +
        'ممكن تقولي **نوع موبايلك إيه** والمشكلة بالظبط، أو اختار الخدمة اللي محتاجها من الاختيارات دي 👇:',
      accessories:
        'قسم الإكسسوارات الأصلية في وجيه ستور كله بضمان استبدال وحماية كاملة لبطارية موبايلك 🎧⚡.\n\n' +
        'قولي نوع موبايلك إيه ومحتاج أي فئة من الإكسسوارات دي بالظبط 👇:',
    };

    return {
      matched: true,
      stage: 'ask_detail_and_budget',
      domain,
      reply: domainPrompts[domain],
      interactiveOptions: DOMAIN_BUDGET_OPTIONS[domain],
      suppressStoreProducts: true,
    };
  }

  // 5. Broad/vague opening request ("عايز موبايل", "عايز أشتري موبايل ومحتار", "عندكم خدمات إيه", "أجيب موبايل إيه")
  const isBroadOpening =
    /^(?:عايز|عاوز|محتاج|ابعتلي|قولي|اديني|ممكن)?\s*(?:اشتري|اجيب)?\s*(?:موبايل|تليفون|تلفون|جهاز|فون|حاجه|حاجة|مساعده|استشاره|خدمات|ترشيح|نصيحه)\s*(?:ومحتار|محتار|كويس|حلو|جديد|مستعمل|كسر زيرو|ممتاز|عندكم|ايه)?$/i.test(
      norm
    ) ||
    /^(?:اجيب موبايل ايه|تنصحني بايه|ترشحلي ايه|عايز موبايل كويس|موبايل حلو|افضل موبايل|احسن موبايل|عندكم خدمات ايه|بتقدموا ايه|ممكن تساعدني اختار|محتار اجيب ايه|محتار اشتري موبايل ايه|عايز اشتري موبايل|عايز اشتري موبايل ومحتار|محتاج اشتري موبايل|what phone should i buy|help me choose|need a phone)$/i.test(
      norm
    );

  if (isBroadOpening) {
    return {
      matched: true,
      stage: 'ask_domain',
      reply:
        'أهلاً بيك يا غالي في وجيه ستور! 🌟💛 عشان ما أضيعش وقتك وأجيبلك أنسب اختيار بالمقاس، قولي **أنت عايزه لإيه بالظبط وميزانيتك تقريباً كام؟**\n\n' +
        'اختر من الخدمات والاحتياجات دي أو اكتبلي تفاصيل أكتر 👇:',
      interactiveOptions: MAIN_DISCOVERY_OPTIONS,
      suppressStoreProducts: true,
    };
  }

  return null;
}

import type { Product, StoreSettings } from '../types/store';
import { formatEGP } from './storeLogic';

export interface AssistantReply {
  text: string;
  shouldSaveReport?: boolean;
  reportMessage?: string;
  suggestedProducts?: Product[];
  matchedByKnowledgeBase: boolean;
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

export function isAdminSecretRequest(query: string): boolean {
  const q = query.toLowerCase().trim();
  return ADMIN_SECRET_KEYWORDS.some((kw) => q.includes(kw));
}

export function isTechnicalBugReport(query: string): boolean {
  const q = query.toLowerCase().trim();
  return BUG_REPORT_PATTERNS.some((p) => q.includes(p));
}

function normalizeModelText(text: string): string {
  return text
    .toLowerCase()
    .replace(/آيفون|ايفون/g, 'iphone')
    .replace(/سامسونج/g, 'samsung')
    .replace(/شاومي|شاومى/g, 'xiaomi')
    .replace(/ريدمي/g, 'redmi')
    .replace(/بوكو/g, 'poco')
    .replace(/أوبو|اوبو/g, 'oppo')
    .replace(/فيفو/g, 'vivo')
    .replace(/إنفينيكس|انفينيكس|انفنكس/g, 'infinix')
    .replace(/الترا|ألترا/g, 'ultra')
    .replace(/برو ماكس/g, 'pro max')
    .replace(/برو/g, 'pro')
    .replace(/بلس|\+/g, 'plus')
    .replace(/كسر زيرو/g, 'كسر زيرو')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findMatchingProducts(query: string, products: Product[]): Product[] {
  const normQuery = normalizeModelText(query);
  const stopWords = new Set([
    'بكام',
    'سعر',
    'مواصفات',
    'عندكم',
    'عليه',
    'ضريبة',
    'الضريبة',
    'كام',
    'في',
    'من',
    'عايز',
    'اشتري',
    'أشتري',
    'موبايل',
    'تليفون',
    'جهاز',
    'هل',
    'ده',
    'دا',
    'بتتدفع',
    'شهور',
    'شهر',
    'على',
    'لو',
    'ايه',
    'إيه',
  ]);

  const tokens = normQuery
    .split(/[\s؟?!.,،]+/)
    .filter((t) => t.length >= 2 && !stopWords.has(t));

  if (tokens.length === 0) return [];

  const scored = products
    .map((p) => {
      const target = normalizeModelText(`${p.name} ${p.brand} ${p.specs}`);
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
  const old = p.originalPrice && p.originalPrice > p.price ? ` (بدلاً من ${formatEGP(p.originalPrice, 'ar')})` : '';
  const tax = p.hasTax ? ` · ضريبة: ${p.taxAmount || 'محددة'} (${p.taxInstallmentMonths || '—'})` : ' · خالص الضريبة ✅';
  const batt = p.batteryHealth ? ` · بطارية ${p.batteryHealth}%` : '';
  return `• **${p.name}** — ${p.pricePrefix ? p.pricePrefix + ' ' : ''}${formatEGP(p.price, 'ar')}${old}\n  ${p.specs}${batt}${tax}`;
}

export function processCustomerMessage(
  rawInput: string,
  context: {
    products: Product[];
    deletedProductsHistory: Product[];
    settings: StoreSettings;
  }
): AssistantReply {
  const input = rawInput.trim();
  const q = input.toLowerCase();
  const { products, deletedProductsHistory, settings } = context;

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

  // 3. Tax & Customs Queries (Part 8 + Part 9)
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

    if (q.includes('نسبة') || q.includes('كام تقريبا') || q.includes('كام في المية')) {
      return {
        text: 'الهواتف الواردة من الخارج بتخضع لرسوم قد تصل في مجموعها إلى حوالي **38.5%** وفق المنظومة المعلنة (شاملة الجمارك 10%، القيمة المضافة 14%، تنمية الموارد 5%، الاتصالات 5%، والأرباح التجارية 1% على القيمة المرجعية المقدرة للجهاز) 📊💰. قولي اسم الموديل اللي بتسأل عليه وأفحصلك موقفه الضريبي في تطبيقنا فوراً!',
        matchedByKnowledgeBase: true,
      };
    }
    if (q.includes('مهلة') || q.includes('كام يوم') || q.includes('مادفعتش') || q.includes('وقفت')) {
      return {
        text: 'المهلة المعلنة لسداد ضريبة الهواتف الواردة من الخارج تصل إلى **120 يوماً** من تاريخ أول تفعيل داخل مصر (وللسائحين 90 يوماً) ⏱️📱. وبعد انتهاء المهلة بدون سداد، بيتوقف الهاتف عن العمل على شبكات المحمول المصرية ويفضل شغال واي فاي فقط لحد السداد على منظومة "تليفوني".',
        matchedByKnowledgeBase: true,
      };
    }
    if (q.includes('مصنع') || q.includes('محلي') || q.includes('صنع في مصر')) {
      return {
        text: 'الهواتف المصنعة محلياً في مصر (زي Samsung A16 وRedmi 14C وOPPO A58/A38) لا تُفرض عليها الرسوم الجمركية المقررة على الأجهزة المستوردة من الخارج 🇪🇬📱✅.',
        matchedByKnowledgeBase: true,
      };
    }
    if (q.includes('تابلت') || q.includes('آيباد') || q.includes('ايباد') || q.includes('ساع')) {
      return {
        text: 'لأ يا فندم، منظومة تسجيل وضريبة الهواتف المحمولة بتخص الهواتف المحمولة فقط ومش بتشمل التابلت ولا الساعات الذكية ولا أجهزة الإنترنت المحمولة ⌚📲.',
        matchedByKnowledgeBase: true,
      };
    }
    if (q.includes('اعرف') || q.includes('اتحقق') || q.includes('استعلم')) {
      return {
        text: 'تقدر تعرف رقم IMEI بالطلب **#06#*** أو من الإعدادات أو الكرتونة (ولو بشريحتين بيكون ليه رقما IMEI) وتستعلم عنه في تطبيق/موقع "تليفوني" 🔍📱. وكمان قولي اسم أي موبايل هنا وأنا أقولك موقفه الضريبي المسجل عندنا فوراً!',
        matchedByKnowledgeBase: true,
      };
    }
    if (q.includes('مسافر') || q.includes('جاي من بره') || q.includes('إعفاء') || q.includes('اعفاء')) {
      return {
        text: 'الإعفاء الاستثنائي للهاتف الشخصي القادم مع المسافر اتوقف من يناير 2026، فالأجهزة الواردة من الخارج بتخضع للرسوم المقررة حسب منظومة "تليفوني" ✈️📱. لكن في وجيه ستور بنوضحلك حالة كل جهاز بكل صراحة في البطاقة بتاعته.',
        matchedByKnowledgeBase: true,
      };
    }
    return {
      text: 'أيوة يا فندم، ضريبة تسجيل الهواتف المستوردة من الخارج سارية في مصر (حوالي 38.5% على القيمة المرجعية بمهلة 120 يوم على منظومة "تليفوني") 📱⚖️.\nأما الأجهزة المصنعة محلياً أو الخالصة رسمياً في وجيه ستور فمكتوب عليها في التطبيق حالتها بالتفصيل.\nقولي اسم الموبايل اللي في بالك وأفحصلك حالاً إذا كان عليه ضريبة وقيمتها وعدد شهور سدادها! 🔍',
      matchedByKnowledgeBase: true,
    };
  }

  // 4. Location, Address & Working Hours (Live from StoreSettings)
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

  // 5. Greetings & Emotional / Gift Questions (1-30)
  if (/^(مرحبا|مرحباً|اهلا|أهلا|أهلاً|السلام عليكم|صباح الخير|مساء الخير|ازيك|إزيك|عامل ايه|اخبارك|أخبارك)/.test(q)) {
    if (q.includes('السلام عليكم')) {
      return {
        text: 'وعليكم السلام ورحمة الله وبركاته يا فندم! أهلاً بيك في وجيه ستور، نورت المكان بوجودك ❤️✨ أقدر أساعدك إزاي النهاردة؟',
        matchedByKnowledgeBase: true,
      };
    }
    if (q.includes('صباح')) {
      return {
        text: 'صباح الفل والورد والياسمين يا فندم! يومك جميل ومليان رزق إن شاء الله ☀️💛 أقدر أخدمك في إيه النهاردة؟',
        matchedByKnowledgeBase: true,
      };
    }
    if (q.includes('مساء')) {
      return {
        text: 'مساء النور والجمال والسعادة يا فندم! نورت وجيه ستور 🌙💛 تحت أمرك في أي استفسار.',
        matchedByKnowledgeBase: true,
      };
    }
    return {
      text: 'أهلاً بيك يا فندم في وجيه لخدمات المحمول! نورتنا والله ❤️📱 بتدور على موبايل جديد، كسر زيرو مضمون، إكسسوارات أصلية، ولا صيانة؟',
      matchedByKnowledgeBase: true,
    };
  }

  if (q.includes('إنت مين') || q.includes('انت مين') || q.includes('اسمك') || q.includes('عرفني بنفسك')) {
    return {
      text: 'أنا اسمي **"مساعد وجيه الذكي"** من متجر وجيه ستور - وجيه لخدمات المحمول! 🤖💛 مهمتي أساعدك تختار أنسب موبايل أو إكسسوار بأفضل سعر وأوضحلك حالة الضريبة والأقساط كأني واقف معاك في المحل بالظبط 📱',
      matchedByKnowledgeBase: true,
    };
  }

  if (q.includes('هدية') || q.includes('عيد ميلاد') || q.includes('زعلان')) {
    return {
      text: 'أجمل حاجة تفرح بيها نفسك أو حبايبك هي موبايل جديد شيك يفتح النفس ❤️🎁 قولي الميزانية في حدود كام وأهم حاجة (الكاميرا، الشياكة، ولا البطارية) وأنا أرشحلك أنسب أجهزة متوفرة عندنا حالياً!',
      matchedByKnowledgeBase: true,
    };
  }

  if (q.includes('شكرا') || q.includes('شكراً') || q.includes('تسلم') || q.includes('متشكر')) {
    return {
      text: 'العفو يا فندم ده أقل واجب ❤️🙏 في خدمتك في أي وقت بالليل أو بالنهار!',
      matchedByKnowledgeBase: true,
    };
  }

  // 6. Order Status & App Help Questions
  if (q.includes('اتشحن') || q.includes('وصل فين') || q.includes('اخبار طلبي') || q.includes('أخبار طلبي')) {
    return {
      text: 'أول ما الإدارة بتشحن طلبك بيوصلك إشعار فوري هنا في المحادثة ونقطة حمراء على أيقونة الترس فوق 🚚🔴❤️ وتقدر تراجع خانة **"تتبع الطلبات والصيانة"** من الأدوات الذكية برقم تليفونك أو كود التتبع.',
      matchedByKnowledgeBase: true,
    };
  }

  if (q.includes('إزاي أشتري') || q.includes('ازاي اشتري') || q.includes('ازاي اطلب')) {
    return {
      text: 'الطلب سهل جداً في 3 خطوات 🛒📲:\n1. اضغط **"أضف للسلة"** على أي منتج.\n2. افتح سلة المشتريات واضغط **"إتمام الشراء"**.\n3. اكتب اسمك وعنوانك ورقمك وهيتفتحلك واتساب الطلبات برسالة جاهزة تبعتها بضغطة واحدة (بدون تسجيل حساب)!',
      matchedByKnowledgeBase: true,
    };
  }

  if (q.includes('فودافون كاش') || q.includes('انستاباي') || q.includes('إنستاباي') || q.includes('الدفع')) {
    return {
      text: 'متاح الدفع كاش عند الاستلام، أو التحويل اللحظي عبر **فودافون كاش** و**إنستاباي (InstaPay)**، وكمان متاح أنظمة تقسيط مرنة تقدر تحسبها من حاسبة التقسيط جوه صفحة كل موبايل 💵📲💳.',
      matchedByKnowledgeBase: true,
    };
  }

  if (q.includes('شحن') || q.includes('توصيل') || q.includes('محافظات')) {
    return {
      text: 'بنوصل لحد باب البيت في كل محافظات مصر 📦🇪🇬: جوه المحافظة في نفس اليوم أو تاني يوم، وللمحافظات التانية خلال 24 إلى 48 ساعة عمل بتغليف آمن 100% 🚚🛡️.',
      matchedByKnowledgeBase: true,
    };
  }

  if (q.includes('مقارن') || q.includes('قسط') || q.includes('استبدل') || q.includes('بدل')) {
    return {
      text: 'كل الأدوات دي موجودة في خانة **"أدوات وجيه الذكية"** الدائرية ⭕✨: مقارنة هاتفين، حاسبة التقسيط (6 لـ 24 شهر)، استبدل جهازك القديم، مستشار الشراء في 3 خطوات، وفحص الأكواد السرية!',
      matchedByKnowledgeBase: true,
    };
  }

  // 7. Budget-based recommendations ("معايا X جنيه" or "تحت X")
  const budgetMatch = input.match(/(\d{4,6})/);
  if (budgetMatch && (q.includes('معايا') || q.includes('حدود') || q.includes('تحت') || q.includes('ميزاني') || q.includes('أجيب') || q.includes('اجيب'))) {
    const budget = Number(budgetMatch[1]);
    const nearBudget = products
      .filter((p) => p.condition !== 'service' && p.condition !== 'accessory' && p.price <= budget * 1.15 && p.price >= budget * 0.55)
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

  // 8. Use-case recommendations
  if (q.includes('ببجي') || q.includes('العاب') || q.includes('ألعاب') || q.includes('جيمنج')) {
    const gaming = products
      .filter((p) => /120|144|elite|gen 3|8200|8300|9300|9400|gt/i.test(`${p.specs} ${p.name}`))
      .slice(0, 4);
    return {
      text: `للألعاب وببجي بدون تقطيع وشاشات 120Hz/144Hz، دول أقوى الترشيحات المتاحة حالياً 🎮🔥:\n\n${gaming.map(formatProductBrief).join('\n\n')}`,
      suggestedProducts: gaming,
      matchedByKnowledgeBase: true,
    };
  }

  if (q.includes('كسر زيرو') || q.includes('مستعمل') || q.includes('بطارية الايفون') || q.includes('بطارية الآيفون')) {
    const used = products.filter((p) => p.category === 'used' || p.condition === 'kasr-zero' || p.condition === 'used');
    if (used.length > 0) {
      return {
        text: `دي الأجهزة **المستعملة وكسر الزيرو المضمونة** المتاحة حالياً بضمان وفاتورة وجيه ستور ✨🔋:\n\n${used.map(formatProductBrief).join('\n\n')}`,
        suggestedProducts: used,
        matchedByKnowledgeBase: true,
      };
    }
    return {
      text: 'حالياً كل دفعة المستعمل وكسر الزيرو اتباعت ما شاء الله، تقدر تكلمنا على واتساب الاستفسارات وهنبلغك بأقرب جهاز مفحوص يوصلنا 🔄💬.',
      matchedByKnowledgeBase: true,
    };
  }

  if (q.includes('ارخص') || q.includes('أرخص') || q.includes('اقتصادي')) {
    const cheapest = [...products]
      .filter((p) => p.condition === 'new')
      .sort((a, b) => a.price - b.price)
      .slice(0, 3);
    return {
      text: `دي أرخص الهواتف الجديدة الاقتصادية المتوفرة حالياً في وجيه ستور 💰📱:\n\n${cheapest.map(formatProductBrief).join('\n\n')}`,
      suggestedProducts: cheapest,
      matchedByKnowledgeBase: true,
    };
  }

  if (q.includes('اغلى') || q.includes('أغلى') || q.includes('اقوى') || q.includes('أقوى') || q.includes('فلاجشيب')) {
    const top = [...products]
      .filter((p) => p.condition === 'new')
      .sort((a, b) => b.price - a.price)
      .slice(0, 3);
    return {
      text: `دي أقوى أجهزة الفلاجشيب المتاحة حالياً في المتجر 👑🔥:\n\n${top.map(formatProductBrief).join('\n\n')}`,
      suggestedProducts: top,
      matchedByKnowledgeBase: true,
    };
  }

  // 9. Brand-level queries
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

  // Check exact deleted model match first if user named a deleted product specifically
  const normInput = normalizeModelText(input);
  const exactDeleted = deletedProductsHistory.find((p) =>
    normInput.includes(normalizeModelText(p.name))
  );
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

  // Check exact product match in live stock!
  const exactProducts = findMatchingProducts(input, products);
  if (exactProducts.length > 0) {
    return {
      text: `اتفضل تفاصيل وأسعار البحث من مخزون وجيه ستور الحي 📱✨:\n\n${exactProducts.map(formatProductBrief).join('\n\n')}\n\nتحب أضيفلك جهاز منهم للسلة ولا نقارنه بموديل تاني؟`,
      suggestedProducts: exactProducts,
      matchedByKnowledgeBase: true,
    };
  }

  // Check fuzzy deleted product match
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

  // Fallback: let server Gemini answer with live store context if online, or graceful local response
  return {
    text: '',
    matchedByKnowledgeBase: false,
  };
}

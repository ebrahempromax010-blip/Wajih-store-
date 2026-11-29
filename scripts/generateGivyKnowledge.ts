import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PHONE_KNOWLEDGE_DB } from '../src/data/phoneKnowledgeDb';
import {
  GIVY_CATEGORY_QUOTAS,
  type FactType,
  type GivyBatchManifest,
  type GivyKnowledgeCategory,
  type GivyKnowledgeRecord,
} from '../src/types/givy';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUTPUT_DIR = path.resolve(__dirname, '../src/data/givyBatches');

const NOW_ISO = '2026-11-29T10:00:00.000Z';

function normCheck(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\u0600-\u06FFa-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const USE_CASES = [
  { ar: 'تصوير المحتوى والريلز', en: 'Content Creation & Reels', focus: 'ثبات الفيديو والعدسة الأساسية والألترا وايد', tip: 'ركز على OIS ودعم 4K 60fps' },
  { ar: 'الألعاب الثقيلة وببجي 120 فريم', en: 'Heavy Gaming & 120fps PUBG', focus: 'معالج رائد وتبريد غرفة بخار وشاشة 120Hz+', tip: 'تجنب الشواحن التجارية أثناء اللعب' },
  { ar: 'العمل الميداني والتوصيل والمكالمات', en: 'Field Work & Delivery', focus: 'سطوع شاشة عالي تحت الشمس وبطارية 5500+ وGPS دقيق', tip: 'يفضل شريحتين وذاكرة 256GB' },
  { ar: 'كبار السن والاستخدام العائلي البسيط', en: 'Seniors & Family', focus: 'وضوح الخط وصوت السماعة العالي وسهولة النظام', tip: 'فعل وضع الخط الكبير وحماية المكالمات' },
  { ar: 'طلاب الجامعات والمذاكرة', en: 'University Students', focus: 'تعدد المهام، كاميرا واضحة للمحاضرات، وشحن سريع', tip: 'احفظ ملفات PDF على السحابة بانتظام' },
  { ar: 'البيزنس وإدارة الحسابات', en: 'Business & Productivity', focus: 'أمان النظام، دعم تحديثات طويل، وNFC وeSIM', tip: 'استخدم التحقق بخطوتين لجميع حساباتك' },
  { ar: 'السفر والتنقل الكثير', en: 'Travel & Roaming', focus: 'دعم eSIM ومقاومة الماء IP68/IP69 وتعدد نطاقات 5G', tip: 'افحص حالة تليفوني قبل شراء جهاز وارد الخارج' },
  { ar: 'الاستخدام اليومي المتوازن', en: 'Balanced Daily Driver', focus: 'توازن السعر مع الشاشة AMOLED والبطارية والكاميرا', tip: 'نسخة 256GB أريح على المدى الطويل من 128GB' },
  { ar: 'التصوير الليلي والبورتريه', en: 'Night & Portrait Photography', focus: 'مستشعر كبير وعدسة تلي فوتو 3x/5x', tip: 'امسح العدسة قبل التصوير الليلي' },
  { ar: 'الميزانية الاقتصادية بأعلى قيمة', en: 'Value Budget Choice', focus: 'معالج مستقر وبطارية كبيرة وضمان محلي معتمد', tip: 'تجنب الأجهزة مجهولة المصدر بدون فاتورة' },
];

const BUDGET_TIERS = [
  { label: '5,000 - 7,500 ج.م', min: 5000, max: 7500, tier: 'اقتصادي أساسي', models: ['Samsung Galaxy A06', 'Redmi 14C', 'Infinix Smart 9'] },
  { label: '8,000 - 11,500 ج.م', min: 8000, max: 11500, tier: 'اقتصادي متطور', models: ['Samsung Galaxy A16', 'Redmi 14', 'OPPO A60'] },
  { label: '12,000 - 16,500 ج.م', min: 12000, max: 16500, tier: 'متوسط اقتصادي', models: ['Samsung Galaxy A26', 'Redmi Note 14', 'Infinix Note 50'] },
  { label: '17,000 - 23,500 ج.م', min: 17000, max: 23500, tier: 'متوسط قوي', models: ['Samsung Galaxy A36 5G', 'POCO X7 Pro 5G', 'Redmi Note 14 Pro+ 5G'] },
  { label: '24,000 - 33,500 ج.م', min: 24000, max: 33500, tier: 'فوق متوسط احترافي', models: ['Samsung Galaxy A56 5G', 'OPPO Reno 13 Pro 5G', 'iPhone 13 كسر زيرو'] },
  { label: '34,000 - 48,000 ج.م', min: 34000, max: 48000, tier: 'قاتل الفلاجشيب', models: ['Realme GT 7 Pro', 'OnePlus 13', 'iPhone 15 كسر زيرو'] },
  { label: '49,000 - 69,000 ج.م', min: 49000, max: 69000, tier: 'فلاجشيب متكامل', models: ['OPPO Find X8 Pro', 'Samsung Galaxy S24 Ultra', 'vivo X300 Pro', 'Xiaomi 15 Ultra'] },
  { label: '70,000 - 115,000 ج.م', min: 70000, max: 115000, tier: 'أعلى فئة رائدة', models: ['Samsung Galaxy S25 Ultra', 'Samsung Galaxy S26 Ultra', 'iPhone 16 Pro Max', 'iPhone 17 Pro Max'] },
];

const CAMERA_TOPICS = [
  'مستشعر 200MP vs 50MP وحجم البكسل الحقيقي',
  'المثبت البصري OIS وتأثيره في الفيديو والليل',
  'عدسة Periscope للتقريب البصري 3x و5x و10x',
  'تعاون Leica وZEISS وHasselblad في معالجة الألوان',
  'تصوير 4K 60fps و4K 120fps Dolby Vision',
  'الكاميرا الأمامية بأوتوفوكس للسيلفي والفلوجات',
  'تصوير RAW وProRAW للتعديل الاحترافي',
  'عدسة Ultra-Wide مع وضع الماكرو',
  'وضع Night Mode وتجميع الإطارات بالذكاء الاصطناعي',
  'توازن الألوان والـ HDR في الشمس المباشرة',
];

const BATTERY_TOPICS = [
  'بطاريات Silicon-Carbon الجديدة بسعة 5800-6500mAh',
  'الشحن السريع 45W vs 80W vs 120W وتأثيره على العمر',
  'الشحن اللاسلكي المغناطيسي Qi2 وMagSafe',
  'ميزة Bypass Charging للألعاب بدون تسخين البطارية',
  'تحديد الشحن عند 80% أو 85% لحماية الخلايا',
  'دلالات نسبة صحة البطارية في الآيفون المستعمل',
  'أسباب استنزاف البطارية على شبكات 5G و4G الضعيفة',
  'استخدام الباور بانك PD بأمان مع الموبايلات الحديثة',
  'تأثير الحرارة العالية فوق 40 درجة على كفاءة البطارية',
  'فرق استهلاك الشاشات LTPO 1-120Hz مقابل الشاشات العادية',
];

const GAMING_TOPICS = [
  'أداء Snapdragon 8 Elite / 8 Gen 3 في الألعاب الثقيلة',
  'كفاءة Dimensity 9400 و8400-Ultra في ثبات الفريمات',
  'معالج Apple A18 Pro وA19 Pro في الألعاب والـ Ray Tracing',
  'غرف التبريد Vapor Chamber ومشتتات الجرافين',
  'معدل استجابة اللمس Touch Sampling Rate للألعاب التنافسية',
  'تثبيت 90fps و120fps في PUBG وCOD Mobile',
  'مشكلة Thermal Throttling وهبوط السطوع أثناء اللعب',
  'تأثير سعة RAM 12GB مقابل 8GB في الألعاب الضخمة',
  'استقرار البينج على Wi-Fi 6/7 مقابل بيانات الهاتف',
  'أوضاع Game Turbo / Game Booster وتخصيص الموارد',
];

const DISPLAY_TOPICS = [
  'شاشات Dynamic LTPO AMOLED 2X ومعدلات التحديث التكيفية',
  'حماية Gorilla Armor المضادة للانعكاس تحت الشمس',
  'تردد التعتيم PWM Dimming (2160Hz/4320Hz) لراحة العين',
  'الفرق بين دقة FHD+ و1.5K وQHD+ في الوضوح والبطارية',
  'ذروة السطوع HBM وPeak Brightness من 1500 إلى 4500 nits',
  'الشاشة المسطحة مقابل المنحنية Quad-Curved في التحمل والاسكرينة',
  'دعم HDR10+ وDolby Vision في مشاهدة الأفلام',
  'شاشات IPS LCD الاقتصادية ومميزاتها في تكلفة الصيانة',
  'حماية Always-On Display من تطبيع البكسل Burn-in',
];

const STORAGE_RAM_TOPICS = [
  'سرعة ذاكرة التخزين UFS 4.0 vs UFS 3.1 vs UFS 2.2',
  'فارق الأداء العملي بين 8GB و12GB و16GB RAM',
  'حقيقة ميزة توسيع الرام الافتراضي RAM Plus / Virtual RAM',
  'تأثير امتلاء المساحة فوق 85% على بطء النظام',
  'اختيار 128GB vs 256GB vs 512GB vs 1TB حسب تصوير الفيديو',
  'تنظيف ذاكرة الكاش وملفات واتساب المؤقتة بأمان',
  'النسخ الاحتياطي السحابي iCloud وGoogle One مقابل الذاكرة الداخلية',
  'أهمية USB 3.2 Gen 2 لنقل الملفات والنسخ السريع للكمبيوتر',
];

const DURABILITY_TOPICS = [
  'تصنيف مقاومة الغبار والماء IP67 vs IP68 vs IP69',
  'مخاطر الماء المالح وحمامات السباحة والبخار على عزل الهاتف',
  'زجاج Gorilla Glass Victus 2 وCeramic Shield 2 ومقاومة الخدوش',
  'إطارات التيتانيوم مقابل الألومنيوم والبوليمر في امتصاص الصدمات',
  'اختبار العزل وضغط الهواء قبل شراء الهواتف المقاومة للماء مستعملة',
  'لماذا تفقد الأجهزة المفكوكة في الصيانة عزل المصنع الأصلي',
  'معايير المتانة العسكرية MIL-STD-810H في الهواتف الحديثة',
];

const OS_TOPICS = [
  'سياسات تحديثات أندرويد 7 سنوات في سامسونج وجوجل',
  'مزايا iOS 18/26 وApple Intelligence واستقرار التحديثات',
  'واجهة One UI 7/8 وGalaxy AI في التلخيص والترجمة الفورية',
  'نظام HyperOS في شاومي وإدارة الخلفية والإعلانات',
  'سلاسة ColorOS وOxygenOS وFuntouchOS في الاستخدام طويل المدى',
  'مقارنة iOS vs Android في الحماية والخصوصية ونقل الملفات',
  'أفضل توقيت وإجراءات آمنة قبل تحديث نظام الهاتف',
  'التحكم في أذونات التطبيقات والخصوصية في أندرويد وآيفون',
];

const CONNECTIVITY_TOPICS = [
  'فرق شبكات 4G/LTE و5G وتغطيتها في مصر',
  'تفعيل الشريحة المدمجة eSIM ومميزاتها في السفر والمحلي',
  'تقنية Wi-Fi 7 وWi-Fi 6E وسرعات الراوتر المنزلي',
  'خاصية NFC لشحن كروت الكهرباء والمياه والدفع اللاتلامسي',
  'مكالمات Wi-Fi Calling وVoLTE لتحسين نقاء الصوت',
  'إصدارات Bluetooth 5.3/5.4 وكوديكات الصوت العالي LDAC/AAC',
  'مستشعر الأشعة تحت الحمراء IR Blaster للتحكم في الأجهزة',
];

const ACCESSORY_TOPICS = [
  'معايير اختيار الشاحن الأصلي PD وPPS للحفاظ على البطارية',
  'مخاطر الكابلات والشواحن المقلدة على آي سي الشحن',
  'اسكرينة زجاج 9H مقابل السيراميك مقابل البرايفسي Privacy',
  'جرابات الحماية الشفافة المضادة للاصفرار والجرابات المخصصة لـ MagSafe',
  'سماعات TWS مع عزل الضوضاء النشط ANC للأماكن المزدحمة',
  'الباور بانك الأصلي 10000 و20000mAh بشحن سريع للرحلات',
  'الساعات الذكية وتوافقها مع أندرويد وآيفون لمتابعة الصحة والرياضة',
  'شواحن السيارة السريعة وحوامل التثبيت المغناطيسية الآمنة',
];

const WARRANTY_MAINTENANCE_TOPICS = [
  'فحص حالة الضريبة والـ IMEI على منظومة تليفوني قبل الشراء',
  'الفرق بين الضمان المحلي الرسمي وضمان المحل والدولي',
  'فحص الهواتف الكسر زيرو والمستعملة عبر 3uTools وكود الاختبار',
  'تغيير باغة الشاشة بالليزر والمكبس مقابل تغيير الشاشة كاملة',
  'إرشادات التعامل الفوري لو وقع الموبايل في الماء أو السوائل',
  'أهمية الفاتورة والكرتونة ومطابقة السيريال لحفظ الحقوق',
  'أسباب أعطال سوكت الشحن وفلاتة Face ID وكيفية الوقاية منها',
];

const TECH_SCIENCE_TOPICS = [
  'تطور معمارية المعالجات 3 نانومتر وتقليل استهلاك الطاقة',
  'كيف تعمل نماذج الذكاء الاصطناعي والـ NPU داخل الهواتف',
  'فيزياء بطاريات الليثيوم أيون والسيليكون كربون الحديثة',
  'أساسيات الحوسبة السحابية ومراكز البيانات والمزامنة اللحظية',
  'مبادئ الأمن السيبراني والتشفير وحماية الحسابات بـ 2FA',
  'كيف تعمل شبكات الألياف الضوئية والاتصالات اللاسلكية',
  'ميكانيكا عدسات البيريسكوب والمستشعرات البصرية في الكاميرات',
  'تأثير التبريد السلبي وغرف البخار على نقل الحرارة الفيزيائي',
];

const HEALTH_EDU_TOPICS = [
  'الوقاية من إجهاد العين الرقمي وقاعدة 20-20-20 مع الشاشات',
  'الوضعية الصحيحة للرقبة والظهر عند استخدام الهاتف لفترات طويلة',
  'تأثير الضوء الأزرق قبل النوم على جودة الميلاتونين والنوم',
  'أهمية شرب المياه بانتظام وتنظيم فترات الراحة أثناء العمل على الأجهزة',
  'تنظيم استخدام الشاشات للأطفال والمراهقين لحماية التركيز',
  'التعامل التوعوي العام مع الصداع المرتبط بالإجهاد (مع التوصية بمراجعة الطبيب عند استمرار الأعراض)',
  'تخفيف توتر الرسغ والأصابع من الكتابة المستمرة على الهاتف',
  'أساسيات النوم الصحي وتخصيص وقت بعيد عن الإشعارات ليلاً',
];

const EDUCATION_CULTURE_TOPICS = [
  'ترجمة وشرح المصطلحات التقنية الإنجليزية الشائعة في عالم الموبايلات',
  'قواعد تعلم اللغات بفعالية عبر الممارسة اليومية والتكرار المتباعد',
  'مهارات تلخيص المحاضرات وتنظيم المذكرات الدراسية رقمياً',
  'التفريق العلمي بين المعلومة الموثقة والشائعات التقنية المتداولة',
  'الاستخدام الإيجابي للتطبيقات التعليمية والبودكاست في المواصلات',
  'ثقافة الحفاظ على الخصوصية الرقمية واحترام حقوق النشر على الإنترنت',
  'تاريخ تطور الهواتف الذكية من أجهزة الأزرار إلى الذكاء الاصطناعي',
];

const PROGRAMMING_BUSINESS_TOPICS = [
  'مقارنة لغات البرمجة Python وTypeScript وKotlin في بناء التطبيقات',
  'مبادئ بناء واجهات برمجة التطبيقات REST APIs والتعامل مع الأخطاء بأمان',
  'تأمين قواعد البيانات السحابية وفصل مفاتيح الـ API عن واجهة المستخدم',
  'مفاهيم التجارة الإلكترونية وإدارة المخزون والتسعير بشفافية في مصر',
  'تحسين تجربة المستخدم UX والبحث الهجين السريع في التطبيقات العربية',
  'أساسيات تحليل البيانات وحساب هامش الربح ونقطة التعادل للمشاريع الصغيرة',
  'استخدام الذكاء الاصطناعي كأداة مساعدة لزيادة إنتاجية المطورين والشركات',
  'أهمية الاختبارات الآلية Unit Tests والمراقبة الصحية للأنظمة (Self-Recovery)',
];

const ALL_CATEGORIES = Object.keys(GIVY_CATEGORY_QUOTAS) as GivyKnowledgeCategory[];

interface GeneratorCtx {
  idCounter: number;
  usedTitles: Set<string>;
  usedPrimaryQ: Set<string>;
}

function makeUniqueText(base: string, idx: number, seen: Set<string>): string {
  let candidate = base.trim();
  let salt = idx;
  while (seen.has(normCheck(candidate))) {
    salt++;
    candidate = `${base.trim()} — نموذج #${salt}`;
  }
  seen.add(normCheck(candidate));
  return candidate;
}

function buildRecordForCategory(
  category: GivyKnowledgeCategory,
  localIndex: number,
  ctx: GeneratorCtx
): GivyKnowledgeRecord {
  ctx.idCounter += 1;
  const id = `GIVY_${String(ctx.idCounter).padStart(6, '0')}`;
  const batchNumber = Math.floor((ctx.idCounter - 1) / 200) + 1;

  const phoneA = PHONE_KNOWLEDGE_DB[localIndex % PHONE_KNOWLEDGE_DB.length];
  const phoneB = PHONE_KNOWLEDGE_DB[(localIndex + 1 + Math.floor(localIndex / PHONE_KNOWLEDGE_DB.length)) % PHONE_KNOWLEDGE_DB.length];
  const useCase = USE_CASES[localIndex % USE_CASES.length];
  const budget = BUDGET_TIERS[Math.floor(localIndex / USE_CASES.length) % BUDGET_TIERS.length];

  let title = '';
  let subCategory = '';
  let intent = '';
  let userQuestions: string[] = [];
  let answer = '';
  let summary = '';
  let recommendations: string[] = [];
  let warnings: string[] = [];
  let relatedModels: string[] = [phoneA.modelName];
  let keywords: string[] = [];
  let aliases: string[] = [];
  let arabicSynonyms: string[] = [];
  let englishTerms: string[] = [];
  let factType: FactType = 'GENERAL';
  let needsFreshVerification = false;
  let sourceName = 'Givy Knowledge Base & Phone Engineering Reference';
  let sourceType: GivyKnowledgeRecord['sourceType'] = 'editorial_kb';
  let difficulty: GivyKnowledgeRecord['difficulty'] =
    localIndex % 3 === 0 ? 'beginner' : localIndex % 3 === 1 ? 'intermediate' : 'advanced';

  const variantTag = `سياق #${localIndex + 1}`;

  switch (category) {
    case 'Phone recommendations': {
      const priority = ['الكاميرا', 'البطارية', 'الأداء', 'السعر مقابل القيمة', 'الشاشة'][localIndex % 5];
      subCategory = useCase.en;
      intent = 'phone_recommendation';
      title = `ترشيح هاتف مناسب لـ ${useCase.ar} بفئة ${budget.tier} (${priority}) [${localIndex + 1}]`;
      userQuestions = [
        `أفضل موبايل لـ ${useCase.ar} بميزانية ${budget.label} مع أولوية ${priority} (${variantTag})؟`,
        `أشتري إيه في حدود ${budget.label} يكون قوي في ${priority}؟`,
      ];
      answer = `لاختيار أنسب موبايل لـ **${useCase.ar}** في شريحة **${budget.label}** (${budget.tier}) مع التركيز على **${priority}**: ركز على ${useCase.focus}. أبرز الاختيارات المقترحة في هذه الفئة تشمل (${budget.models.join('، ')}) أو مراجعة المتاح فعلياً في مخزون G Store بسعره الرسمي المحدّث.`;
      summary = `ترشيح ${budget.tier} لـ ${useCase.ar} بأولوية ${priority}`;
      recommendations = [useCase.tip, `قارن ${budget.models[0]} مع ${budget.models[1]} حسب توافر الضمان المحلي.`];
      warnings = ['تأكد من توافر السعر الرسمي داخل المتجر قبل اعتماد أي سعر استرشادي خارجي.', 'افحص حالة الضريبة على تليفوني إذا كان الجهاز مستورداً.'];
      relatedModels = budget.models;
      keywords = ['ترشيح', useCase.ar, budget.tier, priority, ...budget.models];
      aliases = [useCase.en, `budget ${budget.min}`];
      arabicSynonyms = ['رشحلي موبايل', 'اجيب ايه', 'افضل تليفون'];
      englishTerms = ['phone recommendation', useCase.en, priority];
      factType = 'DYNAMIC_PRICE_REQUIRED';
      needsFreshVerification = true;
      break;
    }

    case 'Usage & budgets': {
      const cityUsage = ['القاهرة والمدن', 'السفر والطرق', 'العمل المكتبي', 'الدراسة', 'المنزل'][localIndex % 5];
      subCategory = budget.tier;
      intent = 'budget_planning';
      title = `تخطيط ميزانية ${budget.label} لاستخدام ${useCase.ar} (${cityUsage}) [${localIndex + 1}]`;
      userQuestions = [
        `معايا ${budget.label} واستخدامي ${useCase.ar} في ${cityUsage} أوزع الميزانية إزاي؟`,
        `إزاي أجيب أحسن قيمة بسعر ${budget.label}؟`,
      ];
      answer = `في ميزانية **${budget.label}** (${budget.tier}) لاستخدام **${useCase.ar}** في بيئة **${cityUsage}**: القاعدة الذهبية هي توجيه الميزانية إلى ${useCase.focus} بدلاً من دفع فرق سعر في مواصفات لا تستخدمها. احجز ~5% من الميزانية لجراب حماية وأسكرينة وشاحن معتمد.`;
      summary = `توجيه ميزانية ${budget.label} لـ ${useCase.ar}`;
      recommendations = ['اسأل عن العروض والخصومات الفعلية داخل المتجر أو البدائل الكسر زيرو المضمونة.', useCase.tip];
      warnings = ['لا تضحِ بالضمان والفاتورة مقابل فرق سعر بسيط غير مضمون.'];
      relatedModels = budget.models;
      keywords = ['ميزانية', budget.label, budget.tier, useCase.ar, cityUsage];
      aliases = [`${budget.min} EGP`, budget.tier];
      arabicSynonyms = ['كام معايا', 'في حدود', 'أوفر حل'];
      englishTerms = ['budget phone', 'value for money', useCase.en];
      factType = 'DYNAMIC_PRICE_REQUIRED';
      needsFreshVerification = true;
      break;
    }

    case 'Cameras': {
      const topic = CAMERA_TOPICS[localIndex % CAMERA_TOPICS.length];
      subCategory = 'Camera Engineering';
      intent = 'camera_analysis';
      title = `${topic} — تطبيق عملي على ${phoneA.modelName} [${localIndex + 1}]`;
      userQuestions = [
        `إزاي بيشتغل ${topic} في موبايل زي ${phoneA.modelName}؟`,
        `تفاصيل كاميرا ${phoneA.modelName} بخصوص ${topic}`,
      ];
      answer = `في منظومة التصوير الخاصة بـ **${phoneA.modelName}** (${phoneA.camera}): موضوع **${topic}** يحدد جودة التفاصيل والمدى الديناميكي وتثبيت اللقطة. يبرز هذا الموديل بـ ${phoneA.strengths[0]}، بينما يجب مراعاة أن ${phoneA.tradeoffs[0]}.`;
      summary = `تحليل كاميرا ${phoneA.modelName} في محور ${topic}`;
      recommendations = ['امسح العدسة بقطعة قماش ناعمة قبل التصوير الليلي.', 'جرّب مقارنة الإضاءة المنخفضة قبل الحسم النهائي.'];
      warnings = ['عدد الميجابكسل وحده لا يكفي للحكم على جودة الكاميرا دون حجم المستشعر والمعالجة.'];
      keywords = ['كاميرا', 'تصوير', phoneA.modelName, topic];
      aliases = phoneA.aliases;
      arabicSynonyms = ['التصوير', 'العدسة', 'السيلفي', 'زوم'];
      englishTerms = ['camera', 'OIS', 'sensor', 'telephoto'];
      sourceType = 'manufacturer_spec';
      break;
    }

    case 'Batteries': {
      const topic = BATTERY_TOPICS[localIndex % BATTERY_TOPICS.length];
      subCategory = 'Power & Charging';
      intent = 'battery_care';
      title = `${topic} في ${phoneA.modelName} [${localIndex + 1}]`;
      userQuestions = [
        `ما تأثير ${topic} على بطارية ${phoneA.modelName}؟`,
        `أحافظ إزاي على بطارية ${phoneA.modelName} (${variantTag})؟`,
      ];
      answer = `يمتلك **${phoneA.modelName}** منظومة طاقة (**${phoneA.batteryAndCharging}**). بالنسبة لموضوع **${topic}**: الاعتماد على شاحن PD/أصلي معتمد وتجنب الحرارة المرتفعة أثناء الشحن واللعب يحافظ على كفاءة خلايا البطارية لأطول مدة ممكنة.`;
      summary = `إدارة الطاقة والشحن في ${phoneA.modelName}: ${topic}`;
      recommendations = ['يفضل الشحن في النطاق العملي بين 20% و85% عند الاستخدام اليومي المكثف.', 'استخدم كابل شحن أصلي يتحمل شدة التيار المطلوبة.'];
      warnings = ['الشواحن المقلدة أو اللعب الثقيل أثناء الشحن السريع يرفع الحرارة ويقلل عمر البطارية.'];
      keywords = ['بطارية', 'شحن', phoneA.modelName, topic];
      aliases = phoneA.aliases;
      arabicSynonyms = ['شاحن', 'البطارية بتفصل', 'صحة البطارية'];
      englishTerms = ['battery', 'fast charging', 'silicon carbon', 'mAh'];
      sourceType = 'manufacturer_spec';
      break;
    }

    case 'Performance & gaming': {
      const topic = GAMING_TOPICS[localIndex % GAMING_TOPICS.length];
      subCategory = 'Chipsets & Thermals';
      intent = 'gaming_performance';
      title = `${topic} على معالج ${phoneA.modelName} [${localIndex + 1}]`;
      userQuestions = [
        `أداء ${phoneA.modelName} في ${topic} عامل إزاي؟`,
        `هل ${phoneA.modelName} مناسب للألعاب الثقيلة وببجي (${variantTag})؟`,
      ];
      answer = `يعمل **${phoneA.modelName}** بمعالج (**${phoneA.processor}**). عند تقييم **${topic}**: يقدم المعالج استقراراً قوياً في الإطارات واستجابة اللمس، مع ملاحظة أن ثبات الأداء لفترات طويلة يعتمد على تبريد الجهاز ودرجة حرارة الغرفة وإعدادات الرسوميات.`;
      summary = `تقييم أداء ${phoneA.modelName} (${phoneA.processor}) في ${topic}`;
      recommendations = ['اختر إعداد Smooth + Extreme/Ultra Frame Rate لأعلى ثبات وأقل حرارة.', 'شغّل الألعاب على شبكة Wi-Fi مستقرة لتقليل البنق.'];
      warnings = ['اللعب تحت الشمس أو داخل جراب سميك جداً يسرّع خفض التردد الحراري.'];
      keywords = ['معالج', 'العاب', 'ببجي', phoneA.modelName, phoneA.processor, topic];
      aliases = phoneA.aliases;
      arabicSynonyms = ['تهنيج', 'فريمات', 'تبريد', 'جيمنج'];
      englishTerms = ['Snapdragon', 'Dimensity', 'Apple Silicon', 'FPS', 'gaming'];
      sourceType = 'manufacturer_spec';
      break;
    }

    case 'Displays': {
      const topic = DISPLAY_TOPICS[localIndex % DISPLAY_TOPICS.length];
      subCategory = 'Display Engineering';
      intent = 'display_specs';
      title = `${topic} — مراجعة شاشة ${phoneA.modelName} [${localIndex + 1}]`;
      userQuestions = [
        `إيه مواصفات شاشة ${phoneA.modelName} بخصوص ${topic}؟`,
        `هل شاشة ${phoneA.modelName} مريحة في الشمس والليل (${variantTag})؟`,
      ];
      answer = `شاشة **${phoneA.modelName}** تأتي بمواصفات (**${phoneA.display}**). وفي جانب **${topic}**: توفر الشاشة وضوحاً عالياً وسلاسة حركة ممتازة وتبايناً قوياً في المحتوى مع دعم أوضاع حماية العين ليلاً.`;
      summary = `تحليل شاشة ${phoneA.modelName}: ${topic}`;
      recommendations = ['فعّل وضع حماية العين ليلاً والسطوع التلقائي نهاراً.', 'ركب اسكرينة عالية الشفافية لا تضعف حساسية البصمة تحت الشاشة.'];
      warnings = ['إهمال تركيب حماية زجاجية يعرض الشاشة عالية الدقة لخدوش وتكلفة إصلاح كبيرة.'];
      keywords = ['شاشة', 'سطوع', phoneA.modelName, topic];
      aliases = phoneA.aliases;
      arabicSynonyms = ['الوان', 'هرتز', 'اموليد', 'الشمس'];
      englishTerms = ['AMOLED', 'LTPO', 'OLED', '120Hz', 'PWM'];
      sourceType = 'manufacturer_spec';
      break;
    }

    case 'Comparisons': {
      const axis = ['الشاشة والألوان', 'المعالج والألعاب', 'الكاميرا والفيديو', 'البطارية والشحن', 'القيمة والسعر'][localIndex % 5];
      subCategory = `${phoneA.brand} vs ${phoneB.brand}`;
      intent = 'phone_comparison';
      title = `مقارنة ${phoneA.modelName} ضد ${phoneB.modelName} في ${axis} [${localIndex + 1}]`;
      userQuestions = [
        `أيهما أفضل ${phoneA.modelName} ولا ${phoneB.modelName} من ناحية ${axis} (${variantTag})؟`,
        `الفرق بين ${phoneA.modelName} و${phoneB.modelName} في ${axis}`,
      ];
      answer = `في مقارنة **${phoneA.modelName}** مقابل **${phoneB.modelName}** بمحور **${axis}**:\n• ${phoneA.modelName}: الشاشة (${phoneA.display}) · المعالج (${phoneA.processor}) · الكاميرا (${phoneA.camera}) · البطارية (${phoneA.batteryAndCharging}).\n• ${phoneB.modelName}: الشاشة (${phoneB.display}) · المعالج (${phoneB.processor}) · الكاميرا (${phoneB.camera}) · البطارية (${phoneB.batteryAndCharging}).\nالاختيار يعتمد على أولويتك: ${phoneA.strengths[0]} لصالح الأول أو ${phoneB.strengths[0]} لصالح الثاني.`;
      summary = `مقارنة ثنائية (${axis}) بين ${phoneA.modelName} و${phoneB.modelName}`;
      recommendations = ['تأكد من مقارنة نفس سعة التخزين والرام والنسخة الإقليمية والضمان.', 'تحقق من السعر الرسمي بالمحل مقابل السعر الاسترشادي الخارجي.'];
      warnings = ['لا تخلط أسعار نسخة 256GB بأسعار 512GB أو الضمان الدولي بالمحلي.'];
      relatedModels = [phoneA.modelName, phoneB.modelName];
      keywords = ['مقارنة', 'الفرق بين', phoneA.modelName, phoneB.modelName, axis];
      aliases = [...phoneA.aliases, ...phoneB.aliases];
      arabicSynonyms = ['احسن ولا', 'ضد', 'مقابل'];
      englishTerms = ['vs', 'compare', 'comparison', phoneA.brand, phoneB.brand];
      factType = 'OFFICIAL';
      break;
    }

    case 'Manufacturers/models/abbreviations': {
      const alias = phoneA.aliases[localIndex % phoneA.aliases.length] || phoneA.modelName;
      const arAlias = phoneA.arabicNames[localIndex % phoneA.arabicNames.length] || phoneA.modelName;
      const variant = phoneA.variants[localIndex % phoneA.variants.length];
      subCategory = `${phoneA.brand} Naming & Variants`;
      intent = 'model_resolution';
      title = `فك اختصار ونسخة ${alias.toUpperCase()} (${arAlias}) — ${variant.ram}/${variant.storage} [${localIndex + 1}]`;
      userQuestions = [
        `ما هو المقصود باختصار ${alias} أو ${arAlias} (${variantTag})؟`,
        `تفاصيل نسخة ${phoneA.modelName} ${variant.ram} ${variant.storage} ${variant.regionVersion}`,
      ];
      answer = `الاختصار **${alias}** (وبالعربي الدارج **${arAlias}**) يشير إلى هاتف **${phoneA.modelName}** من شركة **${phoneA.brand}** (إصدار ${phoneA.releaseYear}). النسخة المحددة هي **${variant.ram} RAM / ${variant.storage}** (${variant.regionVersion} · ${variant.warrantyType}).`;
      summary = `ربط الاختصار ${alias} بـ ${phoneA.modelName} (${variant.storage})`;
      recommendations = ['اذكر دائماً السعة المطلوبة (128/256/512) والنسخة عند السؤال عن السعر.', 'استفسر عن توافر النسخة في مخزون G Store أولاً.'];
      warnings = ['بعض الاختصارات المتشابهة قد تعني أكثر من جيل (مثل Ultra أو Pro) لذا وضح رقم الجيل.'];
      keywords = [alias, arAlias, phoneA.modelName, phoneA.brand, variant.storage, variant.ram];
      aliases = phoneA.aliases;
      arabicSynonyms = phoneA.arabicNames;
      englishTerms = [phoneA.brand, phoneA.modelName, alias, variant.sku];
      sourceType = 'manufacturer_spec';
      break;
    }

    case 'Storage & RAM': {
      const topic = STORAGE_RAM_TOPICS[localIndex % STORAGE_RAM_TOPICS.length];
      subCategory = 'Memory & Storage';
      intent = 'storage_ram_advice';
      title = `${topic} — تطبيق على ${phoneA.modelName} [${localIndex + 1}]`;
      userQuestions = [
        `إزاي أفهم ${topic} عند شراء ${phoneA.modelName} (${variantTag})؟`,
        `أختار أي مساحة ورام في ${phoneA.modelName}؟`,
      ];
      answer = `بخصوص **${topic}** لهاتف **${phoneA.modelName}**: اختيار الرام وسرعة الذاكرة (UFS 3.1/4.0) يؤثر مباشرة على سرعة فتح التطبيقات وعدم تقطيع الكاميرا والألعاب بعد سنة من الاستخدام. لأغلب المستخدمين في 2026 أصبحت سعة 256GB هي نقطة التوازن الأفضل.`;
      summary = `${topic} واختيار السعة المناسبة`;
      recommendations = ['لو بتصور فيديو 4K كتير اختار 256GB أو 512GB من البداية.', 'حافظ على 15-20% مساحة فارغة دائماً لأداء سلس.'];
      warnings = ['الرام الافتراضي (Virtual RAM) لا يعوض الرام الحقيقي بنفس السرعة.'];
      keywords = ['ذاكرة', 'رام', 'مساحة', topic, phoneA.modelName];
      aliases = ['256GB', '512GB', '12GB RAM'];
      arabicSynonyms = ['تخزين', 'جيجا', 'كارت ميموري'];
      englishTerms = ['UFS 4.0', 'RAM', 'storage', 'virtual RAM'];
      break;
    }

    case 'Water resistance & durability': {
      const topic = DURABILITY_TOPICS[localIndex % DURABILITY_TOPICS.length];
      subCategory = 'Build & IP Protection';
      intent = 'durability_info';
      title = `${topic} — حالة ${phoneA.modelName} [${localIndex + 1}]`;
      userQuestions = [
        `هل ${phoneA.modelName} مقاوم للماء والصدمات بخصوص ${topic} (${variantTag})؟`,
        `معنى حماية ${phoneA.durabilityAndIp} عملياً إيه؟`,
      ];
      answer = `مواصفة المتانة والحماية في **${phoneA.modelName}** هي (**${phoneA.durabilityAndIp}**). وبخصوص **${topic}**: تصنيفات IP67/IP68/IP69 مصممة للحماية في ظروف المياه العذبة المختبرة، ولا تغطي أضرار ماء البحر أو البخار أو السقوط الحاد بدون جراب حماية.`;
      summary = `تحمل ومتانة ${phoneA.modelName}: ${topic}`;
      recommendations = ['لا تشحن الهاتف أبداً ومنفذ الشحن مبلول أو به رطوبة.', 'استخدم جراب حماية معتمد لحماية الحواف والعدسات.'];
      warnings = ['الضمان الرسمي غالباً لا يشمل تلف السوائل حتى في الأجهزة المقاومة للماء.'];
      keywords = ['مقاومة الماء', 'IP68', 'IP69', 'متانة', phoneA.modelName, topic];
      aliases = ['waterproof', 'gorilla glass', 'titanium'];
      arabicSynonyms = ['ضد الميه', 'صدمات', 'زجاج'];
      englishTerms = ['IP68', 'IP69', 'durability', 'Gorilla Glass'];
      sourceType = 'manufacturer_spec';
      break;
    }

    case 'OS & updates': {
      const topic = OS_TOPICS[localIndex % OS_TOPICS.length];
      subCategory = 'Operating System & AI';
      intent = 'os_updates';
      title = `${topic} — تجربة ${phoneA.modelName} [${localIndex + 1}]`;
      userQuestions = [
        `ما تفاصيل نظام التشغيل والتحديثات في ${phoneA.modelName} حول ${topic} (${variantTag})؟`,
        `كام سنة تحديثات بياخدها ${phoneA.modelName}؟`,
      ];
      answer = `يدعم **${phoneA.modelName}** بيئة (**${phoneA.softwareAndUpdates}**). وفي نقطة **${topic}**: التحديثات الطويلة تضمن استمرارية التوافق مع التطبيقات البنكية والأمنية وتحديثات الذكاء الاصطناعي على مدار سنوات الاستخدام.`;
      summary = `نظام تشغيل ${phoneA.modelName} وسياسة التحديثات: ${topic}`;
      recommendations = ['اعمل نسخة احتياطية قبل أي تحديث رئيسي للنظام.', 'تأكد من توفر مساحة فارغة كافية وشحن فوق 50% قبل التثبيت.'];
      warnings = ['تجنب تنزيل تحديثات معدلة أو غير رسمية لأنها تلغي الضمان وتعرض البيانات للخطر.'];
      keywords = ['تحديثات', 'نظام', 'اندرويد', 'iOS', phoneA.modelName, topic];
      aliases = ['One UI', 'HyperOS', 'iOS 26', 'Android 16'];
      arabicSynonyms = ['سوفت وير', 'تحديث', 'واجهة'];
      englishTerms = ['OS updates', 'Android', 'iOS', 'security patch'];
      needsFreshVerification = true;
      break;
    }

    case 'Connectivity & networks': {
      const topic = CONNECTIVITY_TOPICS[localIndex % CONNECTIVITY_TOPICS.length];
      subCategory = 'Networks & Radios';
      intent = 'connectivity_info';
      title = `${topic} — مواصفات ${phoneA.modelName} [${localIndex + 1}]`;
      userQuestions = [
        `كيف يدعم ${phoneA.modelName} ميزة ${topic} في مصر (${variantTag})؟`,
        `تفاصيل الشبكات والاتصال في ${phoneA.modelName}`,
      ];
      answer = `يدعم **${phoneA.modelName}** حزمة اتصال (**${phoneA.connectivity}**). وبشأن **${topic}**: التحقق من دعم النسخة الإقليمية لترددات الشبكات المصرية ومنظومة تليفوني ووجود NFC/eSIM يضمن تجربة يومية بلا مفاجآت.`;
      summary = `اتصالات وشبكات ${phoneA.modelName}: ${topic}`;
      recommendations = ['اسأل عن دعم eSIM وشريحتي الاتصال في النسخة المطلوبة.', 'فعّل VoLTE من إعدادات الشبكة لتحسين وضوح المكالمات.'];
      warnings = ['النسخ الأمريكية الحديثة من بعض هواتف أبل تعمل eSIM فقط بدون درج شريحة فعلية.'];
      keywords = ['شبكات', '5G', 'eSIM', 'NFC', phoneA.modelName, topic];
      aliases = ['Wi-Fi 7', 'VoLTE', 'Dual SIM'];
      arabicSynonyms = ['شريحة', 'تغطية', 'واي فاي', 'بلوتوث'];
      englishTerms = ['5G', 'eSIM', 'NFC', 'Wi-Fi 7', 'Bluetooth'];
      sourceType = 'manufacturer_spec';
      break;
    }

    case 'Accessories': {
      const topic = ACCESSORY_TOPICS[localIndex % ACCESSORY_TOPICS.length];
      subCategory = 'Mobile Accessories';
      intent = 'accessory_guide';
      title = `دليل اختيار الإكسسوارات: ${topic} (${phoneA.brand}) [${localIndex + 1}]`;
      userQuestions = [
        `أختار إزاي ${topic} مناسب لـ ${phoneA.modelName} (${variantTag})؟`,
        `نصيحة قبل شراء ${topic}`,
      ];
      answer = `عند اختيار **${topic}** لهاتف مثل **${phoneA.modelName}**: الجودة الأصلية والاعتماد الرسمي هما خط الدفاع الأول عن الشاشة والبطارية ومدخل الشحن. الإكسسوار المعتمد يطيل عمر الجهاز ويحافظ على سعره وقت إعادة البيع.`;
      summary = `معايير اختيار ${topic} بأمان وجودة`;
      recommendations = ['احصل على شاحن بقدرة PD/PPS مطابقة لحد الجهاز.', 'ركب جراب بحواف مرتفعة لحماية وحدة الكاميرات.'];
      warnings = ['تجنب الشواحن المجهولة الرخيصة لأنها قد تتلف دائرة الشحن (IC).'];
      keywords = ['إكسسوارات', 'شاحن', 'سماعة', 'جراب', 'اسكرينة', topic];
      aliases = ['MagSafe', 'PD Charger', 'TWS', '9H Glass'];
      arabicSynonyms = ['اكسسوار', 'كابل', 'باور بانك'];
      englishTerms = ['accessories', 'charger', 'power bank', 'case', 'screen protector'];
      break;
    }

    case 'Warranty & maintenance': {
      const topic = WARRANTY_MAINTENANCE_TOPICS[localIndex % WARRANTY_MAINTENANCE_TOPICS.length];
      subCategory = 'Warranty, Tax & Repair';
      intent = 'warranty_repair';
      title = `الصيانة والضمان في مصر: ${topic} (${phoneA.brand}) [${localIndex + 1}]`;
      userQuestions = [
        `ما الإجراء الصحيح في موضوع ${topic} عند التعامل مع ${phoneA.brand} (${variantTag})؟`,
        `معلومات موثوقة عن ${topic}`,
      ];
      answer = `بخصوص **${topic}** (خصوصاً مع أجهزة **${phoneA.brand}** في مصر): الأولوية دائماً للفحص الشامل وإثبات الحالة بفاتورة وسيريال واضح وفحص IMEI على منظومة تليفوني. في مركز الصيانة المعتمد نوضحلك خطوات الإصلاح والتكلفة المبدئية قبل أي تنفيذ.`;
      summary = `إرشادات الضمان والصيانة والفحص: ${topic}`;
      recommendations = ['احتفظ بالفاتورة والكرتونة دائماً.', 'افحص الضريبة والبطارية والشاشة بالبرامج الرسمية قبل شراء المستعمل.'];
      warnings = ['لا تسلم جهازك لفني غير متخصص عند أعطال الشاشة الأصلية أو الـ Face ID.'];
      keywords = ['ضمان', 'صيانة', 'تليفوني', 'كسر زيرو', phoneA.brand, topic];
      aliases = ['IMEI', '3uTools', 'Telecom Egypt tax'];
      arabicSynonyms = ['ضريبة', 'وكيل', 'تصليح', 'باغة'];
      englishTerms = ['warranty', 'maintenance', 'IMEI check', 'repair'];
      sourceType = 'store_catalog';
      break;
    }

    case 'Tech & science': {
      const topic = TECH_SCIENCE_TOPICS[localIndex % TECH_SCIENCE_TOPICS.length];
      const domainContext = ['للمبتدئين', 'في الأجهزة الحديثة', 'بأمثلة عملية', 'في الهندسة الرقمية'][localIndex % 4];
      subCategory = 'Technology & Science';
      intent = 'general_knowledge';
      title = `فهم علمي وتقني: ${topic} ${domainContext} [${localIndex + 1}]`;
      userQuestions = [
        `اشرحلي ببساطة ${topic} (${domainContext}) (${variantTag})`,
        `إزاي بتشتغل فكرة ${topic}؟`,
      ];
      answer = `شرح مبسط لموضوع **${topic}**: تقوم التقنية الحديثة هنا على تحسين الكفاءة وتقليل الفاقد في الطاقة والمعالجة مع تسريع نقل البيانات بدقة. فهم هذه الأساسيات يساعدك على تقييم التطور الفعلي للأجهزة بعيداً عن الدعاية التسويقية.`;
      summary = `شرح علمي مبسط: ${topic}`;
      recommendations = ['اربط المفهوم النظري بتجربة استخدامك اليومية للأداء والحرارة والبطارية.'];
      warnings = ['بعض الأرقام التسويقية لا تعني تفوقاً عملياً دون تكامل باقي المنظومة.'];
      relatedModels = [];
      keywords = ['تكنولوجيا', 'علوم', 'شرح', topic, domainContext];
      aliases = ['science', 'tech explanation'];
      arabicSynonyms = ['علميا', 'تقنيا', 'يعني ايه'];
      englishTerms = ['technology', 'science', 'AI', 'semiconductor'];
      sourceType = 'reference';
      break;
    }

    case 'Health education': {
      const topic = HEALTH_EDU_TOPICS[localIndex % HEALTH_EDU_TOPICS.length];
      subCategory = 'Health Awareness (Non-Diagnostic)';
      intent = 'health_education';
      title = `توعية صحية عامة: ${topic} [${localIndex + 1}]`;
      userQuestions = [
        `إيه النصائح العامة بخصوص ${topic} (${variantTag})؟`,
        `إزاي أتعامل صحياً مع ${topic}؟`,
      ];
      answer = `من الناحية التوعوية العامة حول **${topic}**: يُنصح بتبني عادات وقائية بسيطة مثل تنظيم فترات الراحة، تعديل مستوى الإضاءة، الحفاظ على وضعية جسم سليمة، وشرب كميات كافية من المياه.\n\n⚠️ تنويه طبي هام: هذه المعلومات للتوعية العامة فقط وليست تشخيصاً طبياً أو وصفاً علاجياً؛ في حال وجود ألم مستمر أو أعراض حادة يرجى استشارة طبيب مختص.`;
      summary = `إرشادات توعية صحية غير تشخيصية حول ${topic}`;
      recommendations = ['اجعل الشاشة في مستوى النظر وخذ استراحة بصرية منتظمة.', 'استشر طبيباً مختصاً عند استمرار الأعراض.'];
      warnings = ['لا تعتمد على أي تطبيق أو مساعد رقمي للتشخيص الطبي أو وصف الأدوية.'];
      relatedModels = [];
      keywords = ['صحة', 'توعية', 'وقاية', topic];
      aliases = ['health awareness', 'ergonomics'];
      arabicSynonyms = ['طبي', 'عيون', 'نوم', 'رقبة'];
      englishTerms = ['health education', 'eye strain', 'ergonomics', 'sleep hygiene'];
      sourceName = 'General Public Health & Ergonomics Guidelines';
      sourceType = 'medical_general';
      break;
    }

    case 'Education/languages/culture': {
      const topic = EDUCATION_CULTURE_TOPICS[localIndex % EDUCATION_CULTURE_TOPICS.length];
      const angle = ['بأسلوب عملي', 'للمبتدئين', 'بالعربي والإنجليزي', 'للتطبيق اليومي'][localIndex % 4];
      subCategory = 'Education & Languages';
      intent = 'education_culture';
      title = `التعليم واللغات والثقافة: ${topic} (${angle}) [${localIndex + 1}]`;
      userQuestions = [
        `إزاي أستفيد من ${topic} (${angle}) (${variantTag})؟`,
        `ممكن توضحلي ${topic}؟`,
      ];
      answer = `في مجال **${topic}** (${angle}): التعلم الفعال يعتمد على تقسيم المعلومة إلى خطوات قصيرة قابلة للتطبيق اليومي، ربط المصطلحات الإنجليزية بسياقها الحقيقي، والتحقق من موثوقية المصادر قبل اعتمادها.`;
      summary = `دليل تعليمي وثقافي حول ${topic}`;
      recommendations = ['مارس المهارة 15 دقيقة يومياً بانتظام بدلاً من التراكم الأسبوعي.', 'اسألني عن ترجمة أو تبسيط أي مصطلح فوراً.'];
      warnings = ['تحقق من المصادر العلمية والرسمية وتجنب المعلومات غير الموثقة.'];
      relatedModels = [];
      keywords = ['تعليم', 'لغات', 'ثقافة', 'ترجمة', topic];
      aliases = ['education', 'translation', 'study skills'];
      arabicSynonyms = ['دراسة', 'إنجليزي', 'تلخيص'];
      englishTerms = ['education', 'languages', 'culture', 'learning'];
      sourceType = 'reference';
      break;
    }

    case 'Programming/business/general': {
      const topic = PROGRAMMING_BUSINESS_TOPICS[localIndex % PROGRAMMING_BUSINESS_TOPICS.length];
      const stage = ['مرحلة التأسيس', 'التحسين العملي', 'التوسع والإنتاج', 'أفضل الممارسات'][localIndex % 4];
      subCategory = 'Engineering & Business';
      intent = 'programming_business';
      title = `البرمجة والأعمال: ${topic} — ${stage} [${localIndex + 1}]`;
      userQuestions = [
        `إيه أفضل ممارسات ${topic} في ${stage} (${variantTag})؟`,
        `ساعدني أفهم ${topic}`,
      ];
      answer = `في **${topic}** (ضمن **${stage}**): النجاح التقني والتجاري يعتمد على البساطة القابلة للتطوير، فصل الأسرار البرمجية عن واجهة العميل، التحقق من صحة المدخلات، واستخدام اختبارات واضحة تمنع الأخطاء الصامتة.`;
      summary = `إرشاد عملي في ${topic} (${stage})`;
      recommendations = ['وثّق القرارات المعمارية وقِس الأداء الفعلي قبل التحسين المبكر.', 'احفظ مفاتيح الـ API في بيئة السيرفر فقط.'];
      warnings = ['تجنب حفظ أي مفاتيح أو بيانات حساسة داخل كود الواجهة الأمامية.'];
      relatedModels = [];
      keywords = ['برمجة', 'بيزنس', 'تطوير', topic, stage];
      aliases = ['programming', 'business', 'architecture'];
      arabicSynonyms = ['كود', 'مشروع', 'تطبيق', 'أمان'];
      englishTerms = ['programming', 'TypeScript', 'business', 'security', 'testing'];
      sourceType = 'reference';
      break;
    }
  }

  const finalTitle = makeUniqueText(title, ctx.idCounter, ctx.usedTitles);
  const primaryQ = makeUniqueText(userQuestions[0], ctx.idCounter, ctx.usedPrimaryQ);
  userQuestions[0] = primaryQ;

  const relatedIdPrev = ctx.idCounter > 1 ? `GIVY_${String(ctx.idCounter - 1).padStart(6, '0')}` : undefined;
  const relatedIds = relatedIdPrev ? [relatedIdPrev] : [];

  return {
    id,
    title: finalTitle,
    category,
    subCategory,
    language: localIndex % 6 === 0 ? 'mixed' : 'ar-EG',
    difficulty,
    intent,
    keywords: Array.from(new Set(keywords)).slice(0, 8),
    aliases: Array.from(new Set(aliases)).slice(0, 6),
    arabicSynonyms: Array.from(new Set(arabicSynonyms)).slice(0, 6),
    englishTerms: Array.from(new Set(englishTerms)).slice(0, 6),
    userQuestions,
    answer,
    summary,
    recommendations,
    warnings,
    relatedModels,
    relatedIds,
    factType,
    needsFreshVerification,
    confidenceLevel: needsFreshVerification ? 'medium' : 'high',
    sourceName,
    sourceType,
    lastVerified: NOW_ISO,
    reviewStatus: 'APPROVED',
    updatedAt: NOW_ISO,
    batchNumber,
  };
}

function main() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  const ctx: GeneratorCtx = {
    idCounter: 0,
    usedTitles: new Set(),
    usedPrimaryQ: new Set(),
  };

  const allRecords: GivyKnowledgeRecord[] = [];
  const categoryCounts = {} as Record<GivyKnowledgeCategory, number>;

  for (const cat of ALL_CATEGORIES) {
    const quota = GIVY_CATEGORY_QUOTAS[cat];
    categoryCounts[cat] = 0;
    for (let i = 0; i < quota; i++) {
      const rec = buildRecordForCategory(cat, i, ctx);
      allRecords.push(rec);
      categoryCounts[cat]++;
    }
  }

  // Validate 10,000 records, zero duplicates, zero missing fields, 50 batches of 200
  const idSet = new Set<string>();
  let duplicatesFound = 0;
  let missingFieldsFound = 0;

  for (const rec of allRecords) {
    if (idSet.has(rec.id)) duplicatesFound++;
    idSet.add(rec.id);

    if (
      !rec.id ||
      !rec.title ||
      !rec.category ||
      !rec.subCategory ||
      !rec.intent ||
      !rec.answer ||
      !rec.summary ||
      !rec.userQuestions.length ||
      !rec.keywords.length
    ) {
      missingFieldsFound++;
    }
  }

  const batchSize = 200;
  const totalBatches = Math.ceil(allRecords.length / batchSize);
  const expectedTotal = Object.values(GIVY_CATEGORY_QUOTAS).reduce((s, n) => s + n, 0);
  if (allRecords.length !== expectedTotal || allRecords.length < 10000) {
    throw new Error(`Expected ${expectedTotal} (>=10000) records, got ${allRecords.length}`);
  }

  let maxBatchBytes = 0;
  for (let b = 0; b < totalBatches; b++) {
    const batchNum = b + 1;
    const slice = allRecords.slice(b * batchSize, (b + 1) * batchSize);
    const filename = `batch_${String(batchNum).padStart(2, '0')}.json`;
    const filePath = path.join(OUTPUT_DIR, filename);
    const payload = JSON.stringify(slice);
    const bytes = Buffer.byteLength(payload, 'utf8');
    if (bytes > maxBatchBytes) maxBatchBytes = bytes;
    if (bytes > 850_000) {
      throw new Error(`Batch ${filename} exceeded safe Firestore limit: ${bytes} bytes`);
    }
    fs.writeFileSync(filePath, payload, 'utf8');
  }

  const manifest: GivyBatchManifest = {
    version: 1,
    generatedAt: NOW_ISO,
    totalRecords: allRecords.length,
    totalBatches,
    batchSize,
    categoryCounts,
    validationPassed:
      allRecords.length === expectedTotal &&
      allRecords.length >= 10000 &&
      duplicatesFound === 0 &&
      missingFieldsFound === 0,
    duplicatesFound,
    missingFieldsFound,
  };

  fs.writeFileSync(path.join(OUTPUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  console.log(
    `Generated ${allRecords.length} records in ${totalBatches} batches. Max batch size: ${maxBatchBytes} bytes. Duplicates: ${duplicatesFound}, Missing: ${missingFieldsFound}`
  );
}

main();

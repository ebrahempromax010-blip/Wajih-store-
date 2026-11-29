import type { SentimentAnalysisResult } from '../types/givy';

export function normalizeSentimentText(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\u0600-\u06FFa-z0-9\s?!؟]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const ZALAN_NETWORK_REPLY =
  'لا يا غالي، هزعل من مين غير من أم الشبكة اللي 24 ساعة زي الزفت دي 😂';

function hasEmotionalEmoji(raw: string): {
  sad: boolean;
  angry: boolean;
  joy: boolean;
  anxious: boolean;
} {
  return {
    sad: /[😢😭😔😞💔🥺😿🥀]/u.test(raw),
    angry: /[😡🤬😤💢😠]/u.test(raw),
    joy: /[🥰😍❤️💛🥳😂🤣✨🌟💖🙌]/u.test(raw),
    anxious: /[😰😨😟😥😫😩]/u.test(raw),
  };
}

export function analyzeCustomerSentiment(rawInput: string): SentimentAnalysisResult {
  const norm = normalizeSentimentText(rawInput);
  const emoji = hasEmotionalEmoji(rawInput);
  if (!norm && !emoji.sad && !emoji.angry && !emoji.joy && !emoji.anxious) {
    return {
      sentiment: 'neutral',
      score: 0,
      confidence: 0.5,
      emotions: [],
      empathyResponse: null,
      empathyPrefix: null,
    };
  }

  // 1. User teasing or asking if Jeevy / Givy is upset at work
  if (
    /^(?:هل\s+)?(?:انت|هو انت|إنت|مالك)\s*(?:زعلان|متضايق|مخنوق|قرفان|مقهور|عصبي)/.test(norm) ||
    /(?:انت|هل انت)\s+زعلان/.test(norm) ||
    /زعلان\s+(?:في شغلك|فشغلك|من شغلك|ليه)/.test(norm)
  ) {
    return {
      sentiment: 'teasing_bot_mood',
      score: 0.25,
      confidence: 0.96,
      emotions: ['teasing', 'playful'],
      empathyResponse: ZALAN_NETWORK_REPLY,
      empathyPrefix: null,
    };
  }

  // 2. User soothing / reconciling with Jeevy
  if (/(?:ما تتضايقش|متتضايقش|اتضايق|اضبط نفسك|خلاص متتضايقش)/.test(norm)) {
    return {
      sentiment: 'soothing_bot',
      score: 0.45,
      confidence: 0.92,
      emotions: ['reconciling', 'warm'],
      empathyResponse: 'أيوه كده، أضبط نفسك، أنا مش فايق، قول يا صاحبي أنت عايز إيه 😂💛',
      empathyPrefix: null,
    };
  }
  if (/(?:ما تزعلش|متزعلش|ماتزعلش|حقك عليا|اسف يا جيفي|مش زعلان)/.test(norm)) {
    return {
      sentiment: 'soothing_bot',
      score: 0.5,
      confidence: 0.92,
      emotions: ['reconciling', 'warm'],
      empathyResponse:
        'يا عم خلاص بقى مش زعلان يا عم، ما توجعش دماغي بقى يلا، يلا يا حبيبي رد عليا 😂❤️',
      empathyPrefix: null,
    };
  }

  // 3. Frustration, exhaustion, boredom & annoyance (Arabic + Arabizi + English)
  const frustrationSignals = [
    'زهقان',
    'زهقت',
    'قرفان',
    'مخنوق',
    'تعبت',
    'تعبان',
    'هلكان',
    'مطحون',
    'ملل',
    'طالع عيني',
    'مش فاهم حاجة',
    'محتار اوي',
    'متردد',
    'تايه',
    'دماغي وجعتني',
    'السوق يخنق',
    'الاسعار نار',
    'مش عارف اعمل ايه',
    'مش طايق نفسي',
    'ta3ban',
    'zaha2an',
    'maknoo2',
    'medaya2',
    'frustrated',
    'annoyed',
    'fed up',
    'exhausted',
    'tired',
    'bored',
  ];
  const matchedFrustration = frustrationSignals.filter((s) => norm.includes(s));

  // 4. Sadness / heartbreak / loneliness (Arabic + Arabizi + English)
  const sadnessSignals = [
    'زعلان',
    'حزين',
    'مكتئب',
    'مقهور',
    'محبط',
    'متضايق',
    'هعيط',
    'بعيط',
    'محدش بيسال',
    'وحيد',
    'لوحدي',
    'قلبي مقبوض',
    'قلبي مكسور',
    'قلبي وجعني',
    'دموعي',
    'نفسيتي وحشة',
    'نفسيتي مش',
    'حظي وحش',
    'مفيش حد جنبي',
    'حاسس بالوحدة',
    'واحشني',
    'za3lan',
    'ze3elt',
    '7azeen',
    'sad',
    'depressed',
    'upset',
    'lonely',
    'heartbroken',
  ];
  const matchedSadness = sadnessSignals.filter((s) => norm.includes(s));

  // 5. Anxiety / worry / hesitation
  const anxietySignals = [
    'قلقان',
    'مضغوط',
    'خايف',
    'متوتر',
    'مرعوب',
    'مقلق',
    'خايف اتنصب',
    'خايف من الضريبة',
    'محتار جدا',
    'مش عارف اخد قرار',
    'worried',
    'anxious',
    'stressed',
    'nervous',
    'scared',
  ];
  const matchedAnxiety = anxietySignals.filter((s) => norm.includes(s));

  // 6. Anger / impatience
  const angerSignals = [
    'عصبي',
    'متعصب',
    'اتنرفزت',
    'نفذ صبري',
    'انجز',
    'مستعجل اوي',
    'رخم',
    'مستفز',
    'angry',
    'furious',
    'mad',
  ];
  const matchedAnger = angerSignals.filter((s) => norm.includes(s));

  // 7. Joy / praise / warmth / gratitude (Arabic + Arabizi + English)
  const joySignals = [
    'بحبك',
    'فرحان',
    'مبسوط',
    'دمك خفيف',
    'انت عسل',
    'انت جامد',
    'احلى مساعد',
    'احسن مساعد',
    'يا روحي',
    'يا قلبي',
    'ضحكتني',
    'نجحت',
    'الحمدلله',
    'الحمد لله',
    'عظيم',
    'تحفة',
    'تسلم يا',
    'ربنا يكرمك',
    'كلك ذوق',
    'فرحتني',
    'ba7ebak',
    'mabsot',
    '7abibi',
    'teslam',
    'happy',
    'awesome',
    'love you',
    'thank you',
    'you are great',
    'amazing',
  ];
  const matchedJoy = joySignals.filter((s) => norm.includes(s));

  const isPurelyShortOrConversational = norm.split(' ').filter(Boolean).length <= 8;

  if (
    matchedSadness.length > 0 ||
    (emoji.sad && isPurelyShortOrConversational && matchedAnger.length === 0)
  ) {
    return {
      sentiment: 'sad',
      score: -0.75,
      confidence: Math.min(0.96, 0.74 + matchedSadness.length * 0.08),
      emotions: ['sadness', ...matchedSadness],
      empathyPrefix: 'سلامة قلبك يا غالي من أي ضيقة أو زعل ❤️🫂 ',
      empathyResponse:
        'سلامة قلبك يا غالي من أي ضيقة أو زعل ❤️🫂 والله ما في حاجة في الدنيا تستاهل زعلك، ده حتى أنا ساعات بتضايق من الشبكة اللي بتفصل بس بضحك وبكمل! خد نفس عميق وروق بالك، وأنا هنا جنبك ندردش ونفرفش أو نساعدك في أي حاجة تفرّحك 🌈💛',
    };
  }

  if (matchedFrustration.length > 0) {
    return {
      sentiment: 'frustrated',
      score: -0.6,
      confidence: Math.min(0.94, 0.72 + matchedFrustration.length * 0.08),
      emotions: ['frustration', ...matchedFrustration],
      empathyPrefix: 'حاسس بيك والله يا صاحبي، روق بالك كده وكوباية شاي على رواق ☕❤️ ',
      empathyResponse:
        'حاسس بيك والله يا صاحبي، الدنيا ساعات والزحمة والشبكة بيجيبوا آخر الواحد 😅🫂 خد نفس كده وكوباية شاي على رواق، واحكيلي اللي مضايقك أو محيرك وأنا هبسطهولك بضحكة خفيفة وحل سريع ❤️☕',
    };
  }

  if (matchedAnxiety.length > 0 || (emoji.anxious && isPurelyShortOrConversational)) {
    return {
      sentiment: 'anxious',
      score: -0.5,
      confidence: Math.min(0.92, 0.7 + matchedAnxiety.length * 0.08),
      emotions: ['anxiety', ...matchedAnxiety],
      empathyPrefix: 'اطمن خالص يا غالي وماتشلش هم ❤️🛡️ ',
      empathyResponse:
        'اطمن خالص يا غالي وماتشلش هم ❤️🛡️ خطوة خطوة هنفك أي قلق أو حيرة؛ سواء موضوع ضريبة تليفوني أو اختيار موبايل أو أي استفسار عام، أنا معاك بالورقة والقلم والأرقام المؤكدة لحد ما تطمن 100% ✅💛',
    };
  }

  if (matchedAnger.length > 0 || (emoji.angry && isPurelyShortOrConversational)) {
    return {
      sentiment: 'angry',
      score: -0.65,
      confidence: Math.min(0.92, 0.7 + matchedAnger.length * 0.08),
      emotions: ['anger', ...matchedAnger],
      empathyPrefix: 'هدي أعصابك يا بطل وعيني ليك فوراً ⚡❤️ ',
      empathyResponse:
        'هدي أعصابك يا بطل وعيني ليك فوراً ⚡❤️ قولي طلبك في سطر واحد وأنا أخلصهولك في ثانية من غير أي تأخير أو لف ودوران!',
    };
  }

  if (matchedJoy.length > 0 || (emoji.joy && norm.split(' ').filter(Boolean).length <= 4)) {
    return {
      sentiment: 'joyful',
      score: 0.88,
      confidence: Math.min(0.96, 0.75 + matchedJoy.length * 0.08),
      emotions: ['joy', ...matchedJoy],
      empathyPrefix: 'ربنا يديم فرحتك يا غالي ويسعد قلبك دايماً 💛✨ ',
      empathyResponse:
        'يا عم قلبي الصغير لا يتحمل الكلام الحلو ده والله 😂❤️🥳 ربنا يسعد قلبك دايماً ويديم الابتسامة والرضا عليك يا غالي! 💛✨',
    };
  }

  return {
    sentiment: 'neutral',
    score: 0,
    confidence: 0.55,
    emotions: [],
    empathyResponse: null,
    empathyPrefix: null,
  };
}

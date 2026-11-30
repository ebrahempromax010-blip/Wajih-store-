import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PRODUCTS, DEFAULT_STORE_SETTINGS } from '../data/defaultCatalog';
import { DEFAULT_AI_KNOWLEDGE_BASE } from '../data/aiKnowledgeBase';
import { findBrandReleaseOrUpdateInfo, getAllBrandsUpdatesSummary } from '../data/brandUpdatesTracker';
import { analyzeCustomerSentiment } from './sentimentAnalyzer';
import {
  doesProductMatchAlert,
  matchAndFulfillStockAlerts,
  normalizeModelMatchKey,
  upsertGivyStockAlert,
} from './stockAlertsLogic';
import {
  detectMultiMeaningOrClarifyingQuery,
  extractUnavailableExternalModel,
  isBrandReleaseOrUpdateQuery,
  isProductDisplayRequested,
  processCustomerMessage,
} from './aiAssistant';
import {
  EGYPTIAN_100K_EXPECTED_COUNT,
  getEgyptian100kStats,
  searchEgyptian100kCorpus,
} from '../data/egyptian100kCorpus';
import { MAIN_DISCOVERY_OPTIONS, detectNeedsDiscoveryPrompt } from './needsDiscovery';
import {
  createEmptySessionMemory,
  resolveFollowUpWithMemory,
  updateMemoryFromTurn,
} from './conversationMemory';
import { createInitialModuleHealth, runSafeRecoverySequence } from './selfRecovery';
import { lookupScannedFallbackProduct, parseScannedProductJson } from './productScanner';
import type { Order, Product, StockAlertSubscription } from '../types/store';

const baseCtx = {
  products: DEFAULT_PRODUCTS,
  deletedProductsHistory: [],
  settings: DEFAULT_STORE_SETTINGS,
  knowledgeBase: DEFAULT_AI_KNOWLEDGE_BASE,
};

test('Strict product display suppression prevents unsolicited store product cards on general/emotional/update queries', () => {
  assert.equal(isProductDisplayRequested('هل أنت زعلان؟'), false);
  assert.equal(isProductDisplayRequested('يعني ايه معالج 3 نانومتر؟'), false);
  assert.equal(isProductDisplayRequested('آيفون 18 هينزل إمتى؟'), false);
  assert.equal(isProductDisplayRequested('تحديث One UI 8 أخبارهم إيه؟'), false);

  assert.equal(isProductDisplayRequested('سعر Samsung Galaxy S25 Ultra كام؟'), true);
  assert.equal(isProductDisplayRequested('عايز أشتري موبايل للألعاب في حدود 15000'), true);
  assert.equal(isProductDisplayRequested('قارن S25 Ultra و iPhone 16 Pro Max'), true);

  const emotionReply = processCustomerMessage('هل أنت زعلان؟', baseCtx);
  assert.equal(emotionReply.suggestedProducts, undefined);
  assert.equal(emotionReply.suppressStoreProducts, true);

  const releaseReply = processCustomerMessage('آيفون 18 هينزل إمتى؟', baseCtx);
  assert.equal(releaseReply.suggestedProducts, undefined);
  assert.equal(releaseReply.suppressStoreProducts, true);
  assert.equal(releaseReply.requiresLiveGeminiOrGrounding, true);
  assert.equal(releaseReply.intent, 'brand_release_update');
});

test('Multi-meaning & ambiguous queries respond with smart clarifying counter-questions and no unsolicited products', () => {
  assert.ok(detectMultiMeaningOrClarifyingQuery('أبل')?.includes('تقصد إيه'));
  assert.ok(detectMultiMeaningOrClarifyingQuery('نوت')?.includes('Redmi Note'));
  assert.ok(detectMultiMeaningOrClarifyingQuery('تحديث')?.includes('تحديث نظام التشغيل'));
  assert.ok(detectMultiMeaningOrClarifyingQuery('شاشة')?.includes('باغة ليزر'));
  assert.ok(detectMultiMeaningOrClarifyingQuery('أجيب موبايل إيه')?.includes('ميزانيتك'));

  const noteReply = processCustomerMessage('نوت', baseCtx);
  assert.equal(noteReply.intent, 'multi_meaning_clarification');
  assert.equal(noteReply.suppressStoreProducts, true);
  assert.equal(noteReply.suggestedProducts, undefined);
  assert.ok(noteReply.text.includes('Redmi Note'));
});

test('Brand release & OS updates tracker covers all major manufacturers', () => {
  assert.equal(isBrandReleaseOrUpdateQuery('Samsung Galaxy S27 هينزل امتى؟'), true);
  assert.equal(isBrandReleaseOrUpdateQuery('Xiaomi HyperOS 3 update'), true);
  assert.equal(isBrandReleaseOrUpdateQuery('OPPO Find X10 release date'), true);

  assert.equal(findBrandReleaseOrUpdateInfo('ابل')?.brand, 'Apple');
  assert.equal(findBrandReleaseOrUpdateInfo('سامسونج')?.brand, 'Samsung');
  assert.equal(findBrandReleaseOrUpdateInfo('ريدمي')?.brand, 'Xiaomi / Redmi / POCO');
  assert.equal(findBrandReleaseOrUpdateInfo('رينو')?.brand, 'OPPO');
  assert.equal(findBrandReleaseOrUpdateInfo('فيفو')?.brand, 'Vivo');
  assert.ok(findBrandReleaseOrUpdateInfo('بيكسل')?.brand.includes('Google Pixel'));

  const summary = getAllBrandsUpdatesSummary();
  assert.ok(summary.includes('Apple') && summary.includes('Samsung') && summary.includes('Vivo'));
});

test('Unavailable product external lookup, auto-subscription, and restock notification matching work end-to-end', () => {
  const unavailableVivo = extractUnavailableExternalModel('مواصفات وسعر vivo X300 Pro', DEFAULT_PRODUCTS, []);
  assert.equal(unavailableVivo?.modelName, 'vivo X300 Pro');
  assert.equal(unavailableVivo?.reason, 'unlisted_external');

  const unavailablePixel = extractUnavailableExternalModel('مواصفات وسعر Pixel 11 Pro', DEFAULT_PRODUCTS, []);
  assert.ok(unavailablePixel?.modelName.includes('Pixel 11 Pro'));

  const givyUnavailableReply = processCustomerMessage('vivo X300 Pro', baseCtx);
  assert.equal(givyUnavailableReply.intent, 'unavailable_external_lookup');
  assert.equal(givyUnavailableReply.unavailableRequestedModel, 'vivo X300 Pro');
  assert.equal(givyUnavailableReply.suppressStoreProducts, true);
  assert.ok(givyUnavailableReply.text.includes('هبعتلك إشعار'));

  // Subscribe twice in same session should deduplicate, adding phone on second call
  const sub1 = upsertGivyStockAlert({
    modelTitle: 'Pixel 11 Pro',
    sessionId: 'sess-123',
    stockAlerts: [],
  });
  assert.equal(sub1.alreadyExisted, false);
  assert.equal(sub1.nextAlerts.length, 1);
  assert.equal(sub1.alert.source, 'givy_chat');

  const sub2 = upsertGivyStockAlert({
    modelTitle: 'بيكسل 11 برو',
    sessionId: 'sess-123',
    stockAlerts: sub1.nextAlerts,
    phone: '01099988877',
  });
  assert.equal(sub2.alreadyExisted, true);
  assert.equal(sub2.nextAlerts.length, 1);
  assert.equal(sub2.alert.phone, '01099988877');

  // Matching engine ignores unrelated models and fulfills exact model when restocked
  const unrelatedProduct: Product = {
    ...DEFAULT_PRODUCTS[0],
    id: 'prod-unrelated',
    name: 'Samsung Galaxy A56 5G',
    nameEn: 'Samsung Galaxy A56 5G',
    inStock: true,
  };
  assert.equal(doesProductMatchAlert(unrelatedProduct, sub2.alert), false);

  const restockedPixel: Product = {
    ...DEFAULT_PRODUCTS[0],
    id: 'prod-pixel-11-pro',
    name: 'Google Pixel 11 Pro 256GB',
    nameEn: 'Google Pixel 11 Pro 256GB',
    brand: 'Xiaomi',
    price: 58000,
    inStock: true,
  };
  assert.equal(normalizeModelMatchKey('بيكسل 11 برو'), 'pixel 11 pro');
  assert.equal(doesProductMatchAlert(restockedPixel, sub2.alert), true);

  const fulfilledResult = matchAndFulfillStockAlerts(restockedPixel, sub2.nextAlerts, '2026-11-29T12:00:00Z');
  assert.equal(fulfilledResult.newlyFulfilled.length, 1);
  assert.equal(fulfilledResult.newlyFulfilled[0].fulfilled, true);
  assert.equal(fulfilledResult.newlyFulfilled[0].fulfilledProductName, 'Google Pixel 11 Pro 256GB');

  // Second pass must NOT re-fire already fulfilled alerts
  const secondPass = matchAndFulfillStockAlerts(restockedPixel, fulfilledResult.nextAlerts);
  assert.equal(secondPass.newlyFulfilled.length, 0);
});

test('Sentiment analyzer supports Arabizi, emoji-only messages, and loving empathy prefixes', () => {
  const arabiziSad = analyzeCustomerSentiment('ana za3lan we ta3ban awy elnaharda');
  assert.equal(arabiziSad.sentiment, 'sad');
  assert.ok(arabiziSad.empathyResponse && arabiziSad.empathyPrefix);

  const arabiziJoy = analyzeCustomerSentiment('ana mabsot awy we ba7ebak ya givy');
  assert.equal(arabiziJoy.sentiment, 'joyful');
  assert.ok(arabiziJoy.empathyResponse);

  const emojiCry = analyzeCustomerSentiment('😭😭💔');
  assert.equal(emojiCry.sentiment, 'sad');
  assert.ok(emojiCry.empathyResponse);

  const emojiLove = analyzeCustomerSentiment('❤️❤️🔥');
  assert.equal(emojiLove.sentiment, 'joyful');
  assert.ok(emojiLove.empathyResponse);
});

test('Live cart inquiry and WG-/WM- tracking code order tracking work with app state', () => {
  const sampleOrder: Order = {
    id: 'ord-1',
    trackingCode: 'WM-8842',
    customerName: 'أحمد',
    phone: '01000000000',
    governorate: 'القاهرة',
    address: 'مدينة نصر',
    items: [
      {
        productId: DEFAULT_PRODUCTS[0].id,
        name: DEFAULT_PRODUCTS[0].name,
        price: DEFAULT_PRODUCTS[0].price,
        quantity: 1,
      },
    ],
    total: DEFAULT_PRODUCTS[0].price + 85,
    status: 'shipped',
    createdAt: '2026-11-29T10:00:00Z',
  };

  const trackHit = processCustomerMessage('حالة الطلب WM-8842 إيه؟', {
    ...baseCtx,
    orders: [sampleOrder],
  });
  assert.equal(trackHit.intent, 'order_tracking');
  assert.equal(trackHit.suppressStoreProducts, true);
  assert.ok(trackHit.text.includes('WM-8842'));
  assert.ok(trackHit.text.includes('تم الشحن'));

  const cartHit = processCustomerMessage('السلة فيها إيه دلوقتي؟', {
    ...baseCtx,
    cartItems: [{ product: DEFAULT_PRODUCTS[0], quantity: 2 }],
  });
  assert.equal(cartHit.intent, 'cart_inquiry');
  assert.equal(cartHit.suppressStoreProducts, true);
  assert.ok(cartHit.text.includes(DEFAULT_PRODUCTS[0].name));
  assert.ok(cartHit.text.includes('×2'));
});

test('100,000+ Egyptian dialect Q&A corpus initializes fast and searches accurately across domains and typos', () => {
  assert.ok(
    EGYPTIAN_100K_EXPECTED_COUNT >= 100_000,
    `Expected >= 100,000 Egyptian Q&As, got ${EGYPTIAN_100K_EXPECTED_COUNT}`
  );
  const stats = getEgyptian100kStats();
  assert.ok(stats.totalRecords >= 100_000);
  assert.ok(stats.uniqueTokens >= 1000);

  const t0 = Date.now();
  const workHits = searchEgyptian100kCorpus('عايز موبايل للشغل الإكسيل في حدود 20 ألف', 3);
  const editingHits = searchEgyptian100kCorpus('أحسن تليفون للمنتاج وتصوير الريلز تيك توك', 3);
  const progHits = searchEgyptian100kCorpus('تعلم بايثون والذكاء الاصطناعي للمبتدئ', 3);
  const elapsed = Date.now() - t0;

  assert.ok(workHits.length > 0 && workHits[0].record.domain === 'work');
  assert.ok(editingHits.length > 0 && editingHits[0].record.domain === 'editing');
  assert.ok(progHits.length > 0 && progHits[0].record.domain === 'programming');
  assert.ok(elapsed < 100, `Expected <100ms for 3 searches across 106k records, got ${elapsed}ms`);
});

test('Interactive Needs Discovery guides customers step-by-step from broad inquiry to domain and tailored catalog picks', () => {
  const openStep = processCustomerMessage('عايز أشتري موبايل ومحتار', baseCtx);
  assert.equal(openStep.intent, 'clarification_needed');
  assert.equal(openStep.suppressStoreProducts, true);
  assert.ok((openStep.interactiveOptions?.length || 0) >= 6);
  assert.deepEqual(openStep.interactiveOptions, MAIN_DISCOVERY_OPTIONS);
  assert.ok(openStep.text.includes('عايزه لإيه بالظبط'));

  const domainStep = processCustomerMessage('عايز حاجة للمنتاج', baseCtx);
  assert.equal(domainStep.intent, 'clarification_needed');
  assert.equal(domainStep.needsDiscoveryDomain, 'editing');
  assert.equal(domainStep.suppressStoreProducts, true);
  assert.ok((domainStep.interactiveOptions?.length || 0) >= 3);

  let mem = createEmptySessionMemory('usr_discovery');
  mem = updateMemoryFromTurn(mem, '💻 للبرمجة والتقنية');
  assert.equal(mem.preferredUsageDomain, 'programming');
  const followUp = resolveFollowUpWithMemory('💰 ميزانية 15,000 – 30,000 ج.م', mem);
  assert.ok(followUp.enrichedQuery.includes('للبرمجة'));

  const recStep = processCustomerMessage(followUp.enrichedQuery, baseCtx);
  assert.equal(recStep.intent, 'phone_recommendation');
  assert.equal(recStep.suppressStoreProducts, false);
  assert.ok((recStep.suggestedProducts?.length || 0) > 0);

  assert.ok(detectNeedsDiscoveryPrompt('عايز موبايل', DEFAULT_PRODUCTS)?.interactiveOptions?.length);
});

test('Admin QR/Barcode product scanner parses Gemini JSON and falls back cleanly for retail barcodes & models', () => {
  const parsed = parseScannedProductJson(
    '```json\n{"name":"Samsung Galaxy S25 Ultra","brand":"Samsung","model":"SM-S938B","colors":["Titanium Black","Titanium Gray"],"ram":"12GB","storage":"256GB","processor":"Snapdragon 8 Elite","display":"6.9 inch QHD+ 120Hz","camera":"200MP","battery":"5000mAh"}\n```',
    'gemini',
    '8806095891234'
  );
  assert.ok(parsed);
  assert.equal(parsed?.brand, 'Samsung');
  assert.equal(parsed?.model, 'SM-S938B');
  assert.deepEqual(parsed?.colors, ['Titanium Black', 'Titanium Gray']);
  assert.equal(parsed?.barcode, '8806095891234');

  const knownEan = lookupScannedFallbackProduct({ code: '8806095891234' });
  assert.ok(knownEan);
  assert.equal(knownEan?.brand, 'Samsung');
  assert.ok(knownEan?.colors.length);

  const modelLookup = lookupScannedFallbackProduct({ modelQuery: 'iPhone 16 Pro Max' });
  assert.ok(modelLookup);
  assert.equal(modelLookup?.brand, 'Apple');
});

test('No user-facing message contains "ضغط مؤقت" or "ضغط على البحث" or "بطء مؤقت"', async () => {
  const health = createInitialModuleHealth();
  const recovery = await runSafeRecoverySequence({
    moduleId: 'gemini_api',
    userPrompt: 'المساعد مش بيرد',
    currentHealth: health,
    isOnline: true,
    catalogCount: DEFAULT_PRODUCTS.length,
    kbCount: 106260,
  });
  assert.equal(/ضغط مؤقت|ضغط على|بطء مؤقت/.test(recovery.userMessageAr), false);

  const sampleQueries = [
    'عايز موبايل',
    'عايز حاجة للبرمجة',
    'iPhone 18 هينزل إمتى؟',
    'vivo X300 Pro',
    'هل أنت زعلان؟',
  ];
  for (const q of sampleQueries) {
    const res = processCustomerMessage(q, baseCtx);
    assert.equal(/ضغط مؤقت|ضغط على|بطء مؤقت/.test(res.text), false, `Found banned phrase in reply for ${q}`);
  }
});

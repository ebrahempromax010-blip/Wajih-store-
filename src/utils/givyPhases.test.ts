import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PRODUCTS } from '../data/defaultCatalog';
import { GIVY_CATEGORY_QUOTAS, type GivyKnowledgeCategory } from '../types/givy';
import { analyzeCustomerSentiment, ZALAN_NETWORK_REPLY } from './sentimentAnalyzer';
import {
  buildInternalVsExternalPriceReply,
  buildPhoneComparisonReply,
  detectAmbiguousPhoneQuery,
  resolvePhoneEntities,
} from './phoneIntelligence';
import {
  createInitialModuleHealth,
  detectAppProblemModule,
  evaluateCircuitBreaker,
  recordModuleFailure,
  runSafeRecoverySequence,
  sanitizeIncidentText,
} from './selfRecovery';
import {
  createEmptySessionMemory,
  resolveFollowUpWithMemory,
  updateMemoryFromTurn,
} from './conversationMemory';
import { GivyHybridRetriever } from '../server/hybridRetriever';

test('Sentiment analyzer detects sadness, frustration, joy, and zalan banter accurately', () => {
  const zalan = analyzeCustomerSentiment('هل أنت زعلان؟');
  assert.equal(zalan.sentiment, 'teasing_bot_mood');
  assert.equal(zalan.empathyResponse, ZALAN_NETWORK_REPLY);

  const sad = analyzeCustomerSentiment('أنا حزين وقلبي مقبوض النهاردة');
  assert.equal(sad.sentiment, 'sad');
  assert.ok(sad.score < 0 && sad.empathyResponse);

  const frustrated = analyzeCustomerSentiment('زهقت وطالع عيني والأسعار تخنق');
  assert.equal(frustrated.sentiment, 'frustrated');
  assert.ok(frustrated.empathyResponse);

  const joy = analyzeCustomerSentiment('يا عم دمك خفيف أوي والله بحبك');
  assert.equal(joy.sentiment, 'joyful');
  assert.ok(joy.score > 0);
});

test('Phone Intelligence resolves Egyptian abbreviations, detects ambiguity, compares phones, and strictly separates internal vs external prices', () => {
  // Abbreviations
  assert.equal(resolvePhoneEntities('ايه اخبار S26U؟')[0]?.modelName, 'Samsung Galaxy S26 Ultra');
  assert.equal(resolvePhoneEntities('سعر 17PM كام؟')[0]?.modelName, 'iPhone 17 Pro Max');
  assert.equal(resolvePhoneEntities('مواصفات فيفو اكس 300 برو')[0]?.modelName, 'vivo X300 Pro');

  // Ambiguous queries ask concise clarification
  assert.ok(detectAmbiguousPhoneQuery('عايز الترا')?.includes('S26 Ultra'));
  assert.ok(detectAmbiguousPhoneQuery('ايفون برو')?.includes('Pro Max'));

  // Internal vs External strict separation + strict variant matching
  const s25Price = buildInternalVsExternalPriceReply('سعر Samsung Galaxy S25 Ultra', DEFAULT_PRODUCTS);
  assert.ok(s25Price);
  assert.equal(s25Price.priceReferences[0].sourceKind, 'internal_official');

  const x300Price = buildInternalVsExternalPriceReply('سعر vivo X300 Pro', DEFAULT_PRODUCTS);
  assert.ok(x300Price);
  assert.equal(x300Price.priceReferences[0].sourceKind, 'external_reference');
  assert.ok(x300Price.reply.includes('سعر استرشادي خارجي'));
  assert.ok(x300Price.reply.includes('G Store'));

  // Multi-axis comparison
  const cmp = buildPhoneComparisonReply('قارن S25 Ultra و iPhone 16 Pro Max', DEFAULT_PRODUCTS);
  assert.ok(cmp);
  assert.ok(cmp.reply.includes('الشاشة') && cmp.reply.includes('المعالج') && cmp.reply.includes('الكاميرا'));
});

test('Self-Recovery monitors 12 modules, detects Arabic problem reports, enforces circuit breaker, and redacts sensitive fields', async () => {
  const health = createInitialModuleHealth();
  assert.equal(Object.keys(health).length, 12);

  assert.equal(detectAppProblemModule('البحث مش شغال عندي'), 'search_engine');
  assert.equal(detectAppProblemModule('التسوق واقف والطلب مش بيتبعت'), 'shopping_cart');
  assert.equal(detectAppProblemModule('الأسعار مش بتظهر'), 'price_lookup');
  assert.equal(detectAppProblemModule('الصور مش بتفتح'), 'media_loader');

  // Redaction of sensitive tokens/PINs/phones
  const sanitized = sanitizeIncidentText('PIN 5263495234 phone 01012345678 key AIzaSyATtGEGdRrCz0ElJHOrAwOxEE5');
  assert.equal(sanitized.includes('5263495234'), false);
  assert.equal(sanitized.includes('01012345678'), false);
  assert.equal(sanitized.includes('AIzaSy'), false);

  // Circuit breaker trips after 3 consecutive failures (preventing infinite retry loops)
  let mod = health.gemini_api;
  const now = Date.now();
  mod = recordModuleFailure(mod, 'ERR1', now, 60_000);
  mod = recordModuleFailure(mod, 'ERR2', now, 60_000);
  mod = recordModuleFailure(mod, 'ERR3', now, 60_000);
  assert.equal(mod.circuitBreaker, 'OPEN');
  const cbCheck = evaluateCircuitBreaker(mod, now + 1000);
  assert.equal(cbCheck.allowAttempt, false);

  const outcome = await runSafeRecoverySequence({
    moduleId: 'search_engine',
    userPrompt: 'البحث مش شغال',
    currentHealth: health,
    isOnline: true,
    catalogCount: DEFAULT_PRODUCTS.length,
    kbCount: 1888,
    probeBackend: async () => ({ ok: true, latencyMs: 12 }),
    resyncCloud: async () => ({ ok: true }),
  });
  assert.equal(outcome.finalStatus, 'HEALTHY');
  assert.ok(outcome.stepsExecuted.includes('network_online_confirmed'));
});

test('Isolated conversation memory tracks turns and resolves follow-up pronouns without leaking sessions', () => {
  let memA = createEmptySessionMemory('usr_A');
  const memB = createEmptySessionMemory('usr_B');
  memA = updateMemoryFromTurn(memA, 'ايه رايك في S26U؟');
  assert.equal(memA.recentModels[0], 'Samsung Galaxy S26 Ultra');
  assert.equal(memB.recentModels.length, 0);

  const followUp = resolveFollowUpWithMemory('طب كاميرته وبطاريته إيه؟', memA);
  assert.equal(followUp.usedModel, 'Samsung Galaxy S26 Ultra');
  assert.ok(followUp.enrichedQuery.includes('Samsung Galaxy S26 Ultra'));
});

test('Phase 3 Hybrid Retriever loads 10,550+ verified records across all 18 category quotas, searches fast, and enforces review workflow', () => {
  const retriever = new GivyHybridRetriever();
  const stats = retriever.getStats();

  assert.equal(stats.validationPassed, true);
  assert.ok(stats.totalRecords >= 10000, `Expected >=10000 records, got ${stats.totalRecords}`);
  assert.equal(stats.totalBatches, 53);

  for (const [cat, expected] of Object.entries(GIVY_CATEGORY_QUOTAS)) {
    assert.equal(
      stats.categoryCounts[cat as GivyKnowledgeCategory],
      expected,
      `Category quota mismatch for ${cat}`
    );
  }

  const t0 = Date.now();
  const hits = retriever.search('مقارنة Samsung Galaxy S25 Ultra كاميرا', { limit: 5 });
  const elapsed = Date.now() - t0;
  assert.ok(hits.length > 0, 'Expected hybrid hits for Samsung Galaxy S25 Ultra');
  assert.ok(elapsed < 150, `Expected fast hybrid search (<150ms), took ${elapsed}ms`);

  // Review workflow: rejecting top hit hides it from live search until re-approved
  const targetId = hits[0].record.id;
  retriever.updateReviewStatus(targetId, 'REJECTED');
  const afterReject = retriever.search('مقارنة Samsung Galaxy S25 Ultra كاميرا', { limit: 10 });
  assert.equal(
    afterReject.some((h) => h.record.id === targetId),
    false
  );
  retriever.updateReviewStatus(targetId, 'APPROVED');

  // Atomic checkpointed index rebuild
  const rebuild = retriever.rebuildIndexSafely();
  assert.equal(rebuild.totalDocs, stats.totalRecords);
  assert.ok(rebuild.version >= 2);
});

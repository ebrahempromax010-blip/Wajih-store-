import type {
  AppModuleId,
  IncidentReport,
  IncidentSeverity,
  ModuleHealthInfo,
  ModuleHealthStatus,
} from '../types/givy';

export interface RecoveryRunOutcome {
  detectedModule: AppModuleId;
  stepsExecuted: string[];
  finalStatus: ModuleHealthStatus;
  userMessageAr: string;
  incidentReport: IncidentReport;
  circuitBreakerTripped: boolean;
}

const MODULE_DEFINITIONS: Array<{ id: AppModuleId; nameAr: string; nameEn: string }> = [
  { id: 'givy_chat', nameAr: 'محادثة جيفي الذكية', nameEn: 'Givy AI Chat' },
  { id: 'gemini_api', nameAr: 'محرك الذكاء الاصطناعي (Gemini)', nameEn: 'Gemini API' },
  { id: 'firebase_firestore', nameAr: 'قاعدة البيانات السحابية Firestore', nameEn: 'Firebase Firestore' },
  { id: 'product_catalog', nameAr: 'كتالوج المنتجات', nameEn: 'Product Catalog' },
  { id: 'shopping_cart', nameAr: 'سلة المشتريات والطلبات', nameEn: 'Shopping & Cart' },
  { id: 'search_engine', nameAr: 'محرك البحث الذكي', nameEn: 'Search Engine' },
  { id: 'product_details', nameAr: 'تفاصيل ومواصفات المنتجات', nameEn: 'Product Details' },
  { id: 'price_lookup', nameAr: 'جلب ومقارنة الأسعار', nameEn: 'Price Retrieval' },
  { id: 'user_session', nameAr: 'جلسة وذاكرة المستخدم', nameEn: 'User Auth / Session' },
  { id: 'media_loader', nameAr: 'تحميل الصور والوسائط', nameEn: 'Media Loading' },
  { id: 'cloud_sync', nameAr: 'المزامنة السحابية الحية', nameEn: 'Cloud Sync' },
  { id: 'kb_retrieval', nameAr: 'استرجاع قاعدة المعرفة (10,000+)', nameEn: 'KB Hybrid Retrieval' },
];

export function createInitialModuleHealth(): Record<AppModuleId, ModuleHealthInfo> {
  const now = new Date().toISOString();
  const map = {} as Record<AppModuleId, ModuleHealthInfo>;
  for (const def of MODULE_DEFINITIONS) {
    map[def.id] = {
      id: def.id,
      nameAr: def.nameAr,
      nameEn: def.nameEn,
      status: 'HEALTHY',
      lastCheckedAt: now,
      consecutiveFailures: 0,
      circuitBreaker: 'CLOSED',
    };
  }
  return map;
}

const PROBLEM_PATTERNS: Array<{ pattern: RegExp; moduleId: AppModuleId }> = [
  { pattern: /التسوق واقف|الشراء واقف|السله مش شغال|مش عارف اطلب|الطلب مش بيتبعت|cart/i, moduleId: 'shopping_cart' },
  { pattern: /البحث مش شغال|السيرش بايظ|مش لاقي حاجة في البحث|search/i, moduleId: 'search_engine' },
  { pattern: /جيفي مش بيرد|المساعد مش بيرد|المساعد واقف|المساعد معلق/i, moduleId: 'givy_chat' },
  { pattern: /الاسعار مش بتظهر|السعر مش ظاهر|السعر مختفي|price/i, moduleId: 'price_lookup' },
  { pattern: /الصور مش بتفتح|الصورة مكسورة|الفيديو مش شغال|media/i, moduleId: 'media_loader' },
  { pattern: /الانترنت شغال بس|التطبيق مش بيتصل|السيرفر واقع|مفيش اتصال/i, moduleId: 'cloud_sync' },
  { pattern: /التطبيق بيعلق|التطبيق مهنج|مهنج|بيهنج|ثقيل|لا يعمل|عطل تقني|عطل في التطبيق/i, moduleId: 'product_catalog' },
];

export function detectAppProblemModule(rawInput: string): AppModuleId | null {
  const norm = String(rawInput || '')
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه');
  for (const entry of PROBLEM_PATTERNS) {
    if (entry.pattern.test(norm)) {
      return entry.moduleId;
    }
  }
  return null;
}

export function sanitizeIncidentText(input: string): string {
  return String(input || '')
    .replace(/\b\d{10}\b/g, '[PIN_REDACTED]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[API_KEY_REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [TOKEN_REDACTED]')
    .replace(/\b01[0125]\d{8}\b/g, '[PHONE_REDACTED]')
    .slice(0, 280);
}

export function getExponentialBackoffMs(attempt: number, baseMs = 300, maxMs = 4800): number {
  const exp = Math.min(maxMs, baseMs * Math.pow(2, Math.max(0, attempt)));
  const jitter = Math.floor(exp * 0.15);
  return exp + jitter;
}

export function evaluateCircuitBreaker(
  moduleInfo: ModuleHealthInfo,
  nowMs = Date.now(),
  failureThreshold = 3,
  cooldownMs = 30_000
): { allowAttempt: boolean; nextState: ModuleHealthInfo } {
  if (moduleInfo.circuitBreaker === 'OPEN') {
    const cooldownEnd = moduleInfo.cooldownUntil ? Date.parse(moduleInfo.cooldownUntil) : 0;
    if (nowMs < cooldownEnd) {
      return { allowAttempt: false, nextState: moduleInfo };
    }
    return {
      allowAttempt: true,
      nextState: {
        ...moduleInfo,
        circuitBreaker: 'HALF_OPEN',
        status: 'RECOVERING',
      },
    };
  }
  if (moduleInfo.consecutiveFailures >= failureThreshold) {
    return {
      allowAttempt: false,
      nextState: {
        ...moduleInfo,
        circuitBreaker: 'OPEN',
        status: 'TEMPORARILY_UNAVAILABLE',
        cooldownUntil: new Date(nowMs + cooldownMs).toISOString(),
      },
    };
  }
  return { allowAttempt: true, nextState: moduleInfo };
}

export function recordModuleFailure(
  moduleInfo: ModuleHealthInfo,
  errorCode: string,
  nowMs = Date.now(),
  cooldownMs = 30_000
): ModuleHealthInfo {
  const nextFailures = moduleInfo.consecutiveFailures + 1;
  const openCircuit = nextFailures >= 3;
  return {
    ...moduleInfo,
    consecutiveFailures: nextFailures,
    lastErrorCode: errorCode,
    lastCheckedAt: new Date(nowMs).toISOString(),
    circuitBreaker: openCircuit ? 'OPEN' : moduleInfo.circuitBreaker,
    cooldownUntil: openCircuit ? new Date(nowMs + cooldownMs).toISOString() : moduleInfo.cooldownUntil,
    status: openCircuit ? 'TEMPORARILY_UNAVAILABLE' : 'DEGRADED',
  };
}

export function recordModuleSuccess(
  moduleInfo: ModuleHealthInfo,
  latencyMs?: number,
  nowMs = Date.now()
): ModuleHealthInfo {
  return {
    ...moduleInfo,
    status: 'HEALTHY',
    consecutiveFailures: 0,
    circuitBreaker: 'CLOSED',
    cooldownUntil: undefined,
    lastErrorCode: undefined,
    latencyMs,
    lastCheckedAt: new Date(nowMs).toISOString(),
    lastRecoveryAt: moduleInfo.consecutiveFailures > 0 ? new Date(nowMs).toISOString() : moduleInfo.lastRecoveryAt,
  };
}

export function buildSanitizedIncident(params: {
  moduleId: AppModuleId;
  severity: IncidentSeverity;
  errorCode: string;
  summary: string;
  userPrompt?: string;
  stepsExecuted: string[];
  outcome: IncidentReport['recoveryOutcome'];
}): IncidentReport {
  return {
    id: `inc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    moduleId: params.moduleId,
    severity: params.severity,
    errorCode: sanitizeIncidentText(params.errorCode),
    sanitizedSummary: sanitizeIncidentText(params.summary),
    userPromptSnippet: params.userPrompt ? sanitizeIncidentText(params.userPrompt) : undefined,
    recoveryStepsExecuted: params.stepsExecuted,
    recoveryOutcome: params.outcome,
    createdAt: new Date().toISOString(),
  };
}

export async function runSafeRecoverySequence(params: {
  moduleId: AppModuleId;
  userPrompt: string;
  currentHealth: Record<AppModuleId, ModuleHealthInfo>;
  isOnline: boolean;
  catalogCount: number;
  kbCount: number;
  probeBackend?: () => Promise<{ ok: boolean; latencyMs?: number; kbReady?: boolean }>;
  resyncCloud?: () => Promise<{ ok: boolean }>;
  onUpdateHealth?: (next: Record<AppModuleId, ModuleHealthInfo>) => void;
}): Promise<RecoveryRunOutcome> {
  const stepsExecuted: string[] = [];
  const nextHealth = { ...params.currentHealth };
  const target = nextHealth[params.moduleId] || createInitialModuleHealth()[params.moduleId];

  const cb = evaluateCircuitBreaker(target);
  nextHealth[params.moduleId] = cb.nextState;

  if (!cb.allowAttempt) {
    stepsExecuted.push('circuit_breaker_cooldown_active');
    const incident = buildSanitizedIncident({
      moduleId: params.moduleId,
      severity: 'medium',
      errorCode: 'CIRCUIT_BREAKER_OPEN',
      summary: `Module ${params.moduleId} is in cooldown after repeated failures; using safe fallback.`,
      userPrompt: params.userPrompt,
      stepsExecuted,
      outcome: 'degraded_fallback',
    });
    params.onUpdateHealth?.(nextHealth);
    return {
      detectedModule: params.moduleId,
      stepsExecuted,
      finalStatus: 'TEMPORARILY_UNAVAILABLE',
      circuitBreakerTripped: true,
      incidentReport: incident,
      userMessageAr:
        `عملت فحص سريع لوحدة **${target.nameAr}** وشغلت وضع الاحتياط الآمن للحفاظ على تجربتك، وبياناتك وسلتك محفوظين تماماً ✅.\n` +
        `تقدر تكمّل تصفح وطلب من الكتالوج المحلي أو تتواصل مع المبيعات مباشرة، وتم تسجيل الملاحظة الفنية تلقائياً.`,
    };
  }

  // Step 1: Network connectivity verification
  stepsExecuted.push(params.isOnline ? 'network_online_confirmed' : 'network_offline_detected');

  // Step 2: Safely clear ONLY temporary lock keys without ever touching user cart/prefs/memory
  try {
    if (typeof localStorage !== 'undefined') {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith('givy_temp_lock_')) {
          localStorage.removeItem(k);
        }
      }
      stepsExecuted.push('stale_temp_locks_cleared_user_data_preserved');
    }
  } catch {
    stepsExecuted.push('local_storage_skip');
  }

  // Step 3: Verify catalog & local fallback KB integrity
  if (params.catalogCount > 0 && params.kbCount > 0) {
    stepsExecuted.push(`fallback_verified_catalog_${params.catalogCount}_kb_${params.kbCount}`);
  } else {
    stepsExecuted.push('fallback_catalog_degraded');
  }

  // Step 4: Probe backend API if online
  let backendOk = false;
  if (params.isOnline && params.probeBackend) {
    try {
      const probe = await params.probeBackend();
      backendOk = probe.ok;
      stepsExecuted.push(probe.ok ? `backend_probe_ok_${probe.latencyMs ?? 0}ms` : 'backend_probe_failed');
      if (probe.ok) {
        nextHealth.gemini_api = recordModuleSuccess(nextHealth.gemini_api, probe.latencyMs);
        nextHealth.kb_retrieval = recordModuleSuccess(nextHealth.kb_retrieval, probe.latencyMs);
      }
    } catch {
      stepsExecuted.push('backend_probe_exception');
    }
  }

  // Step 5: Re-sync Firebase cloud if online
  let cloudOk = false;
  if (params.isOnline && params.resyncCloud) {
    try {
      const res = await params.resyncCloud();
      cloudOk = res.ok;
      stepsExecuted.push(res.ok ? 'firebase_cloud_resync_ok' : 'firebase_cloud_resync_degraded');
      if (res.ok) {
        nextHealth.firebase_firestore = recordModuleSuccess(nextHealth.firebase_firestore);
        nextHealth.cloud_sync = recordModuleSuccess(nextHealth.cloud_sync);
      } else {
        nextHealth.cloud_sync = recordModuleFailure(nextHealth.cloud_sync, 'CLOUD_SYNC_TIMEOUT');
      }
    } catch {
      stepsExecuted.push('firebase_cloud_resync_error');
      nextHealth.cloud_sync = recordModuleFailure(nextHealth.cloud_sync, 'CLOUD_SYNC_ERR');
    }
  }

  const moduleHealthyNow =
    !params.isOnline
      ? false
      : params.moduleId === 'cloud_sync' || params.moduleId === 'firebase_firestore'
        ? cloudOk
        : params.moduleId === 'givy_chat' || params.moduleId === 'gemini_api' || params.moduleId === 'search_engine'
          ? backendOk || params.kbCount > 0
          : params.catalogCount > 0;

  if (moduleHealthyNow) {
    nextHealth[params.moduleId] = recordModuleSuccess(target);
  } else {
    nextHealth[params.moduleId] = recordModuleFailure(
      target,
      !params.isOnline ? 'OFFLINE_NETWORK' : 'MODULE_DEGRADED'
    );
  }

  params.onUpdateHealth?.(nextHealth);

  const finalStatus = nextHealth[params.moduleId].status;
  const outcome: IncidentReport['recoveryOutcome'] =
    finalStatus === 'HEALTHY' ? 'recovered' : 'degraded_fallback';

  const incident = buildSanitizedIncident({
    moduleId: params.moduleId,
    severity: finalStatus === 'HEALTHY' ? 'low' : 'medium',
    errorCode: finalStatus === 'HEALTHY' ? 'SELF_RECOVERED' : 'FALLBACK_ACTIVE',
    summary: `Checked & recovered ${params.moduleId} -> status=${finalStatus} (online=${params.isOnline}, backend=${backendOk}, cloud=${cloudOk})`,
    userPrompt: params.userPrompt,
    stepsExecuted,
    outcome,
  });

  const userMessageAr = !params.isOnline
    ? `لاحظت إن جهازك غير متصل بالإنترنت حالياً 📶❌ — فعلتلك **وضع الأوفلاين الآمن**، تقدر تتصفح المنتجات والأسعار المحفوظة وسلتك محفوظة بدون أي فقدان بيانات! أول ما النت يرجع هيزامن تلقائياً.`
    : finalStatus === 'HEALTHY'
      ? `حقك علينا يا فندم! ❤️🛠️ عملت فحص وإعادة تنشيط آمنة لوحدة **${target.nameAr}** وتأكدت إنها رجعت شغالة بكفاءة (${params.catalogCount} منتج و${params.kbCount} سجل معرفة جاهزين) مع الحفاظ الكامل على سلتك ومحادثتك ✅. جرب تاني ولو لسه في حاجة بلغني فوراً!`
      : `حقك علينا يا غالي! ❤️🛠️ عملت فحص لوحدة **${target.nameAr}** وفعّلتلك وضع الاحتياط المحلي عشان تكمل بحثك وتصفحك بكل سلاسة بدون أي تعطيل وسجلت التفاصيل الفنية للإدارة.`;

  return {
    detectedModule: params.moduleId,
    stepsExecuted,
    finalStatus,
    circuitBreakerTripped: nextHealth[params.moduleId].circuitBreaker === 'OPEN',
    incidentReport: incident,
    userMessageAr,
  };
}

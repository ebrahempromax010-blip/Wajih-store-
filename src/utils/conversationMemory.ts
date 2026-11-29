import type { ChatMessage } from '../types/store';
import type { MemoryBackupSnapshot, SessionMemoryState } from '../types/givy';
import { resolvePhoneEntities } from './phoneIntelligence';

const SESSION_ID_KEY = 'givy_user_session_id_v1';
const MEMORY_PREFIX = 'givy_isolated_memory_v1_';
const BACKUP_PREFIX = 'givy_memory_backup_v1_';

export function getOrCreateIsolatedSessionId(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const existing = localStorage.getItem(SESSION_ID_KEY);
      if (existing && /^[a-z0-9_-]{8,64}$/i.test(existing)) {
        return existing;
      }
      const created = `usr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(SESSION_ID_KEY, created);
      return created;
    }
  } catch {
    // ignore storage errors
  }
  return 'usr_ephemeral_session';
}

export function createEmptySessionMemory(sessionId: string): SessionMemoryState {
  return {
    sessionId,
    lastUpdatedAt: new Date().toISOString(),
    preferredLanguage: 'ar-EG',
    preferredBrands: [],
    recentModels: [],
    recentTopics: [],
    turnCount: 0,
  };
}

function computeChecksum(payload: unknown): string {
  const str = JSON.stringify(payload);
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

export function loadIsolatedUserMemory(sessionId: string): {
  memory: SessionMemoryState;
  messages: ChatMessage[];
  restoredFromBackup: boolean;
  repairedCorruption: boolean;
} {
  if (typeof localStorage === 'undefined') {
    return {
      memory: createEmptySessionMemory(sessionId),
      messages: [],
      restoredFromBackup: false,
      repairedCorruption: false,
    };
  }

  const memKey = `${MEMORY_PREFIX}${sessionId}`;
  const backupKey = `${BACKUP_PREFIX}${sessionId}`;

  try {
    const raw = localStorage.getItem(memKey);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        memory?: SessionMemoryState;
        messages?: ChatMessage[];
      };
      if (
        parsed?.memory &&
        parsed.memory.sessionId === sessionId &&
        Array.isArray(parsed.messages)
      ) {
        return {
          memory: parsed.memory,
          messages: parsed.messages.slice(-40),
          restoredFromBackup: false,
          repairedCorruption: false,
        };
      }
    }
  } catch {
    // Corrupted primary memory -> attempt restore from backup
  }

  try {
    const backupRaw = localStorage.getItem(backupKey);
    if (backupRaw) {
      const parsedBackup = JSON.parse(backupRaw) as {
        snapshot?: MemoryBackupSnapshot;
        messages?: ChatMessage[];
      };
      if (
        parsedBackup?.snapshot &&
        parsedBackup.snapshot.sessionId === sessionId &&
        computeChecksum(parsedBackup.snapshot.sessionMemory) === parsedBackup.snapshot.checksum
      ) {
        const restoredMem = parsedBackup.snapshot.sessionMemory;
        const restoredMsgs = Array.isArray(parsedBackup.messages)
          ? parsedBackup.messages.slice(-40)
          : [];
        saveIsolatedUserMemory(sessionId, restoredMem, restoredMsgs);
        return {
          memory: restoredMem,
          messages: restoredMsgs,
          restoredFromBackup: true,
          repairedCorruption: true,
        };
      }
    }
  } catch {
    // Corrupted backup -> safely reset to clean empty session
  }

  return {
    memory: createEmptySessionMemory(sessionId),
    messages: [],
    restoredFromBackup: false,
    repairedCorruption: false,
  };
}

export function saveIsolatedUserMemory(
  sessionId: string,
  memory: SessionMemoryState,
  messages: ChatMessage[]
): MemoryBackupSnapshot | null {
  if (!sessionId || memory.sessionId !== sessionId) return null;
  const trimmedMessages = messages.slice(-40);
  const snapshot: MemoryBackupSnapshot = {
    version: 1,
    sessionId,
    savedAt: new Date().toISOString(),
    checksum: computeChecksum(memory),
    sessionMemory: memory,
    messageCount: trimmedMessages.length,
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(
        `${MEMORY_PREFIX}${sessionId}`,
        JSON.stringify({ memory, messages: trimmedMessages })
      );
      localStorage.setItem(
        `${BACKUP_PREFIX}${sessionId}`,
        JSON.stringify({ snapshot, messages: trimmedMessages })
      );
    }
  } catch {
    // Ignore quota overflow safely
  }
  return snapshot;
}

export function updateMemoryFromTurn(
  current: SessionMemoryState,
  userMessage: string
): SessionMemoryState {
  const models = resolvePhoneEntities(userMessage).map((m) => m.modelName);
  const budgetMatch = userMessage.match(/\b(\d{4,6})\b/);
  const nextBudget = budgetMatch ? Number(budgetMatch[1]) : current.lastBudgetEgp;

  const brandsFound = [
    ...current.preferredBrands,
    ...resolvePhoneEntities(userMessage).map((m) => m.brand),
  ];

  const recentModels = Array.from(new Set([...models, ...current.recentModels])).slice(0, 5);
  const preferredBrands = Array.from(new Set(brandsFound)).slice(0, 5);

  const usageDomain =
    /(?:برمج|كود|تطوير|programming|developer|flutter|python|coding)/i.test(userMessage)
      ? 'programming'
      : /(?:مونتاج|تعديل فيديو|صناعة محتوى|كاب كات|capcut|premiere|editing|reels|تيك توك|يوتيوب)/i.test(
            userMessage
          )
        ? 'editing'
        : /(?:لعب|جيمنج|ببجي|pubg|gaming|العاب|ألعاب|فريم)/i.test(userMessage)
          ? 'gaming'
          : /(?:شغل|بيزنس|عمل|إكسيل|اكسيل|زوم|مبيعات|work|business)/i.test(userMessage)
            ? 'work'
            : /(?:تصوير|كاميرا|بورتريه|photography|camera)/i.test(userMessage)
              ? 'photography'
              : /(?:دراسة|جامعة|مذاكرة|طلاب|study|college)/i.test(userMessage)
                ? 'study'
                : /(?:صيانة|شاشة مكسورة|باغة|بطارية|سوفت|فك شبكة|maintenance|repair)/i.test(
                      userMessage
                    )
                  ? 'maintenance'
                  : /(?:اكسسوار|إكسسوار|شاحن|سماعة|باور بانك|جراب|accessories)/i.test(userMessage)
                    ? 'accessories'
                    : current.preferredUsageDomain;

  const topicTag = /ضريب|تليفوني/i.test(userMessage)
    ? 'tax'
    : /قارن|مقارن|فرق/i.test(userMessage)
      ? 'comparison'
      : /كاميرا|تصوير/i.test(userMessage)
        ? 'camera'
        : /بطاري|شحن/i.test(userMessage)
          ? 'battery'
          : usageDomain || undefined;

  const recentTopics = topicTag
    ? Array.from(new Set([topicTag, ...current.recentTopics])).slice(0, 6)
    : current.recentTopics;

  const hasLatinWords = /[a-zA-Z]{4,}/.test(userMessage);
  const hasArabicWords = /[\u0600-\u06FF]{2,}/.test(userMessage);
  const preferredLanguage =
    hasLatinWords && !hasArabicWords
      ? 'en'
      : hasLatinWords && hasArabicWords
        ? 'mixed'
        : 'ar-EG';

  return {
    ...current,
    lastUpdatedAt: new Date().toISOString(),
    preferredLanguage,
    lastBudgetEgp: nextBudget,
    preferredUsageDomain: usageDomain,
    preferredBrands,
    recentModels,
    recentTopics,
    turnCount: current.turnCount + 1,
  };
}

/**
 * Resolves pronoun/follow-up queries using short-term session memory without leaking across users.
 * Example: User previously asked about "S26 Ultra", next asks "طب كاميرته وبطاريته؟" -> enriches query.
 */
export function resolveFollowUpWithMemory(
  rawQuery: string,
  memory: SessionMemoryState
): { enrichedQuery: string; usedModel?: string } {
  const trimmed = rawQuery.trim();
  const explicitEntities = resolvePhoneEntities(trimmed);
  if (explicitEntities.length > 0) {
    return { enrichedQuery: trimmed };
  }

  // If user answered our budget/preference follow-up after selecting a usage domain (e.g. programming/gaming/editing)
  if (
    memory.preferredUsageDomain &&
    /(?:ميزاني|حدود|تحت|فوق|مفتوح|ج\.م|الف|ألف|\d{4,6}|جديد|كسر زيرو)/i.test(trimmed) &&
    !/(?:برمج|لعب|ببجي|مونتاج|شغل|دراس|تصوير)/.test(trimmed)
  ) {
    const domainArabic: Record<string, string> = {
      programming: 'للبرمجة والتقنية',
      editing: 'للمونتاج وصناعة المحتوى',
      gaming: 'للألعاب وببجي',
      work: 'للشغل والبيزنس',
      photography: 'للتصوير الاحترافي',
      study: 'للدراسة والاستخدام اليومي',
    };
    const label = domainArabic[memory.preferredUsageDomain];
    if (label) {
      return { enrichedQuery: `ترشيح موبايل ${label} في ${trimmed}` };
    }
  }

  if (memory.recentModels.length === 0) {
    return { enrichedQuery: trimmed };
  }

  const isFollowUpPronoun =
    /^(?:طب|طيب|و)?\s*(?:كاميرت|بطاريت|شاش|معالج|سعر|بكام|مواصفات|عيوب|مميزات|ضريبت|النسخ|قارن)/i.test(
      trimmed
    ) ||
    /(?:كاميرته|بطاريته|شاشته|سعره|عيوبه|مميزاته|اخباره|رايك فيه|تنصحني بيه|عليه ضريبة)/.test(
      trimmed
    );

  if (!isFollowUpPronoun) {
    return { enrichedQuery: trimmed };
  }

  const latestModel = memory.recentModels[0];
  return {
    enrichedQuery: `${trimmed} (${latestModel})`,
    usedModel: latestModel,
  };
}

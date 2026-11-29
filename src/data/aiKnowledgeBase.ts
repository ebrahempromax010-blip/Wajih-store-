import type { AiKnowledgeItem } from '../types/store';
import { AI_KNOWLEDGE_HUMOR } from './aiKnowledgeHumor';
import { AI_KNOWLEDGE_EMOTIONAL } from './aiKnowledgeEmotional';
import { AI_KNOWLEDGE_EGYPTIAN_LIFE_1 } from './aiKnowledgeEgyptianLife1';
import { AI_KNOWLEDGE_EGYPTIAN_LIFE_2 } from './aiKnowledgeEgyptianLife2';
import { AI_KNOWLEDGE_EGYPTIAN_LIFE_3 } from './aiKnowledgeEgyptianLife3';
import { AI_KNOWLEDGE_EGYPTIAN_LIFE_4 } from './aiKnowledgeEgyptianLife4';
import { AI_KNOWLEDGE_PART_1 } from './aiKnowledgePart1';
import { AI_KNOWLEDGE_PART_2 } from './aiKnowledgePart2';
import { AI_KNOWLEDGE_ADVANCED } from './aiKnowledgeAdvanced';

export const AI_KNOWLEDGE_VERSION = 5;

function normalizeKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\u0600-\u06FFa-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildDeduplicatedKnowledgeBase(): AiKnowledgeItem[] {
  // Order matters: Humor (incl. custom exact prompts) & Emotional & Egyptian Everyday Life come first,
  // followed by advanced app/multilang/update Q&As and core mobile/tax/maintenance/orders Q&As.
  const combined = [
    ...AI_KNOWLEDGE_HUMOR,
    ...AI_KNOWLEDGE_EMOTIONAL,
    ...AI_KNOWLEDGE_ADVANCED,
    ...AI_KNOWLEDGE_EGYPTIAN_LIFE_1,
    ...AI_KNOWLEDGE_EGYPTIAN_LIFE_2,
    ...AI_KNOWLEDGE_EGYPTIAN_LIFE_3,
    ...AI_KNOWLEDGE_EGYPTIAN_LIFE_4,
    ...AI_KNOWLEDGE_PART_1,
    ...AI_KNOWLEDGE_PART_2,
  ];
  const seen = new Set<string>();
  const result: AiKnowledgeItem[] = [];
  for (const item of combined) {
    const key = normalizeKey(item.question);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

export const DEFAULT_AI_KNOWLEDGE_BASE: AiKnowledgeItem[] = buildDeduplicatedKnowledgeBase();

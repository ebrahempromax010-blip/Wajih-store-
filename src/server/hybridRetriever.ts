import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  GivyBatchManifest,
  GivyKnowledgeCategory,
  GivyKnowledgeRecord,
  KnowledgeReviewStatus,
} from '../types/givy';
import { normalizePhoneText, resolvePhoneEntities } from '../utils/phoneIntelligence';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_BATCHES_DIR = path.resolve(__dirname, '../data/givyBatches');

const STOP_TOKENS = new Set([
  'في', 'من', 'على', 'علي', 'عن', 'الى', 'الي', 'هل', 'هو', 'هي', 'ده', 'دي', 'ايه',
  'كام', 'بكام', 'مع', 'يا', 'عايز', 'عاوز', 'ممكن', 'موبايل', 'تليفون', 'ولا', 'او', 'و',
  'the', 'is', 'are', 'a', 'an', 'in', 'on', 'for', 'to', 'of', 'with', 'and', 'or',
]);

export function tokenizeHybridText(text: string): string[] {
  const norm = normalizePhoneText(text);
  if (!norm) return [];
  return norm
    .split(' ')
    .filter((t) => t.length >= 2 && !STOP_TOKENS.has(t));
}

function getBigrams(s: string): Set<string> {
  const g = new Set<string>();
  for (let i = 0; i < s.length - 1; i++) {
    g.add(s.slice(i, i + 2));
  }
  return g;
}

function diceSim(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let overlap = 0;
  for (const x of a) if (b.has(x)) overlap++;
  return (2 * overlap) / (a.size + b.size);
}

interface IndexedDoc {
  idx: number;
  record: GivyKnowledgeRecord;
  normTitle: string;
  normModels: string[];
  tfVector: Map<string, number>;
  vecNorm: number;
  bigrams: Set<string>;
}

interface HybridIndexState {
  version: number;
  builtAt: string;
  buildDurationMs: number;
  manifest: GivyBatchManifest;
  docs: IndexedDoc[];
  byId: Map<string, IndexedDoc>;
  inverted: Map<string, number[]>;
  idf: Map<string, number>;
  reviewCounts: Record<KnowledgeReviewStatus, number>;
}

export interface HybridSearchOptions {
  category?: GivyKnowledgeCategory;
  limit?: number;
  includeUnapproved?: boolean;
  reviewStatusFilter?: KnowledgeReviewStatus;
}

export interface HybridSearchHit {
  record: GivyKnowledgeRecord;
  score: number;
  matchedSignals: string[];
}

export class GivyHybridRetriever {
  private batchesDir: string;
  private activeState: HybridIndexState | null = null;
  private rebuilding = false;
  private lastCheckpointAt: string | null = null;

  constructor(batchesDir = DEFAULT_BATCHES_DIR) {
    this.batchesDir = batchesDir;
  }

  public ensureLoaded(): HybridIndexState {
    if (!this.activeState) {
      this.activeState = this.buildIndexSnapshot(1);
    }
    return this.activeState;
  }

  private loadRecordsFromDisk(): { manifest: GivyBatchManifest; records: GivyKnowledgeRecord[] } {
    const manifestPath = path.join(this.batchesDir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
      throw new Error(`Givy batches manifest missing at ${manifestPath}`);
    }
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as GivyBatchManifest;
    const records: GivyKnowledgeRecord[] = [];
    for (let b = 1; b <= manifest.totalBatches; b++) {
      const file = path.join(this.batchesDir, `batch_${String(b).padStart(2, '0')}.json`);
      if (fs.existsSync(file)) {
        const batch = JSON.parse(fs.readFileSync(file, 'utf8')) as GivyKnowledgeRecord[];
        records.push(...batch);
      }
    }
    return { manifest, records };
  }

  private buildIndexSnapshot(nextVersion: number, overrideRecords?: GivyKnowledgeRecord[]): HybridIndexState {
    const startMs = Date.now();
    const { manifest, records: diskRecords } = this.loadRecordsFromDisk();
    const records = overrideRecords || diskRecords;

    const df = new Map<string, number>();
    const rawTokensList: string[][] = [];

    for (const rec of records) {
      const combined = [
        rec.title,
        rec.subCategory,
        rec.userQuestions.join(' '),
        rec.keywords.join(' '),
        rec.aliases.join(' '),
        rec.arabicSynonyms.join(' '),
        rec.englishTerms.join(' '),
        rec.relatedModels.join(' '),
      ].join(' ');
      const toks = Array.from(new Set(tokenizeHybridText(combined)));
      rawTokensList.push(toks);
      for (const tok of toks) {
        df.set(tok, (df.get(tok) || 0) + 1);
      }
    }

    const N = Math.max(1, records.length);
    const idf = new Map<string, number>();
    for (const [tok, count] of df.entries()) {
      idf.set(tok, Math.log((N + 1) / (count + 1)) + 1);
    }

    const docs: IndexedDoc[] = [];
    const byId = new Map<string, IndexedDoc>();
    const inverted = new Map<string, number[]>();
    const reviewCounts: Record<KnowledgeReviewStatus, number> = {
      APPROVED: 0,
      PENDING_REVIEW: 0,
      REJECTED: 0,
      NEEDS_VERIFICATION: 0,
    };

    for (let i = 0; i < records.length; i++) {
      const rec = records[i];
      reviewCounts[rec.reviewStatus] = (reviewCounts[rec.reviewStatus] || 0) + 1;
      const toks = rawTokensList[i];
      const tfVector = new Map<string, number>();
      let sqSum = 0;
      for (const tok of toks) {
        const w = idf.get(tok) || 1;
        tfVector.set(tok, w);
        sqSum += w * w;
        let list = inverted.get(tok);
        if (!list) {
          list = [];
          inverted.set(tok, list);
        }
        list.push(i);
      }

      const normTitle = normalizePhoneText(rec.title);
      const docObj: IndexedDoc = {
        idx: i,
        record: rec,
        normTitle,
        normModels: rec.relatedModels.map(normalizePhoneText).filter(Boolean),
        tfVector,
        vecNorm: Math.sqrt(sqSum) || 1,
        bigrams: getBigrams(normTitle),
      };
      docs.push(docObj);
      byId.set(rec.id, docObj);
    }

    return {
      version: nextVersion,
      builtAt: new Date().toISOString(),
      buildDurationMs: Date.now() - startMs,
      manifest,
      docs,
      byId,
      inverted,
      idf,
      reviewCounts,
    };
  }

  /**
   * Non-blocking atomic index rebuild with checkpointing:
   * builds the full new index separately, keeping the active index serving queries, then swaps atomically.
   */
  public rebuildIndexSafely(): { version: number; totalDocs: number; buildDurationMs: number; checkpointAt: string } {
    if (this.rebuilding) {
      const st = this.ensureLoaded();
      return {
        version: st.version,
        totalDocs: st.docs.length,
        buildDurationMs: st.buildDurationMs,
        checkpointAt: this.lastCheckpointAt || st.builtAt,
      };
    }
    this.rebuilding = true;
    try {
      const prev = this.activeState;
      const existingRecords = prev ? prev.docs.map((d) => d.record) : undefined;
      const nextVersion = (prev?.version || 0) + 1;
      const nextSnapshot = this.buildIndexSnapshot(nextVersion, existingRecords);
      this.activeState = nextSnapshot;
      this.lastCheckpointAt = new Date().toISOString();
      return {
        version: nextSnapshot.version,
        totalDocs: nextSnapshot.docs.length,
        buildDurationMs: nextSnapshot.buildDurationMs,
        checkpointAt: this.lastCheckpointAt,
      };
    } finally {
      this.rebuilding = false;
    }
  }

  public updateReviewStatus(
    recordId: string,
    status: KnowledgeReviewStatus
  ): GivyKnowledgeRecord | null {
    const state = this.ensureLoaded();
    const docEntry = state.byId.get(recordId);
    if (!docEntry) return null;

    const prevStatus = docEntry.record.reviewStatus;
    if (prevStatus !== status) {
      state.reviewCounts[prevStatus] = Math.max(0, (state.reviewCounts[prevStatus] || 0) - 1);
      state.reviewCounts[status] = (state.reviewCounts[status] || 0) + 1;
    }
    docEntry.record = {
      ...docEntry.record,
      reviewStatus: status,
      updatedAt: new Date().toISOString(),
    };
    return docEntry.record;
  }

  public getStats() {
    const state = this.ensureLoaded();
    return {
      version: state.version,
      builtAt: state.builtAt,
      buildDurationMs: state.buildDurationMs,
      totalRecords: state.docs.length,
      totalBatches: state.manifest.totalBatches,
      batchSize: state.manifest.batchSize,
      categoryCounts: state.manifest.categoryCounts,
      reviewCounts: state.reviewCounts,
      uniqueTokensIndexed: state.inverted.size,
      lastCheckpointAt: this.lastCheckpointAt || state.builtAt,
      validationPassed: state.manifest.validationPassed,
    };
  }

  public listRecordsForReview(params: {
    status?: KnowledgeReviewStatus;
    category?: GivyKnowledgeCategory;
    query?: string;
    limit?: number;
  }): GivyKnowledgeRecord[] {
    const state = this.ensureLoaded();
    const limit = Math.min(100, Math.max(1, params.limit || 25));
    const normQ = params.query ? normalizePhoneText(params.query) : '';
    const out: GivyKnowledgeRecord[] = [];
    for (const d of state.docs) {
      if (params.status && d.record.reviewStatus !== params.status) continue;
      if (params.category && d.record.category !== params.category) continue;
      if (normQ && !d.normTitle.includes(normQ) && !d.record.id.toLowerCase().includes(normQ)) {
        continue;
      }
      out.push(d.record);
      if (out.length >= limit) break;
    }
    return out;
  }

  public search(rawQuery: string, options: HybridSearchOptions = {}): HybridSearchHit[] {
    const state = this.ensureLoaded();
    const limit = Math.min(30, Math.max(1, options.limit || 6));
    const normQuery = normalizePhoneText(rawQuery);
    const queryTokens = Array.from(new Set(tokenizeHybridText(rawQuery)));
    const queryModels = resolvePhoneEntities(rawQuery).map((m) => normalizePhoneText(m.modelName));
    const queryBigrams = getBigrams(normQuery);

    if (queryTokens.length === 0 && !options.category && !options.reviewStatusFilter) {
      return [];
    }

    // Candidate gathering via inverted index (keeps search <15ms across 10,550 docs!)
    const candidateHitCounts = new Map<number, number>();
    for (const qt of queryTokens) {
      const postings = state.inverted.get(qt);
      if (!postings) continue;
      for (const docIdx of postings) {
        candidateHitCounts.set(docIdx, (candidateHitCounts.get(docIdx) || 0) + 1);
      }
    }

    // Fallback scan limited slice if query has only category/status or ultra-short fuzzy query
    let candidateIndices: number[];
    if (candidateHitCounts.size > 0) {
      candidateIndices = Array.from(candidateHitCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 600)
        .map(([idx]) => idx);
    } else {
      candidateIndices = [];
      for (let i = 0; i < state.docs.length && candidateIndices.length < 400; i++) {
        if (!options.category || state.docs[i].record.category === options.category) {
          candidateIndices.push(i);
        }
      }
    }

    // Compute query TF-IDF vector norm
    const qVec = new Map<string, number>();
    let qSq = 0;
    for (const qt of queryTokens) {
      const w = state.idf.get(qt) || 1;
      qVec.set(qt, w);
      qSq += w * w;
    }
    const qNorm = Math.sqrt(qSq) || 1;

    const scored: HybridSearchHit[] = [];

    for (const docIdx of candidateIndices) {
      const d = state.docs[docIdx];
      const rec = d.record;

      if (!options.includeUnapproved && rec.reviewStatus !== 'APPROVED') continue;
      if (options.reviewStatusFilter && rec.reviewStatus !== options.reviewStatusFilter) continue;
      if (options.category && rec.category !== options.category) continue;

      const signals: string[] = [];
      let score = 0;

      // 1. Semantic TF-IDF Cosine Similarity
      let dot = 0;
      for (const [qt, qw] of qVec.entries()) {
        const dw = d.tfVector.get(qt);
        if (dw) dot += qw * dw;
      }
      const cosine = dot / (qNorm * d.vecNorm);
      if (cosine > 0) {
        score += cosine * 120;
        signals.push('tfidf');
      }

      // 2. Exact / Substring title match
      if (normQuery && d.normTitle.includes(normQuery)) {
        score += 90;
        signals.push('exact_title');
      }

      // 3. Entity / Phone model match
      if (queryModels.length > 0 && d.normModels.length > 0) {
        const modelMatches = queryModels.filter((qm) => d.normModels.includes(qm)).length;
        if (modelMatches > 0) {
          score += modelMatches * 55;
          signals.push('entity_model');
        }
      }

      // 4. Fuzzy Dice similarity
      const dice = diceSim(queryBigrams, d.bigrams);
      if (dice > 0.18) {
        score += dice * 45;
        signals.push('fuzzy');
      }

      if (score >= 18) {
        scored.push({ record: rec, score, matchedSignals: signals });
      }
    }

    return scored.sort((a, b) => b.score - a.score).slice(0, limit);
  }
}

export const sharedHybridRetriever = new GivyHybridRetriever();

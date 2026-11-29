import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { doc, getDocFromServer, setDoc } from 'firebase/firestore';
import { db, sanitizeForFirestore, STORE_DOC_PATH } from '../src/lib/firebase';
import { AI_KNOWLEDGE_VERSION, DEFAULT_AI_KNOWLEDGE_BASE } from '../src/data/aiKnowledgeBase';
import { PHONE_KNOWLEDGE_DB } from '../src/data/phoneKnowledgeDb';
import type { GivyBatchManifest, GivyKnowledgeRecord } from '../src/types/givy';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BATCHES_DIR = path.resolve(__dirname, '../src/data/givyBatches');

async function syncAllToFirestore() {
  const manifestPath = path.join(BATCHES_DIR, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error('manifest.json not found. Run scripts/generateGivyKnowledge.ts first.');
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as GivyBatchManifest;

  console.log(`Syncing ${manifest.totalRecords} Givy KB records in ${manifest.totalBatches} batches to Firestore...`);

  // 1. Update core conversational KB (main_data) so all browsers receive the 1,888 Egyptian Q&As + updated answers
  const mainRef = doc(db, 'wageeh_mobile_store', 'main_data');
  const mainSnap = await getDocFromServer(mainRef);
  const existingData = mainSnap.exists() ? (mainSnap.data() as Record<string, unknown>) : {};
  const existingCustom = Array.isArray(existingData.aiKnowledgeBase)
    ? (existingData.aiKnowledgeBase as Array<{ isCustom?: boolean; id?: string }>).filter((x) => x?.isCustom)
    : [];
  const mergedConversational = [...existingCustom, ...DEFAULT_AI_KNOWLEDGE_BASE];
  await setDoc(
    mainRef,
    sanitizeForFirestore({
      aiKnowledgeBase: mergedConversational,
      aiKnowledgeVersion: AI_KNOWLEDGE_VERSION,
      lastUpdated: new Date().toISOString(),
    }) as Record<string, unknown>,
    { merge: true }
  );
  console.log(`Synced main_data (${STORE_DOC_PATH}) with ${mergedConversational.length} conversational Q&As (v${AI_KNOWLEDGE_VERSION}).`);

  // 2. Sync Phone Knowledge Database doc
  await setDoc(
    doc(db, 'givy_kb_meta', 'phone_knowledge_db'),
    sanitizeForFirestore({
      version: 1,
      count: PHONE_KNOWLEDGE_DB.length,
      phones: PHONE_KNOWLEDGE_DB,
      updatedAt: new Date().toISOString(),
    }) as Record<string, unknown>
  );
  console.log(`Synced Phone Knowledge Database (${PHONE_KNOWLEDGE_DB.length} flagship/midrange specs).`);

  // 3. Sync each of the 53 batch documents (200 records each max) in small parallel chunks
  const CONCURRENCY = 6;
  for (let i = 1; i <= manifest.totalBatches; i += CONCURRENCY) {
    const chunk: Promise<void>[] = [];
    for (let b = i; b < i + CONCURRENCY && b <= manifest.totalBatches; b++) {
      const batchId = `batch_${String(b).padStart(2, '0')}`;
      const records = JSON.parse(
        fs.readFileSync(path.join(BATCHES_DIR, `${batchId}.json`), 'utf8')
      ) as GivyKnowledgeRecord[];
      chunk.push(
        setDoc(
          doc(db, 'givy_kb_batches', batchId),
          sanitizeForFirestore({
            batchNumber: b,
            count: records.length,
            records,
            updatedAt: new Date().toISOString(),
          }) as Record<string, unknown>
        )
      );
    }
    await Promise.all(chunk);
    console.log(`Uploaded batches ${i}..${Math.min(i + CONCURRENCY - 1, manifest.totalBatches)}/${manifest.totalBatches}`);
  }

  // 4. Write verified manifest to givy_kb_meta/manifest
  await setDoc(
    doc(db, 'givy_kb_meta', 'manifest'),
    sanitizeForFirestore({
      ...manifest,
      syncedAt: new Date().toISOString(),
    }) as Record<string, unknown>
  );

  // 5. Read back manifest and sample batch from server to verify persistence
  const verifyManifest = await getDocFromServer(doc(db, 'givy_kb_meta', 'manifest'));
  const verifyLastBatch = await getDocFromServer(
    doc(db, 'givy_kb_batches', `batch_${String(manifest.totalBatches).padStart(2, '0')}`)
  );
  console.log(
    'Verified on Firestore:',
    'manifestExists=', verifyManifest.exists(),
    'totalRecords=', verifyManifest.data()?.totalRecords,
    'lastBatchCount=', verifyLastBatch.data()?.count
  );
  process.exit(0);
}

syncAllToFirestore().catch((err) => {
  console.error('Firestore batch sync failed:', err);
  process.exit(1);
});

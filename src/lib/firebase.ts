import { initializeApp } from 'firebase/app';
import { getAnalytics } from 'firebase/analytics';
import {
  getFirestore,
  doc,
  setDoc,
  getDocFromServer,
  onSnapshot,
  enableIndexedDbPersistence,
  type Unsubscribe,
} from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyATtGEGdRrCz0ElJHOrAwOxEE5QXyWGUjY',
  authDomain: 'ashraf-gold.firebaseapp.com',
  projectId: 'ashraf-gold',
  storageBucket: 'ashraf-gold.firebasestorage.app',
  messagingSenderId: '953211886019',
  appId: '1:953211886019:web:82e8e11a7e3b48b9214576',
  measurementId: 'G-LBH9N2WX4D',
};

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const STORE_DOC_PATH = 'wageeh_mobile_store/main_data';

const app = initializeApp(firebaseConfig);

export const analytics = (() => {
  if (typeof window === 'undefined') return null;
  try {
    return getAnalytics(app);
  } catch {
    return null;
  }
})();

export const db = getFirestore(app);

if (typeof window !== 'undefined') {
  enableIndexedDbPersistence(db).catch(() => {});
}

export function sanitizeForFirestore(value: unknown): unknown {
  if (value === undefined || typeof value === 'function') {
    return null;
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForFirestore(item));
  }
  const cleaned: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (val !== undefined && typeof val !== 'function') {
      cleaned[key] = sanitizeForFirestore(val);
    }
  }
  return cleaned;
}

function getStoreDocRef(docPath = STORE_DOC_PATH) {
  const cleanPath = String(docPath || '').trim().replace(/^\/+|\/+$/g, '');
  const parts = cleanPath.split('/').filter(Boolean);
  if (parts.length >= 2 && parts.length % 2 === 0) {
    return doc(db, parts[0], ...parts.slice(1));
  }
  return doc(db, 'apps_data', parts[0] || 'default_app');
}

export async function saveCloudData(data: unknown, docPath = STORE_DOC_PATH): Promise<void> {
  const ref = getStoreDocRef(docPath);
  const safeData = sanitizeForFirestore(data) as Record<string, unknown>;
  await setDoc(ref, safeData, { merge: true });
}

export async function verifyCloudConnection(docPath = STORE_DOC_PATH): Promise<{
  ok: boolean;
  exists: boolean;
  data?: Record<string, unknown>;
  error?: string;
}> {
  try {
    const ref = getStoreDocRef(docPath);
    const snap = await getDocFromServer(ref);
    return {
      ok: true,
      exists: snap.exists(),
      data: snap.exists() ? (snap.data() as Record<string, unknown>) : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      exists: false,
      error: err instanceof Error ? err.message : 'Cloud verification failed',
    };
  }
}

export interface SnapshotMeta {
  fromCache: boolean;
  hasPendingWrites: boolean;
  exists: boolean;
}

export function subscribeCloudData(
  onData: (data: Record<string, unknown> | null, meta: SnapshotMeta) => void,
  onError?: (err: unknown) => void,
  docPath = STORE_DOC_PATH
): () => void {
  let active = true;
  let currentUnsub: Unsubscribe | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const start = () => {
    if (!active) return;
    const ref = getStoreDocRef(docPath);
    currentUnsub = onSnapshot(
      ref,
      { includeMetadataChanges: true },
      (snapshot) => {
        if (typeof onData === 'function') {
          onData(
            snapshot.exists() ? (snapshot.data() as Record<string, unknown>) : null,
            {
              fromCache: snapshot.metadata.fromCache,
              hasPendingWrites: snapshot.metadata.hasPendingWrites,
              exists: snapshot.exists(),
            }
          );
        }
      },
      (error) => {
        if (typeof onError === 'function') onError(error);
        if (active) {
          retryTimer = setTimeout(start, 3000);
        }
      }
    );
  };

  start();

  return () => {
    active = false;
    if (retryTimer) clearTimeout(retryTimer);
    if (currentUnsub) currentUnsub();
  };
}

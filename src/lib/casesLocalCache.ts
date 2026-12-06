import type { AuditCaseRecord } from '../types/audit';

const DB_NAME = 'audit_archive_cache_v1';
const STORE_NAME = 'kv';
const CACHE_KEY = 'published_cases_v1';
const CACHE_META_KEY = 'audit_archive_published_sync_meta_v1';

// 6-hour client cache TTL cuts repeated full-collection Firestore reads across staff reloads
export const PUBLISHED_CASES_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

interface SerializedTimestamp {
  ms: number;
}

interface SerializedAuditCase
  extends Omit<AuditCaseRecord, 'createdAt' | 'updatedAt' | 'searchText'> {
  searchText?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CachedPublishedCasesPayload {
  cases: AuditCaseRecord[];
  syncedAt: number;
}

function toMockTimestamp(ms: number) {
  if (!ms) return null;
  const approx: SerializedTimestamp = { ms };
  return {
    toMillis: () => approx.ms,
    toDate: () => new Date(approx.ms),
    seconds: Math.floor(approx.ms / 1000),
    nanoseconds: (approx.ms % 1000) * 1_000_000,
  } as unknown as AuditCaseRecord['createdAt'];
}

function serializeCases(cases: AuditCaseRecord[]): SerializedAuditCase[] {
  return cases.map((c) => ({
    id: c.id,
    fileId: c.fileId,
    fileName: c.fileName,
    caseNumber: c.caseNumber,
    title: c.title,
    auditYear: c.auditYear,
    category: c.category,
    legalBasis: c.legalBasis,
    findingDetails: c.findingDetails,
    subItems: c.subItems || [],
    footnotes: c.footnotes || [],
    keywords: c.keywords || [],
    aiSummary: c.aiSummary || '',
    quiz: c.quiz,
    status: c.status,
    createdBy: c.createdBy,
    createdAtMs: c.createdAt?.toMillis?.() || 0,
    updatedAtMs: c.updatedAt?.toMillis?.() || 0,
  }));
}

function deserializeCases(items: SerializedAuditCase[]): AuditCaseRecord[] {
  return items.map((item) => ({
    id: item.id,
    fileId: item.fileId,
    fileName: item.fileName,
    caseNumber: item.caseNumber,
    title: item.title,
    auditYear: item.auditYear,
    category: item.category,
    legalBasis: item.legalBasis,
    findingDetails: item.findingDetails,
    subItems: Array.isArray(item.subItems) ? item.subItems : [],
    footnotes: Array.isArray(item.footnotes) ? item.footnotes : [],
    keywords: Array.isArray(item.keywords) ? item.keywords : [],
    searchText: item.searchText || '',
    aiSummary: item.aiSummary || '',
    quiz:
      item.quiz &&
      typeof item.quiz === 'object' &&
      item.quiz.type === 'ox' &&
      Array.isArray(item.quiz.options) &&
      item.quiz.options.length === 2
        ? item.quiz
        : undefined,
    status: item.status,
    createdBy: item.createdBy,
    createdAt: toMockTimestamp(item.createdAtMs || 0),
    updatedAt: toMockTimestamp(item.updatedAtMs || 0),
  }));
}

function openCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

export async function getCachedPublishedCases(): Promise<CachedPublishedCasesPayload | null> {
  try {
    const db = await openCacheDb();
    const record = await new Promise<{ cases: SerializedAuditCase[]; syncedAt: number } | null>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(CACHE_KEY);
        req.onsuccess = () => {
          resolve((req.result as { cases: SerializedAuditCase[]; syncedAt: number }) || null);
        };
        req.onerror = () => reject(req.error);
      }
    );
    db.close();
    if (!record || !Array.isArray(record.cases)) return null;

    let effectiveSyncedAt = Number(record.syncedAt || 0);
    try {
      const metaRaw = window.localStorage.getItem(CACHE_META_KEY);
      if (metaRaw) {
        const meta = JSON.parse(metaRaw) as { invalidatedAt?: number };
        if (meta.invalidatedAt && meta.invalidatedAt >= effectiveSyncedAt) {
          effectiveSyncedAt = 0;
        }
      }
    } catch {
      // Ignore localStorage access errors
    }

    return {
      cases: deserializeCases(record.cases),
      syncedAt: effectiveSyncedAt,
    };
  } catch {
    return null;
  }
}

export async function saveCachedPublishedCases(cases: AuditCaseRecord[]): Promise<void> {
  const syncedAt = Date.now();
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(
        {
          cases: serializeCases(cases),
          syncedAt,
        },
        CACHE_KEY
      );
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    db.close();
  } catch {
    // Ignore IndexedDB quota/private mode errors
  }

  try {
    window.localStorage.setItem(CACHE_META_KEY, JSON.stringify({ syncedAt }));
  } catch {
    // Ignore localStorage access errors
  }
}

export function invalidatePublishedCasesCache(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      CACHE_META_KEY,
      JSON.stringify({ invalidatedAt: Date.now() })
    );
  } catch {
    // Ignore localStorage access errors
  }
}

export function isPublishedCasesCacheInvalidated(sinceMs: number): boolean {
  if (typeof window === 'undefined' || sinceMs <= 0) return true;
  try {
    const metaRaw = window.localStorage.getItem(CACHE_META_KEY);
    if (!metaRaw) return false;
    const meta = JSON.parse(metaRaw) as { invalidatedAt?: number };
    return Boolean(meta.invalidatedAt && meta.invalidatedAt >= sinceMs);
  } catch {
    return false;
  }
}

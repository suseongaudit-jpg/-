import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import { invalidatePublishedCasesCache } from './casesLocalCache';
import { clampString } from './hwpxParser';
import {
  createEmptyQuizStats,
  normalizeQuizStats,
  type QuizStats,
} from './quizStatsStorage';
import {
  AUDIT_CATEGORIES,
  BOOTSTRAP_ADMIN_EMAIL,
  type AdminUserRecord,
  type AuditCaseQuiz,
  type AuditCaseRecord,
  type AuditCategory,
  type AuditFileRecord,
  type AuditFootnote,
  type AuditSubItem,
  type CaseStatus,
  type DraftAuditCase,
  type FileStatus,
} from '../types/audit';

function createSafeId(prefix: string): string {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '_') || 'id';
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    const uuid = globalThis.crypto.randomUUID().replace(/-/g, '');
    return `${safePrefix}_${uuid}`.slice(0, 128);
  }
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    const bytes = new Uint8Array(12);
    globalThis.crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${safePrefix}_${Date.now()}_${hex}`.slice(0, 128);
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `${safePrefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

function sanitizeKeywords(keywords: string[]): string[] {
  return keywords
    .map((k) => clampString(k, 50))
    .filter((k) => k.length >= 1)
    .slice(0, 15);
}

function sanitizeCategory(cat: string): AuditCategory {
  return (AUDIT_CATEGORIES as readonly string[]).includes(cat)
    ? (cat as AuditCategory)
    : '기타';
}

function sanitizeSubItems(items: AuditSubItem[]): AuditSubItem[] {
  return (items || []).slice(0, 20).map((item) => ({
    subtitle: clampString(item.subtitle || '', 300),
    legalBasis: clampString(item.legalBasis || '', 15000),
    findingDetails: clampString(item.findingDetails || '', 25000),
  }));
}

function sanitizeFootnotes(notes: AuditFootnote[]): AuditFootnote[] {
  return (notes || [])
    .filter((n) => n.marker && n.marker.trim().length > 0)
    .slice(0, 30)
    .map((n) => ({
      marker: clampString(n.marker, 30),
      text: clampString(n.text || '', 5000),
    }));
}

export function sanitizeCaseQuiz(raw: unknown): AuditCaseQuiz | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const candidate = raw as Partial<AuditCaseQuiz>;
  if (candidate.type !== 'ox') return undefined;

  const question = clampString(String(candidate.question ?? '').trim(), 500);
  const explanation = clampString(String(candidate.explanation ?? '').trim(), 800);
  if (question.length < 1 || explanation.length < 1) return undefined;

  if (!Array.isArray(candidate.options) || candidate.options.length !== 2) {
    return undefined;
  }

  const options = candidate.options.map((opt) =>
    clampString(String(opt ?? '').trim(), 200)
  );
  if (options.some((opt) => opt.length < 1)) return undefined;

  const rawIdx = Number(candidate.answerIndex);
  if (!Number.isFinite(rawIdx)) return undefined;
  const answerIndex = Math.trunc(rawIdx);
  if (answerIndex !== 0 && answerIndex !== 1) return undefined;

  return {
    type: 'ox',
    question,
    options,
    answerIndex,
    explanation,
  };
}

export async function checkIsAdmin(user: User | null): Promise<{
  isAdmin: boolean;
  isBootstrapAdmin: boolean;
}> {
  if (!user || !user.emailVerified) {
    return { isAdmin: false, isBootstrapAdmin: false };
  }
  const isBootstrap = user.email === BOOTSTRAP_ADMIN_EMAIL;
  if (isBootstrap) {
    return { isAdmin: true, isBootstrapAdmin: true };
  }
  try {
    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    return { isAdmin: adminSnap.exists(), isBootstrapAdmin: false };
  } catch {
    return { isAdmin: false, isBootstrapAdmin: false };
  }
}

function mapDocToAuditCase(
  id: string,
  raw: Partial<AuditCaseRecord>
): AuditCaseRecord {
  return {
    id,
    fileId: raw.fileId || '',
    fileName: raw.fileName || '',
    caseNumber: raw.caseNumber || '',
    title: raw.title || '',
    auditYear: raw.auditYear || new Date().getFullYear(),
    category: sanitizeCategory(raw.category || '기타'),
    legalBasis: raw.legalBasis || '',
    findingDetails: raw.findingDetails || '',
    subItems: Array.isArray(raw.subItems) ? raw.subItems : [],
    footnotes: Array.isArray(raw.footnotes) ? raw.footnotes : [],
    keywords: Array.isArray(raw.keywords) ? raw.keywords : [],
    searchText: raw.searchText || '',
    aiSummary: typeof raw.aiSummary === 'string' ? raw.aiSummary : '',
    quiz: sanitizeCaseQuiz(raw.quiz),
    status: raw.status || 'published',
    createdBy: raw.createdBy || '',
    createdAt: raw.createdAt || null,
    updatedAt: raw.updatedAt || null,
  };
}

export async function fetchPublishedAuditCasesOnce(): Promise<AuditCaseRecord[]> {
  const path = 'auditCases';
  const q = query(collection(db, path), where('status', '==', 'published'));
  try {
    const snapshot = await getDocs(q);
    const items: AuditCaseRecord[] = snapshot.docs.map((d) =>
      mapDocToAuditCase(d.id, d.data() as Partial<AuditCaseRecord>)
    );
    items.sort((a, b) => {
      if (b.auditYear !== a.auditYear) return b.auditYear - a.auditYear;
      const aTime = a.createdAt?.toMillis?.() || 0;
      const bTime = b.createdAt?.toMillis?.() || 0;
      return bTime - aTime;
    });
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllAuditCasesAdminOnce(): Promise<AuditCaseRecord[]> {
  const path = 'auditCases';
  try {
    const snapshot = await getDocs(collection(db, path));
    const items: AuditCaseRecord[] = snapshot.docs.map((d) =>
      mapDocToAuditCase(d.id, d.data() as Partial<AuditCaseRecord>)
    );
    items.sort((a, b) => {
      const aTime = a.createdAt?.toMillis?.() || 0;
      const bTime = b.createdAt?.toMillis?.() || 0;
      return bTime - aTime;
    });
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAuditFilesAdminOnce(): Promise<AuditFileRecord[]> {
  const path = 'auditFiles';
  try {
    const snapshot = await getDocs(collection(db, path));
    const items: AuditFileRecord[] = snapshot.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<AuditFileRecord, 'id'>),
    }));
    items.sort((a, b) => {
      const aTime = a.createdAt?.toMillis?.() || 0;
      const bTime = b.createdAt?.toMillis?.() || 0;
      return bTime - aTime;
    });
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAdminsListOnce(): Promise<AdminUserRecord[]> {
  const path = 'admins';
  try {
    const snapshot = await getDocs(collection(db, path));
    return snapshot.docs.map((d) => ({
      uid: d.id,
      ...(d.data() as Omit<AdminUserRecord, 'uid'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function publishHwpxBatch(params: {
  fileName: string;
  fileSize: number;
  documentTitle: string;
  auditYear: number;
  sectionCount: number;
  rawTextLength: number;
  cases: DraftAuditCase[];
  uid: string;
}): Promise<{
  fileId: string;
  savedCount: number;
  fileRecord: AuditFileRecord;
  caseRecords: AuditCaseRecord[];
}> {
  const selectedCases = params.cases.filter((c) => c.selected);
  if (selectedCases.length === 0) {
    throw new Error('저장할 감사사례를 최소 1건 이상 선택해 주세요.');
  }

  const nowTs = Timestamp.now();
  const fileId = createSafeId('hwpx');
  const fileName = clampString(params.fileName || '', 255) || 'audit.hwpx';
  const year = Math.min(2100, Math.max(2000, Math.round(params.auditYear || new Date().getFullYear())));
  const cleanFileSize = Math.min(104857600, Math.max(0, Math.round(params.fileSize)));
  const cleanDocTitle = clampString(params.documentTitle || '', 300) || fileName;
  const cleanSectionCount = Math.min(1000, Math.max(0, Math.round(params.sectionCount)));
  const cleanCaseCount = Math.min(5000, selectedCases.length);
  const cleanRawTextLength = Math.min(10000000, Math.max(0, Math.round(params.rawTextLength)));

  const fileRef = doc(db, 'auditFiles', fileId);
  const filePayload = {
    fileName,
    fileSize: cleanFileSize,
    documentTitle: cleanDocTitle,
    auditYear: year,
    sectionCount: cleanSectionCount,
    caseCount: cleanCaseCount,
    rawTextLength: cleanRawTextLength,
    status: 'active' as const,
    uploadedBy: params.uid,
    createdAt: serverTimestamp(),
  };

  const fileRecord: AuditFileRecord = {
    id: fileId,
    fileName,
    fileSize: cleanFileSize,
    documentTitle: cleanDocTitle,
    auditYear: year,
    sectionCount: cleanSectionCount,
    caseCount: cleanCaseCount,
    rawTextLength: cleanRawTextLength,
    status: 'active',
    uploadedBy: params.uid,
    createdAt: nowTs,
  };

  const buildCaseEntry = (c: DraftAuditCase) => {
    const caseId = createSafeId('case');
    const caseYear = Math.min(2100, Math.max(2000, Math.round(c.auditYear || year)));
    const category = sanitizeCategory(c.category);
    const keywords = sanitizeKeywords(c.keywords);
    const title = clampString(c.title || '', 300) || '제목 미지정 감사사례';
    const legalBasis = clampString(c.legalBasis || '', 15000);
    const findingDetails = clampString(c.findingDetails || '', 30000);
    const subItems = sanitizeSubItems(c.subItems);
    const footnotes = sanitizeFootnotes(c.footnotes);
    const caseNumber = clampString(c.caseNumber || '', 80);
    const aiSummary = clampString(c.aiSummary || '', 1000);

    // Store empty searchText to avoid duplicating full text in Firestore
    // (SearchPortal builds the normalized index from source fields on the client).
    const payload = {
      fileId,
      fileName,
      caseNumber,
      title,
      auditYear: caseYear,
      category,
      legalBasis,
      findingDetails,
      subItems,
      footnotes,
      keywords,
      searchText: '',
      aiSummary,
      status: c.status,
      createdBy: params.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const record: AuditCaseRecord = {
      id: caseId,
      fileId,
      fileName,
      caseNumber,
      title,
      auditYear: caseYear,
      category,
      legalBasis,
      findingDetails,
      subItems,
      footnotes,
      keywords,
      searchText: '',
      aiSummary,
      status: c.status,
      createdBy: params.uid,
      createdAt: nowTs,
      updatedAt: nowTs,
    };

    return { caseId, payload, record };
  };

  // Keep every batch well under Firestore's 500-operation limit.
  // First batch writes the parent auditFiles doc + up to 399 auditCases docs.
  let offset = 0;
  let savedCount = 0;
  const savedRecords: AuditCaseRecord[] = [];
  try {
    while (offset < selectedCases.length) {
      const isFirstBatch = offset === 0;
      const maxCasesInBatch = isFirstBatch ? 399 : 400;
      const chunk = selectedCases.slice(offset, offset + maxCasesInBatch);
      const batch = writeBatch(db);
      const chunkRecords: AuditCaseRecord[] = [];

      if (isFirstBatch) {
        batch.set(fileRef, filePayload);
      }
      for (const c of chunk) {
        const entry = buildCaseEntry(c);
        batch.set(doc(db, 'auditCases', entry.caseId), entry.payload);
        chunkRecords.push(entry.record);
      }

      await batch.commit();
      savedCount += chunk.length;
      savedRecords.push(...chunkRecords);
      offset += chunk.length;
    }

    invalidatePublishedCasesCache();
    return { fileId, savedCount, fileRecord, caseRecords: savedRecords };
  } catch (error) {
    if (savedCount > 0) {
      invalidatePublishedCasesCache();
    }
    handleFirestoreError(error, OperationType.WRITE, 'auditFiles / auditCases');
  }
}

export async function addManualAuditCase(params: {
  fileId: string;
  fileName: string;
  draft: DraftAuditCase;
  uid: string;
}): Promise<AuditCaseRecord> {
  const nowTs = Timestamp.now();
  const caseId = createSafeId('case');
  const path = `auditCases/${caseId}`;
  const year = Math.min(2100, Math.max(2000, Math.round(params.draft.auditYear || new Date().getFullYear())));
  const category = sanitizeCategory(params.draft.category);
  const keywords = sanitizeKeywords(params.draft.keywords);
  const title = clampString(params.draft.title || '신규 감사사례', 300);
  const legalBasis = clampString(params.draft.legalBasis || '', 15000);
  const findingDetails = clampString(params.draft.findingDetails || '', 30000);
  const subItems = sanitizeSubItems(params.draft.subItems);
  const footnotes = sanitizeFootnotes(params.draft.footnotes);
  const caseNumber = clampString(params.draft.caseNumber || '', 80);
  const fileName = clampString(params.fileName, 255);
  const aiSummary = clampString(params.draft.aiSummary || '', 1000);

  try {
    await setDoc(doc(db, 'auditCases', caseId), {
      fileId: params.fileId,
      fileName,
      caseNumber,
      title,
      auditYear: year,
      category,
      legalBasis,
      findingDetails,
      subItems,
      footnotes,
      keywords,
      searchText: '',
      aiSummary,
      status: params.draft.status,
      createdBy: params.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    invalidatePublishedCasesCache();
    return {
      id: caseId,
      fileId: params.fileId,
      fileName,
      caseNumber,
      title,
      auditYear: year,
      category,
      legalBasis,
      findingDetails,
      subItems,
      footnotes,
      keywords,
      searchText: '',
      aiSummary,
      status: params.draft.status,
      createdBy: params.uid,
      createdAt: nowTs,
      updatedAt: nowTs,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateAuditCase(
  caseRecord: AuditCaseRecord,
  updates: {
    caseNumber?: string;
    title?: string;
    auditYear?: number;
    category?: AuditCategory;
    legalBasis?: string;
    findingDetails?: string;
    subItems?: AuditSubItem[];
    footnotes?: AuditFootnote[];
    keywords?: string[];
    aiSummary?: string;
    status?: CaseStatus;
  }
): Promise<AuditCaseRecord> {
  const path = `auditCases/${caseRecord.id}`;
  const caseNumber = clampString(updates.caseNumber ?? caseRecord.caseNumber, 80);
  const title = clampString(updates.title ?? caseRecord.title, 300);
  const auditYear = Math.min(2100, Math.max(2000, Math.round(updates.auditYear ?? caseRecord.auditYear)));
  const category = sanitizeCategory(updates.category ?? caseRecord.category);
  const legalBasis = clampString(updates.legalBasis ?? caseRecord.legalBasis, 15000);
  const findingDetails = clampString(updates.findingDetails ?? caseRecord.findingDetails, 30000);
  const subItems = sanitizeSubItems(updates.subItems ?? caseRecord.subItems);
  const footnotes = sanitizeFootnotes(updates.footnotes ?? caseRecord.footnotes);
  const keywords = sanitizeKeywords(updates.keywords ?? caseRecord.keywords);
  const aiSummary = clampString(updates.aiSummary ?? caseRecord.aiSummary ?? '', 1000);
  const status = updates.status ?? caseRecord.status;

  try {
    await updateDoc(doc(db, 'auditCases', caseRecord.id), {
      caseNumber,
      title,
      auditYear,
      category,
      legalBasis,
      findingDetails,
      subItems,
      footnotes,
      keywords,
      searchText: '',
      aiSummary,
      status,
      updatedAt: serverTimestamp(),
    });
    invalidatePublishedCasesCache();
    return {
      ...caseRecord,
      caseNumber,
      title,
      auditYear,
      category,
      legalBasis,
      findingDetails,
      subItems,
      footnotes,
      keywords,
      searchText: '',
      aiSummary,
      status,
      updatedAt: Timestamp.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function batchSaveCaseAiSummaries(
  entries: Array<{ id: string; aiSummary: string }>
): Promise<number> {
  const validEntries = entries.filter(
    (e) => e.id && e.aiSummary && e.aiSummary.trim().length > 0
  );
  if (validEntries.length === 0) return 0;

  const chunkSize = 400;
  let updatedCount = 0;

  for (let i = 0; i < validEntries.length; i += chunkSize) {
    const chunk = validEntries.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const entry of chunk) {
      batch.update(doc(db, 'auditCases', entry.id), {
        aiSummary: clampString(entry.aiSummary.trim(), 1000),
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
      updatedCount += chunk.length;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'auditCases');
    }
  }

  if (updatedCount > 0) {
    invalidatePublishedCasesCache();
  }
  return updatedCount;
}

export async function saveCaseQuiz(
  caseId: string,
  quiz: AuditCaseQuiz
): Promise<AuditCaseQuiz> {
  const sanitized = sanitizeCaseQuiz(quiz);
  if (!sanitized) {
    throw new Error('퀴즈 형식이 올바르지 않습니다. 질문·보기·정답·해설을 모두 확인해 주세요.');
  }
  const path = `auditCases/${caseId}`;
  try {
    await updateDoc(doc(db, 'auditCases', caseId), {
      quiz: sanitized,
      updatedAt: serverTimestamp(),
    });
    invalidatePublishedCasesCache();
    return sanitized;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCaseQuiz(caseId: string): Promise<void> {
  const path = `auditCases/${caseId}`;
  try {
    await updateDoc(doc(db, 'auditCases', caseId), {
      quiz: deleteField(),
      updatedAt: serverTimestamp(),
    });
    invalidatePublishedCasesCache();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function batchSaveCaseQuizzes(
  entries: Array<{ id: string; quiz: AuditCaseQuiz }>
): Promise<number> {
  const validEntries: Array<{ id: string; quiz: AuditCaseQuiz }> = [];
  for (const entry of entries) {
    if (!entry.id) continue;
    const sanitized = sanitizeCaseQuiz(entry.quiz);
    if (sanitized) {
      validEntries.push({ id: entry.id, quiz: sanitized });
    }
  }
  if (validEntries.length === 0) return 0;

  const chunkSize = 400;
  let updatedCount = 0;

  for (let i = 0; i < validEntries.length; i += chunkSize) {
    const chunk = validEntries.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const entry of chunk) {
      batch.update(doc(db, 'auditCases', entry.id), {
        quiz: entry.quiz,
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
      updatedCount += chunk.length;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'auditCases');
    }
  }

  if (updatedCount > 0) {
    invalidatePublishedCasesCache();
  }
  return updatedCount;
}

export async function deleteAuditCase(caseId: string): Promise<void> {
  const path = `auditCases/${caseId}`;
  try {
    await deleteDoc(doc(db, 'auditCases', caseId));
    invalidatePublishedCasesCache();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateAuditFileMeta(
  fileId: string,
  updates: {
    documentTitle?: string;
    auditYear?: number;
    caseCount?: number;
    status?: FileStatus;
  }
): Promise<void> {
  const path = `auditFiles/${fileId}`;
  const payload: Record<string, unknown> = {};
  if (updates.documentTitle !== undefined) {
    payload.documentTitle = clampString(updates.documentTitle, 300);
  }
  if (updates.auditYear !== undefined) {
    payload.auditYear = Math.min(2100, Math.max(2000, Math.round(updates.auditYear)));
  }
  if (updates.caseCount !== undefined) {
    payload.caseCount = Math.min(5000, Math.max(0, Math.round(updates.caseCount)));
  }
  if (updates.status !== undefined) {
    payload.status = updates.status;
  }

  try {
    await updateDoc(doc(db, 'auditFiles', fileId), payload);
    invalidatePublishedCasesCache();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAuditFileAndCases(
  fileId: string,
  linkedCaseIds: string[]
): Promise<void> {
  const uniqueCaseIds = Array.from(new Set(linkedCaseIds)).filter((id) => id.length > 0);
  const chunkSize = 400;
  let deletedAny = false;

  try {
    if (uniqueCaseIds.length === 0) {
      await deleteDoc(doc(db, 'auditFiles', fileId));
    } else {
      for (let i = 0; i < uniqueCaseIds.length; i += chunkSize) {
        const chunk = uniqueCaseIds.slice(i, i + chunkSize);
        const isLastChunk = i + chunk.length >= uniqueCaseIds.length;
        const batch = writeBatch(db);
        for (const cid of chunk) {
          batch.delete(doc(db, 'auditCases', cid));
        }
        if (isLastChunk) {
          batch.delete(doc(db, 'auditFiles', fileId));
        }
        await batch.commit();
        deletedAny = true;
      }
    }
    invalidatePublishedCasesCache();
  } catch (error) {
    if (deletedAny) {
      invalidatePublishedCasesCache();
    }
    handleFirestoreError(error, OperationType.DELETE, `auditFiles/${fileId}`);
  }
}

export async function addDelegatedAdmin(params: {
  targetUid: string;
  label: string;
  grantedByUid: string;
}): Promise<'created' | 'updated'> {
  const uid = params.targetUid.trim();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) {
    throw new Error('유효한 Firebase UID 형식(영문, 숫자, _, -)을 입력해 주세요.');
  }
  const cleanLabel = clampString(params.label || '관리자', 120) || '관리자';
  const path = `admins/${uid}`;
  const adminRef = doc(db, 'admins', uid);
  try {
    const existingSnap = await getDoc(adminRef);
    if (existingSnap.exists()) {
      await updateDoc(adminRef, { label: cleanLabel });
      return 'updated';
    }
    await setDoc(adminRef, {
      uid,
      label: cleanLabel,
      grantedBy: params.grantedByUid,
      createdAt: serverTimestamp(),
    });
    return 'created';
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeDelegatedAdmin(targetUid: string): Promise<void> {
  const path = `admins/${targetUid}`;
  try {
    await deleteDoc(doc(db, 'admins', targetUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function getUserFavoriteDocId(uid: string, caseId: string): string {
  return `${uid}_${caseId}`;
}

export function subscribeUserFavorites(
  uid: string,
  onData: (caseIds: string[]) => void,
  onError: (error: Error) => void
): Unsubscribe {
  const path = 'userFavorites';
  const q = query(collection(db, path), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const entries = snapshot.docs
        .map((d) => {
          const raw = d.data() as {
            caseId?: unknown;
            createdAt?: { toMillis?: () => number } | null;
          };
          return {
            caseId: typeof raw.caseId === 'string' ? raw.caseId : '',
            createdAtMs: raw.createdAt?.toMillis?.() || 0,
          };
        })
        .filter((e) => e.caseId.length > 0);

      entries.sort((a, b) => a.createdAtMs - b.createdAtMs);
      onData(entries.map((e) => e.caseId));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function addUserFavorite(uid: string, caseId: string): Promise<void> {
  const docId = getUserFavoriteDocId(uid, caseId);
  const path = `userFavorites/${docId}`;
  try {
    await setDoc(doc(db, 'userFavorites', docId), {
      userId: uid,
      caseId,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeUserFavorite(uid: string, caseId: string): Promise<void> {
  const docId = getUserFavoriteDocId(uid, caseId);
  const path = `userFavorites/${docId}`;
  try {
    await deleteDoc(doc(db, 'userFavorites', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function mergeUserFavorites(uid: string, caseIds: string[]): Promise<void> {
  const validIds = Array.from(new Set(caseIds)).filter((id) =>
    /^[a-zA-Z0-9_-]{1,128}$/.test(id) && `${uid}_${id}`.length <= 128
  );
  if (validIds.length === 0) return;

  const chunkSize = 400;
  for (let i = 0; i < validIds.length; i += chunkSize) {
    const chunk = validIds.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const caseId of chunk) {
      const docId = getUserFavoriteDocId(uid, caseId);
      batch.set(doc(db, 'userFavorites', docId), {
        userId: uid,
        caseId,
        createdAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'userFavorites');
    }
  }
}

export async function clearUserFavorites(uid: string, caseIds: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(caseIds)).filter((id) => id.length > 0);
  if (uniqueIds.length === 0) return;

  const chunkSize = 400;
  for (let i = 0; i < uniqueIds.length; i += chunkSize) {
    const chunk = uniqueIds.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const caseId of chunk) {
      const docId = getUserFavoriteDocId(uid, caseId);
      batch.delete(doc(db, 'userFavorites', docId));
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'userFavorites');
    }
  }
}

export interface CloudQuizStatsSnapshot {
  stats: QuizStats;
  hasCloudDoc: boolean;
}

export function subscribeUserQuizStats(
  uid: string,
  onData: (snapshotData: CloudQuizStatsSnapshot) => void,
  onError: (error: Error) => void
): Unsubscribe {
  const path = `userQuizStats/${uid}`;
  const docRef = doc(db, 'userQuizStats', uid);
  return onSnapshot(
    docRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        onData({
          stats: createEmptyQuizStats(),
          hasCloudDoc: false,
        });
        return;
      }
      const normalized = normalizeQuizStats(snapshot.data() as Partial<QuizStats>);
      onData({
        stats: normalized,
        hasCloudDoc: true,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function saveUserQuizStats(
  uid: string,
  stats: QuizStats,
  docExists: boolean
): Promise<void> {
  const path = `userQuizStats/${uid}`;
  const docRef = doc(db, 'userQuizStats', uid);
  const normalized = normalizeQuizStats(stats);
  const mutableFields = {
    totalAnswered: normalized.totalAnswered,
    totalCorrect: normalized.totalCorrect,
    currentStreak: normalized.currentStreak,
    bestStreak: normalized.bestStreak,
    todayDateKey: normalized.todayDateKey,
    todayAnswered: normalized.todayAnswered,
    todayCorrect: normalized.todayCorrect,
    completedRounds: normalized.completedRounds,
    perfectRounds: normalized.perfectRounds,
    solvedIds: normalized.solvedIds,
    updatedAt: serverTimestamp(),
  };

  try {
    if (docExists) {
      try {
        await updateDoc(docRef, mutableFields);
        return;
      } catch (err) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code || '')
            : '';
        if (code !== 'not-found') {
          throw err;
        }
      }
    }

    await setDoc(docRef, {
      userId: uid,
      ...mutableFields,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function clearUserQuizStats(uid: string): Promise<void> {
  const path = `userQuizStats/${uid}`;
  try {
    await deleteDoc(doc(db, 'userQuizStats', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}


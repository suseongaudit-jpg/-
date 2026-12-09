import type { AuditCaseQuiz, AuditSubItem } from '../types/audit';
import { auth } from './firebase';
import { clampString, convertRichTableTokensToReadableText } from './hwpxParser';

const SUMMARY_CACHE_KEY = 'suseong_audit_ai_summary_cache_v1';
const SUMMARY_CACHE_MAX_ENTRIES = 200;
const SUMMARY_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

interface CachedSummaryEntry {
  text: string;
  savedAt: number;
}

function readSummaryCacheMap(): Record<string, CachedSummaryEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(SUMMARY_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const now = Date.now();
    const result: Record<string, CachedSummaryEntry> = {};
    for (const [id, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        entry &&
        typeof entry === 'object' &&
        typeof (entry as CachedSummaryEntry).text === 'string' &&
        typeof (entry as CachedSummaryEntry).savedAt === 'number' &&
        (entry as CachedSummaryEntry).text.length > 0 &&
        now - (entry as CachedSummaryEntry).savedAt < SUMMARY_CACHE_TTL_MS
      ) {
        result[id] = {
          text: (entry as CachedSummaryEntry).text,
          savedAt: (entry as CachedSummaryEntry).savedAt,
        };
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function getCachedAiSummary(caseId: string): string | null {
  if (!caseId) return null;
  const map = readSummaryCacheMap();
  return map[caseId]?.text ?? null;
}

export function saveCachedAiSummary(caseId: string, summary: string): void {
  if (typeof window === 'undefined' || !caseId || !summary.trim()) return;
  try {
    const map = readSummaryCacheMap();
    map[caseId] = {
      text: clampString(summary.trim(), 1000),
      savedAt: Date.now(),
    };
    const entries = Object.entries(map);
    if (entries.length > SUMMARY_CACHE_MAX_ENTRIES) {
      entries.sort((a, b) => b[1].savedAt - a[1].savedAt);
      const trimmed = Object.fromEntries(entries.slice(0, SUMMARY_CACHE_MAX_ENTRIES));
      window.localStorage.setItem(SUMMARY_CACHE_KEY, JSON.stringify(trimmed));
    } else {
      window.localStorage.setItem(SUMMARY_CACHE_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore localStorage quota/private mode errors
  }
}

export function cleanTextForAi(raw: string): string {
  return convertRichTableTokensToReadableText(raw || '')
    .replace(/\[주\d+\]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildCaseSections(
  params: {
    legalBasis: string;
    findingDetails: string;
    subItems?: AuditSubItem[];
  },
  maxPerField = 12000,
  maxSubItems = 20
) {
  const rawSections =
    params.subItems && params.subItems.length > 0
      ? params.subItems.slice(0, maxSubItems).map((sub) => ({
          subtitle: clampString(sub.subtitle || '', 300),
          legalBasis: clampString(cleanTextForAi(sub.legalBasis), maxPerField),
          findingDetails: clampString(cleanTextForAi(sub.findingDetails), maxPerField),
        }))
      : [
          {
            legalBasis: clampString(cleanTextForAi(params.legalBasis), maxPerField),
            findingDetails: clampString(cleanTextForAi(params.findingDetails), maxPerField),
          },
        ];

  return rawSections.filter((s) => s.legalBasis.length > 0 || s.findingDetails.length > 0);
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 65000
): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      credentials: 'same-origin',
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timer);
  }
}

async function buildAdminAuthHeaders(forceRefresh = false): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('관리자 로그인이 필요합니다. 로그인 후 다시 시도해 주세요.');
  }
  const token = await user.getIdToken(forceRefresh);
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

async function fetchAdminJsonWithRefresh<T extends { authExpired?: boolean }>(
  url: string,
  payload: unknown,
  timeoutMs = 65000
): Promise<{ res: globalThis.Response; data: T | null; isHtml: boolean }> {
  const headers = await buildAdminAuthHeaders(false);
  const body = JSON.stringify(payload);
  let res = await fetchWithTimeout(url, { method: 'POST', headers, body }, timeoutMs);
  let parsed = await parseJsonApiResponse<T>(res);

  if (res.status === 401 && parsed.data?.authExpired && auth.currentUser) {
    const freshHeaders = await buildAdminAuthHeaders(true);
    res = await fetchWithTimeout(url, { method: 'POST', headers: freshHeaders, body }, timeoutMs);
    parsed = await parseJsonApiResponse<T>(res);
  }

  return { res, ...parsed };
}

interface ParsedApiResult<T> {
  data: T | null;
  isHtml: boolean;
}

async function parseJsonApiResponse<T>(
  res: globalThis.Response
): Promise<ParsedApiResult<T>> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text().catch(() => '');
  const trimmed = rawText.trimStart();
  const looksLikeHtml =
    trimmed.startsWith('<') || contentType.includes('text/html');

  if (!rawText || looksLikeHtml) {
    return { data: null, isHtml: looksLikeHtml };
  }

  try {
    return { data: JSON.parse(rawText) as T, isHtml: false };
  } catch {
    return { data: null, isHtml: false };
  }
}

export async function fetchAiSummaryForCase(params: {
  caseId?: string;
  skipCache?: boolean;
  title: string;
  legalBasis: string;
  findingDetails: string;
  subItems?: AuditSubItem[];
}): Promise<string> {
  if (params.caseId && !params.skipCache) {
    const cached = getCachedAiSummary(params.caseId);
    if (cached) {
      return cached;
    }
  }

  const sections = buildCaseSections(params, 12000, 20);
  if (sections.length === 0) {
    return '';
  }

  let res: globalThis.Response;
  try {
    res = await fetchWithTimeout('/api/summarize', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        title: clampString(params.title || '', 300),
        sections,
      }),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('AI 핵심요약 요청 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.');
    }
    throw err;
  }

  const { data, isHtml } = await parseJsonApiResponse<{
    summary?: string;
    error?: string;
  }>(res);

  if (isHtml) {
    throw new Error(
      'AI 요약 서버가 일시적으로 재시작 중이거나 응답 형식이 올바르지 않습니다. 페이지를 새로고침한 뒤 다시 시도해 주세요.'
    );
  }

  if (!res.ok || !data?.summary) {
    throw new Error(
      data?.error || 'AI 핵심요약을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.'
    );
  }

  const cleanSummary = clampString(data.summary.trim(), 1000);
  if (params.caseId && cleanSummary) {
    saveCachedAiSummary(params.caseId, cleanSummary);
  }
  return cleanSummary;
}

export interface BatchSummaryTarget {
  id: string;
  title: string;
  legalBasis: string;
  findingDetails: string;
  subItems?: AuditSubItem[];
}

interface BatchApiResponse {
  summaries?: Array<{ id: string; summary: string }>;
  error?: string;
  fatal?: boolean;
  authExpired?: boolean;
  retryable?: boolean;
  retryAfterMs?: number;
}

export async function fetchAiSummariesBatch(
  targets: BatchSummaryTarget[],
  onProgress?: (done: number, total: number) => void,
  onChunkSuccess?: (
    entries: Array<{ id: string; aiSummary: string }>
  ) => Promise<void> | void
): Promise<{
  summaries: Map<string, string>;
  errorMessage: string | null;
}> {
  const validTargets = targets
    .map((t) => ({
      id: t.id,
      title: clampString(t.title || '', 300),
      sections: buildCaseSections(t, 1800, 6),
    }))
    .filter((t) => t.sections.length > 0);

  const summaries = new Map<string, string>();
  if (validTargets.length === 0) {
    return { summaries, errorMessage: null };
  }

  const chunkSize = 3;
  let done = 0;
  let lastError: string | null = null;
  let consecutiveFailures = 0;

  for (let i = 0; i < validTargets.length; i += chunkSize) {
    if (i > 0) {
      await new Promise((resolve) => setTimeout(resolve, 850));
    }

    const chunk = validTargets.slice(i, i + chunkSize);
    const rawChunk = targets.filter((t) => chunk.some((c) => c.id === t.id));
    let shouldAbortBatch = false;
    let chunkSucceeded = false;
    let pendingRetryDelayMs = 1800;

    for (let clientAttempt = 1; clientAttempt <= 2 && !chunkSucceeded; clientAttempt++) {
      if (clientAttempt > 1) {
        await new Promise((resolve) => setTimeout(resolve, pendingRetryDelayMs));
      }

      try {
        const { res, data, isHtml } = await fetchAdminJsonWithRefresh<BatchApiResponse>(
          '/api/summarize-batch',
          { cases: chunk }
        );

        if (isHtml) {
          lastError =
            'AI 요약 서버가 일시적으로 혼잡하거나 응답이 지연되고 있습니다. 잠시 후 다시 시도해 주세요.';
          pendingRetryDelayMs = 2000;
          if (clientAttempt === 2) {
            consecutiveFailures += 1;
            if (summaries.size === 0 || consecutiveFailures >= 2) {
              shouldAbortBatch = true;
            }
          }
          continue;
        }

        if (!res.ok || !data || !Array.isArray(data.summaries)) {
          lastError =
            data?.error ||
            `AI 핵심요약 일괄 생성 중 오류가 발생했습니다. (HTTP ${res.status})`;
          const isFatal = Boolean(data?.fatal) || res.status === 401 || res.status === 403;
          const canRetry = !isFatal && (Boolean(data?.retryable) || res.status === 429 || res.status >= 500);
          pendingRetryDelayMs =
            typeof data?.retryAfterMs === 'number'
              ? Math.min(15000, Math.max(2000, data.retryAfterMs))
              : 1800;

          if (isFatal || !canRetry || clientAttempt === 2) {
            consecutiveFailures += 1;
            if (isFatal || consecutiveFailures >= 2 || (summaries.size === 0 && clientAttempt === 2)) {
              shouldAbortBatch = true;
            }
            break;
          }
          continue;
        }

        const chunkEntries: Array<{ id: string; aiSummary: string }> = [];
        const returnedIds = new Set<string>();
        for (const item of data.summaries) {
          if (item.id && item.summary) {
            const cleanSummary = clampString(item.summary.trim(), 1000);
            if (cleanSummary) {
              summaries.set(item.id, cleanSummary);
              returnedIds.add(item.id);
              chunkEntries.push({ id: item.id, aiSummary: cleanSummary });
            }
          }
        }

        if (chunkEntries.length > 0) {
          // Rescue any single item omitted by Gemini inside an otherwise successful batch chunk
          const missingTargets = rawChunk.filter((t) => !returnedIds.has(t.id));
          for (const missing of missingTargets) {
            try {
              const rescued = await fetchAiSummaryForCase({
                title: missing.title,
                legalBasis: missing.legalBasis,
                findingDetails: missing.findingDetails,
                subItems: missing.subItems,
              });
              if (rescued) {
                const cleanRescued = clampString(rescued.trim(), 1000);
                summaries.set(missing.id, cleanRescued);
                chunkEntries.push({ id: missing.id, aiSummary: cleanRescued });
              }
            } catch {
              // Keep partial batch progress if single rescue fails
            }
          }

          chunkSucceeded = true;
          consecutiveFailures = 0;
          lastError = null;
          await onChunkSuccess?.(chunkEntries);
        } else {
          lastError = 'AI 요약 응답에서 유효한 요약 결과를 받지 못했습니다.';
          if (clientAttempt === 2) {
            consecutiveFailures += 1;
            if (consecutiveFailures >= 2) {
              shouldAbortBatch = true;
            }
          }
        }
      } catch (err) {
        lastError =
          err instanceof DOMException && err.name === 'AbortError'
            ? 'AI 핵심요약 서버 응답 시간이 초과되었습니다.'
            : err instanceof Error
            ? err.message
            : 'AI 핵심요약 요청 중 네트워크 오류가 발생했습니다.';
        if (clientAttempt === 2) {
          consecutiveFailures += 1;
          if (summaries.size === 0 || consecutiveFailures >= 2) {
            shouldAbortBatch = true;
          }
        }
      }
    }

    done = Math.min(validTargets.length, i + chunk.length);
    onProgress?.(done, validTargets.length);

    if (shouldAbortBatch) {
      break;
    }
  }

  return { summaries, errorMessage: lastError };
}

interface QuizBatchApiRow {
  id?: string;
  type?: string;
  question?: string;
  options?: string[];
  answerIndex?: number;
  explanation?: string;
}

interface QuizBatchApiResponse {
  quizzes?: QuizBatchApiRow[];
  error?: string;
  fatal?: boolean;
  authExpired?: boolean;
  retryable?: boolean;
  retryAfterMs?: number;
}

function normalizeClientQuiz(row: QuizBatchApiRow): AuditCaseQuiz | null {
  const question = clampString(String(row.question ?? '').trim(), 500);
  const explanation = clampString(String(row.explanation ?? '').trim(), 800);
  if (!question || !explanation) return null;

  const idx = Number(row.answerIndex);
  if (!Number.isFinite(idx)) return null;
  const answerIndex = Math.trunc(idx);
  if (answerIndex !== 0 && answerIndex !== 1) return null;

  return {
    type: 'ox',
    question,
    options: ['O (맞다)', 'X (틀리다)'],
    answerIndex,
    explanation,
  };
}

export async function fetchQuizForSingleCase(
  target: BatchSummaryTarget
): Promise<AuditCaseQuiz> {
  const sections = buildCaseSections(target, 3500, 6);
  if (sections.length === 0) {
    throw new Error('퀴즈를 생성할 감사사례 본문이 없습니다.');
  }

  let res: globalThis.Response;
  let data: QuizBatchApiResponse | null;
  let isHtml: boolean;
  try {
    const result = await fetchAdminJsonWithRefresh<QuizBatchApiResponse>(
      '/api/generate-quiz-batch',
      {
        mode: 'ox',
        cases: [
          {
            id: target.id,
            title: clampString(target.title || '', 300),
            sections,
          },
        ],
      },
      95000
    );
    res = result.res;
    data = result.data;
    isHtml = result.isHtml;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('AI 퀴즈 생성 요청 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.');
    }
    throw err;
  }
  if (isHtml) {
    throw new Error(
      'AI 서버가 일시적으로 재시작 중이거나 응답 형식이 올바르지 않습니다. 잠시 후 다시 시도해 주세요.'
    );
  }
  if (!res.ok || !data || !Array.isArray(data.quizzes) || data.quizzes.length === 0) {
    throw new Error(
      data?.error || 'AI 퀴즈를 생성하지 못했습니다. 잠시 후 다시 시도해 주세요.'
    );
  }

  const matched = data.quizzes.find((q) => q.id === target.id) || data.quizzes[0];
  const quiz = normalizeClientQuiz(matched);
  if (!quiz) {
    throw new Error('생성된 AI 퀴즈 형식이 올바르지 않습니다. 다시 시도해 주세요.');
  }
  return quiz;
}

export async function fetchCaseQuizzesBatch(
  targets: BatchSummaryTarget[],
  options: {
    cancelRef?: { current: boolean };
    onProgress?: (done: number, total: number) => void;
    onChunkSuccess?: (
      entries: Array<{ id: string; quiz: AuditCaseQuiz }>
    ) => Promise<void> | void;
  } = {}
): Promise<{
  quizzes: Map<string, AuditCaseQuiz>;
  errorMessage: string | null;
  cancelled: boolean;
}> {
  const mode = 'ox';
  const validTargets = targets
    .map((t) => ({
      id: t.id,
      title: clampString(t.title || '', 300),
      sections: buildCaseSections(t, 2600, 6),
    }))
    .filter((t) => t.sections.length > 0);

  const quizzes = new Map<string, AuditCaseQuiz>();
  if (validTargets.length === 0) {
    return { quizzes, errorMessage: null, cancelled: false };
  }

  const chunkSize = 3;
  let done = 0;
  let lastError: string | null = null;
  let consecutiveFailures = 0;
  let cancelled = false;

  for (let i = 0; i < validTargets.length; i += chunkSize) {
    if (options.cancelRef?.current) {
      cancelled = true;
      break;
    }
    if (i > 0) {
      await new Promise((resolve) => setTimeout(resolve, 900));
      if (options.cancelRef?.current) {
        cancelled = true;
        break;
      }
    }

    const chunk = validTargets.slice(i, i + chunkSize);
    let shouldAbortBatch = false;
    let chunkSucceeded = false;
    let pendingRetryDelayMs = 1800;

    for (let clientAttempt = 1; clientAttempt <= 2 && !chunkSucceeded; clientAttempt++) {
      if (options.cancelRef?.current) {
        cancelled = true;
        break;
      }
      if (clientAttempt > 1) {
        await new Promise((resolve) => setTimeout(resolve, pendingRetryDelayMs));
      }

      try {
        const { res, data, isHtml } = await fetchAdminJsonWithRefresh<QuizBatchApiResponse>(
          '/api/generate-quiz-batch',
          { mode, cases: chunk },
          95000
        );
        if (isHtml) {
          lastError =
            'AI 서버가 일시적으로 혼잡하거나 응답이 지연되고 있습니다. 잠시 후 다시 시도해 주세요.';
          pendingRetryDelayMs = 2000;
          if (clientAttempt === 2) {
            consecutiveFailures += 1;
            if (quizzes.size === 0 || consecutiveFailures >= 2) {
              shouldAbortBatch = true;
            }
          }
          continue;
        }

        if (!res.ok || !data || !Array.isArray(data.quizzes)) {
          lastError =
            data?.error ||
            `AI 퀴즈 일괄 생성 중 오류가 발생했습니다. (HTTP ${res.status})`;
          const isFatal = Boolean(data?.fatal) || res.status === 401 || res.status === 403;
          const canRetry =
            !isFatal && (Boolean(data?.retryable) || res.status === 429 || res.status >= 500);
          pendingRetryDelayMs =
            typeof data?.retryAfterMs === 'number'
              ? Math.min(15000, Math.max(2000, data.retryAfterMs))
              : 1800;

          if (isFatal || !canRetry || clientAttempt === 2) {
            consecutiveFailures += 1;
            if (
              isFatal ||
              consecutiveFailures >= 2 ||
              (quizzes.size === 0 && clientAttempt === 2)
            ) {
              shouldAbortBatch = true;
            }
            break;
          }
          continue;
        }

        const chunkEntries: Array<{ id: string; quiz: AuditCaseQuiz }> = [];
        for (const row of data.quizzes) {
          if (!row.id) continue;
          const cleanQuiz = normalizeClientQuiz(row);
          if (cleanQuiz) {
            quizzes.set(row.id, cleanQuiz);
            chunkEntries.push({ id: row.id, quiz: cleanQuiz });
          }
        }

        if (chunkEntries.length > 0) {
          chunkSucceeded = true;
          consecutiveFailures = 0;
          lastError = null;
          await options.onChunkSuccess?.(chunkEntries);
        } else {
          lastError = 'AI 응답에서 유효한 퀴즈 결과를 받지 못했습니다.';
          if (clientAttempt === 2) {
            consecutiveFailures += 1;
            if (consecutiveFailures >= 2) {
              shouldAbortBatch = true;
            }
          }
        }
      } catch (err) {
        lastError =
          err instanceof DOMException && err.name === 'AbortError'
            ? 'AI 퀴즈 생성 서버 응답 시간이 초과되었습니다.'
            : err instanceof Error
            ? err.message
            : 'AI 퀴즈 생성 요청 중 네트워크 오류가 발생했습니다.';
        if (clientAttempt === 2) {
          consecutiveFailures += 1;
          if (quizzes.size === 0 || consecutiveFailures >= 2) {
            shouldAbortBatch = true;
          }
        }
      }
    }

    if (cancelled) break;
    done = Math.min(validTargets.length, i + chunk.length);
    options.onProgress?.(done, validTargets.length);

    if (shouldAbortBatch) {
      break;
    }
  }

  return { quizzes, errorMessage: lastError, cancelled };
}

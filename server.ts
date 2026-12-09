import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MAX_SECTIONS = 20;
const MAX_BATCH_CASES = 10;
const MAX_TOTAL_CHARS = 36000;
const BOOTSTRAP_ADMIN_EMAIL = 'suseongaudit@gmail.com';
const SAFE_UID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface FirebasePublicConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

function loadFirebasePublicConfig(): FirebasePublicConfig {
  try {
    const raw = fs.readFileSync(
      path.resolve(__dirname, 'firebase-applet-config.json'),
      'utf-8'
    );
    const parsed = JSON.parse(raw) as Partial<FirebasePublicConfig>;
    return {
      projectId: typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '',
      firestoreDatabaseId:
        typeof parsed.firestoreDatabaseId === 'string' && parsed.firestoreDatabaseId.trim()
          ? parsed.firestoreDatabaseId.trim()
          : '(default)',
    };
  } catch (err) {
    console.error('[Firebase Config Error] Unable to read firebase-applet-config.json:', err);
    return { projectId: '', firestoreDatabaseId: '(default)' };
  }
}

const FIREBASE_CONFIG = loadFirebasePublicConfig();

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
  lastFetchedAt: number;
}

let certCache: CertCache = { certs: {}, expiresAt: 0, lastFetchedAt: 0 };
let certFetchPromise: Promise<Record<string, string>> | null = null;

async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && now < certCache.expiresAt && Object.keys(certCache.certs).length > 0) {
    return certCache.certs;
  }
  if (forceRefresh && now - certCache.lastFetchedAt < 10_000 && Object.keys(certCache.certs).length > 0) {
    return certCache.certs;
  }
  if (certFetchPromise) {
    return certFetchPromise;
  }

  certFetchPromise = (async () => {
    const res = await fetch(FIREBASE_CERTS_URL, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      throw new Error(`CERT_FETCH_FAILED_${res.status}`);
    }
    const data = (await res.json()) as unknown;
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('CERT_PAYLOAD_INVALID');
    }
    const cleanCerts: Record<string, string> = {};
    for (const [kid, pem] of Object.entries(data as Record<string, unknown>)) {
      if (typeof pem === 'string' && pem.includes('BEGIN CERTIFICATE')) {
        cleanCerts[kid] = pem;
      }
    }
    const cacheControl = res.headers.get('cache-control') || '';
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
    const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 1800;
    const ttlMs = Math.min(6 * 60 * 60 * 1000, Math.max(60 * 1000, maxAgeSec * 1000));
    certCache = {
      certs: cleanCerts,
      expiresAt: Date.now() + ttlMs,
      lastFetchedAt: Date.now(),
    };
    return cleanCerts;
  })();

  try {
    return await certFetchPromise;
  } finally {
    certFetchPromise = null;
  }
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const jsonStr = Buffer.from(segment, 'base64url').toString('utf-8');
    const parsed = JSON.parse(jsonStr) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseUser | null> {
  if (!FIREBASE_CONFIG.projectId) {
    throw new Error('FIREBASE_CONFIG_MISSING');
  }
  if (!token || token.length > 8192) return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, signatureB64] = parts;
  if (!headerB64 || !payloadB64 || !signatureB64) return null;

  const header = decodeBase64UrlJson(headerB64);
  const payload = decodeBase64UrlJson(payloadB64);
  if (!header || !payload) return null;

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return null;
  }
  const kid = header.kid;

  let certs = await getFirebasePublicCerts(false);
  if (!Object.prototype.hasOwnProperty.call(certs, kid)) {
    certs = await getFirebasePublicCerts(true);
  }
  if (!Object.prototype.hasOwnProperty.call(certs, kid)) {
    return null;
  }
  const certPem = certs[kid];

  const signature = Buffer.from(signatureB64, 'base64url');
  if (signature.length === 0) return null;

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  if (!verifier.verify(certPem, signature)) {
    return null;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${FIREBASE_CONFIG.projectId}`;
  const exp = typeof payload.exp === 'number' ? payload.exp : NaN;
  const iat = typeof payload.iat === 'number' ? payload.iat : NaN;
  const authTime =
    payload.auth_time === undefined
      ? null
      : typeof payload.auth_time === 'number'
      ? payload.auth_time
      : NaN;
  const sub = typeof payload.sub === 'string' ? payload.sub : '';

  if (payload.aud !== FIREBASE_CONFIG.projectId) return null;
  if (payload.iss !== expectedIssuer) return null;
  if (!SAFE_UID_PATTERN.test(sub)) return null;
  if (!Number.isFinite(exp) || exp <= nowSec) return null;
  if (!Number.isFinite(iat) || iat > nowSec + 300) return null;
  if (authTime !== null && (!Number.isFinite(authTime) || authTime > nowSec + 300)) return null;

  return {
    uid: sub,
    email: typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '',
    emailVerified: payload.email_verified === true,
  };
}

const DELEGATED_ADMIN_CACHE_TTL_MS = 15_000;
const MAX_ADMIN_CACHE_SIZE = 500;
const delegatedAdminCache = new Map<string, number>();

async function isDelegatedAdminViaFirestore(uid: string, idToken: string): Promise<boolean> {
  if (!SAFE_UID_PATTERN.test(uid)) return false;
  const now = Date.now();
  const cachedUntil = delegatedAdminCache.get(uid);
  if (cachedUntil && now < cachedUntil) {
    return true;
  }

  const url =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_CONFIG.projectId)}` +
    `/databases/${encodeURIComponent(FIREBASE_CONFIG.firestoreDatabaseId)}` +
    `/documents/admins/${encodeURIComponent(uid)}`;

  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(8000),
  });

  if (res.status === 404 || res.status === 403 || res.status === 401) {
    delegatedAdminCache.delete(uid);
    return false;
  }
  if (!res.ok) {
    throw new Error(`ADMIN_LOOKUP_FAILED_${res.status}`);
  }

  const docData = (await res.json()) as {
    fields?: { uid?: { stringValue?: unknown } };
  };
  const verified = docData?.fields?.uid?.stringValue === uid;
  if (verified) {
    if (delegatedAdminCache.size >= MAX_ADMIN_CACHE_SIZE) {
      const oldestKey = delegatedAdminCache.keys().next().value;
      if (oldestKey) delegatedAdminCache.delete(oldestKey);
    }
    delegatedAdminCache.set(uid, now + DELEGATED_ADMIN_CACHE_TTL_MS);
  } else {
    delegatedAdminCache.delete(uid);
  }
  return verified;
}

function extractBearerToken(req: Request): string | null {
  const raw = req.headers.authorization;
  if (typeof raw !== 'string') return null;
  const match = raw.match(/^Bearer\s+([^\s]+)$/i);
  return match ? match[1] : null;
}

async function requireAdminAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      error: '관리자 로그인이 필요합니다. 로그인 후 다시 시도해 주세요.',
      fatal: true,
    });
    return;
  }

  try {
    const user = await verifyFirebaseIdToken(token);
    if (!user || !user.emailVerified) {
      res.status(401).json({
        error: '로그인 인증이 만료되었거나 유효하지 않습니다. 다시 로그인해 주세요.',
        authExpired: true,
        fatal: true,
      });
      return;
    }

    if (user.email === BOOTSTRAP_ADMIN_EMAIL) {
      res.locals.adminUid = user.uid;
      next();
      return;
    }

    const delegated = await isDelegatedAdminViaFirestore(user.uid, token);
    if (!delegated) {
      // Return 401 JSON (reverse-proxy intercepts 403 with HTML)
      res.status(401).json({
        error: '관리자 권한이 없는 계정입니다. 최고 관리자에게 권한 등록을 요청해 주세요.',
        fatal: true,
      });
      return;
    }

    res.locals.adminUid = user.uid;
    next();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[Admin Auth Verification Error]', msg);
    res.status(500).json({
      error: '관리자 권한을 확인하는 중 일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.',
      retryable: true,
    });
  }
}

function getClientIp(req: Request): string {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  return String(ip).slice(0, 128);
}

function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  maxKeys?: number;
  keyFn?: (req: Request, res: Response) => string;
  label: string;
}) {
  const hits = new Map<string, number[]>();
  const maxKeys = options.maxKeys ?? 5000;
  let lastSweepAt = Date.now();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const cutoff = now - options.windowMs;

    if (now - lastSweepAt > options.windowMs || hits.size >= maxKeys) {
      for (const [k, timestamps] of hits.entries()) {
        const active = timestamps.filter((t) => t > cutoff);
        if (active.length === 0) {
          hits.delete(k);
        } else {
          hits.set(k, active);
        }
      }
      if (hits.size >= maxKeys) {
        const overflow = hits.size - maxKeys + 1;
        let removed = 0;
        for (const k of hits.keys()) {
          hits.delete(k);
          removed += 1;
          if (removed >= overflow) break;
        }
      }
      lastSweepAt = now;
    }

    const key = options.keyFn ? options.keyFn(req, res) : getClientIp(req);
    const existing = hits.get(key) || [];
    const recent = existing.filter((t) => t > cutoff);

    if (recent.length >= options.maxRequests) {
      const oldestInWindow = recent[0];
      const retryAfterMs = Math.max(1000, oldestInWindow + options.windowMs - now);
      const retryAfterSec = Math.ceil(retryAfterMs / 1000);
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `단시간에 너무 많은 ${options.label} 요청이 발생했습니다. 약 ${retryAfterSec}초 후 다시 시도해 주세요.`,
        quotaType: 'rate',
        retryable: true,
        retryAfterMs,
      });
      return;
    }

    recent.push(now);
    hits.set(key, recent);
    next();
  };
}

interface SummarizeSectionInput {
  subtitle?: string;
  legalBasis?: string;
  findingDetails?: string;
}

interface BatchCaseInput {
  id?: string;
  title?: string;
  sections?: SummarizeSectionInput[];
}

interface GeneratedCaseQuiz {
  id: string;
  type: 'ox';
  question: string;
  options: ['O (맞다)', 'X (틀리다)'] | ['O (적정)', 'X (부적정)'];
  answerIndex: 0 | 1;
  explanation: string;
}

function getGeminiClient(timeoutMs = 18000): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: timeoutMs,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function normalizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n/g, '\n').trim().slice(0, maxLen);
}

function formatSectionsForPrompt(
  title: string,
  sections: SummarizeSectionInput[],
  maxPerField = 12000
): string {
  const blocks: string[] = [];
  if (title) {
    blocks.push(`제목: ${title}`);
  }

  sections.forEach((sec, idx) => {
    const subtitle = normalizeText(sec.subtitle, 300);
    const legal = normalizeText(sec.legalBasis, maxPerField);
    const finding = normalizeText(sec.findingDetails, maxPerField);
    if (!legal && !finding) return;

    const prefix =
      sections.length > 1 ? `[세부항목 ${idx + 1}${subtitle ? `: ${subtitle}` : ''}]` : '';
    const partLines: string[] = [];
    if (prefix) partLines.push(prefix);
    if (legal) partLines.push(`관계법령 및 판단기준:\n${legal}`);
    if (finding) partLines.push(`감사결과 확인된 문제점:\n${finding}`);
    blocks.push(partLines.join('\n\n'));
  });

  return blocks.join('\n\n---\n\n').slice(0, MAX_TOTAL_CHARS);
}

type GeminiErrorCode =
  | 'key_missing'
  | 'auth_error'
  | 'model_not_found'
  | 'quota_zero'
  | 'quota_daily'
  | 'quota_rate'
  | 'timeout'
  | 'overloaded'
  | 'upstream_internal'
  | 'network_error'
  | 'invalid_argument'
  | 'empty_response'
  | 'invalid_json'
  | 'quality_rejected'
  | 'unknown';

type ModelRole = 'primary' | 'fallback';

interface ModelAttemptError {
  role: ModelRole;
  code: GeminiErrorCode;
  skipped?: boolean;
  retryAfterSec?: number;
}

class GeminiExecutionError extends Error {
  readonly attempts: ModelAttemptError[];
  readonly lastCode: GeminiErrorCode;

  constructor(message: string, attempts: ModelAttemptError[]) {
    super(message);
    this.name = 'GeminiExecutionError';
    this.attempts = attempts;
    this.lastCode = attempts[attempts.length - 1]?.code ?? 'unknown';
  }
}

function getErrorStatus(err: unknown): number | undefined {
  if (err && typeof err === 'object') {
    const candidate = (err as { status?: unknown; statusCode?: unknown }).status ??
      (err as { statusCode?: unknown }).statusCode;
    if (typeof candidate === 'number' && Number.isFinite(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function extractRetryAfterSec(msg: string): number | undefined {
  const match =
    msg.match(/retry\s*(?:in|after)\s*([\d.]+)\s*s/i) ??
    msg.match(/"retryDelay"\s*:\s*"([\d.]+)s"/i);
  if (!match) return undefined;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function isDailyQuotaExhausted(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes('perday') ||
    lower.includes('per_day') ||
    lower.includes('daily') ||
    lower.includes('requests_per_day') ||
    /\brpd\b/.test(lower)
  );
}

function isZeroQuotaError(msg: string): boolean {
  return /limit\s*[:=]\s*0(?:\b|[^\d])|quota_limit_value["']?\s*[:=]\s*["']?0["']?/i.test(msg);
}

function classifyGeminiError(err: unknown): GeminiErrorCode {
  const msg = err instanceof Error ? err.message : String(err);
  const status = getErrorStatus(err);

  if (msg === 'GEMINI_API_KEY_MISSING') return 'key_missing';
  if (
    msg === 'EMPTY_MODEL_RESPONSE' ||
    msg === 'EMPTY_BATCH_RESPONSE' ||
    msg === 'EMPTY_QUIZ_BATCH_RESPONSE'
  ) {
    return 'empty_response';
  }
  if (msg === 'INVALID_BATCH_JSON' || msg === 'INVALID_QUIZ_BATCH_JSON') {
    return 'invalid_json';
  }
  if (msg === 'QUIZ_QUALITY_REJECTED') {
    return 'quality_rejected';
  }
  if (
    status === 401 ||
    status === 403 ||
    /\bPERMISSION_DENIED\b|\bUNAUTHENTICATED\b|\bAPI_KEY_INVALID\b|\b403\b|\b401\b/.test(msg)
  ) {
    return 'auth_error';
  }
  if (status === 404 || /\bNOT_FOUND\b|\b404\b/.test(msg)) {
    return 'model_not_found';
  }
  if (status === 429 || /\b429\b|\bRESOURCE_EXHAUSTED\b/.test(msg)) {
    if (isZeroQuotaError(msg)) return 'quota_zero';
    if (isDailyQuotaExhausted(msg)) return 'quota_daily';
    return 'quota_rate';
  }
  if (
    status === 504 ||
    /\b504\b|\bDEADLINE_EXCEEDED\b|\bETIMEDOUT\b|\bAbortError\b|\baborted\b|\btimed?\s*out\b/i.test(
      msg
    )
  ) {
    return 'timeout';
  }
  if (
    status === 503 ||
    status === 502 ||
    /\b503\b|\b502\b|\bUNAVAILABLE\b|overloaded|high demand/i.test(msg)
  ) {
    return 'overloaded';
  }
  if (status === 400 || /\b400\b|\bINVALID_ARGUMENT\b/.test(msg)) {
    return 'invalid_argument';
  }
  if (status === 500 || /\b500\b|\bINTERNAL\b/.test(msg)) {
    return 'upstream_internal';
  }
  if (/fetch failed|ECONNRESET|ENOTFOUND|ECONNREFUSED|UND_ERR_/i.test(msg)) {
    return 'network_error';
  }
  return 'unknown';
}

function isQuotaCode(code: GeminiErrorCode): boolean {
  return code === 'quota_zero' || code === 'quota_daily' || code === 'quota_rate';
}

function isRetryableGeminiCode(code: GeminiErrorCode): boolean {
  return (
    code === 'quota_rate' ||
    code === 'overloaded' ||
    code === 'upstream_internal' ||
    code === 'timeout' ||
    code === 'network_error'
  );
}

function getBackoffMs(msg: string, code: GeminiErrorCode, attempt: number): number {
  const parsedSec = extractRetryAfterSec(msg);
  if (parsedSec !== undefined && parsedSec <= 12) {
    return Math.ceil(parsedSec * 1000) + 300;
  }
  return code === 'quota_rate' ? 1500 * attempt : 600 * attempt;
}

const SINGLE_SYSTEM_INSTRUCTION =
  '당신은 대한민국 공공기관 감사보고서 요약 전문가입니다. ' +
  '제시된 감사사례의 [관계법령 및 판단기준]과 [감사결과 확인된 문제점]의 핵심 내용을 한국어 1~2문장(1줄~2줄 분량)으로 간결하고 명확하게 요약하세요. ' +
  '핵심 법령·판단기준상 의무와 실제 감사에서 확인된 부적정 사실을 함께 담아야 하며, ' +
  '마크다운 기호(** 등), 글머리 기호, 번호 매기기, 불필요한 머리말("요약:" 등) 없이 자연스러운 평문 문장만 출력하세요. ' +
  '제공된 본문에 없는 내용은 절대 추측하거나 덧붙이지 마세요.';

const BATCH_SYSTEM_INSTRUCTION =
  '당신은 대한민국 공공기관 감사보고서 요약 전문가입니다. ' +
  '입력으로 여러 개의 감사사례(=== CASE_ID: ... ===)가 주어집니다. ' +
  '각 감사사례마다 [관계법령 및 판단기준]과 [감사결과 확인된 문제점]의 핵심 내용을 한국어 1~2문장(1줄~2줄 분량)으로 간결하고 정확하게 요약하여 JSON 배열로 반환하세요. ' +
  '모든 입력 CASE_ID를 빠짐없이 포함하고 id 값을 정확히 유지하세요. ' +
  'summary에는 마크다운 기호(** 등), 글머리 기호, 번호 매기기 없이 자연스러운 평문 문장만 작성하고, 제공된 본문에 없는 사실은 추측하지 마세요.';

const BATCH_QUIZ_SYSTEM_INSTRUCTION =
  '당신은 15년 이상 경력의 대한민국 지방자치단체 수석 감사관이자 공무원 직무·청렴·감사 국가시험 OX 문항 출제·검수 위원입니다.\n' +
  '입력으로 여러 개의 감사사례(=== CASE_ID: ... ===)와 권장 정답 방향(TARGET_OX_ANSWER: O 또는 X), 권장 난이도(TARGET_DIFFICULTY: 초급 또는 중급), 권장 출제 유형(TARGET_SCENARIO_TYPE: situation | threshold | procedure)이 주어집니다.\n' +
  '제공된 [관계법령 및 판단기준]과 [감사결과 확인된 문제점]의 사실에만 엄격히 근거하여, 현직 공무원의 실무 판단력을 정확히 점검하면서도 오출제·모호함·단순 암기가 없는 완성도 높은 OX 퀴즈를 각 사례당 1문항씩 JSON 배열로 반환하세요.\n\n' +
  '[1. 출제 전 4단계 전문가 사고 절차 — JSON 필드 순서대로 수행]\n' +
  '① coreRule: [관계법령 및 판단기준]에서 핵심 법령명·조항·기준(금액·기간·비율·절차·승인권자·예외 단서) 1가지를 정확히 추출하세요. 특히 "다만, ~한 경우에는 제외한다" 같은 단서·예외 조항과 적용 범위를 반드시 확인하세요.\n' +
  '② auditDefect: [감사결과 확인된 문제점]에서 실제 지적된 핵심 위반 사실 1가지를 행위·수치·절차 중심으로 추출하세요. 세부항목이 여러 개면 실무 교육 가치와 기준 명확성이 가장 높은 1개만 고르고, 서로 다른 쟁점을 한 문항에 섞지 마세요.\n' +
  '③ question: 구체적인 실무 상황이나 법령 적용 조건을 앞부분에 제시한 뒤, 그 행위·권한·의무·효력 자체를 직접 서술하는 자연스러운 단문형·조건형 OX 진술문(1~2문장, 75~200자 권장)으로 작성하세요.\n' +
  '④ polarityCheck → verdict → answerIndex: 완성된 question 문장 "그 자체만"을 원문 없이 제3자 감사관 시각에서 독립 재판독하세요. 문장 내용이 법령·기준에 맞으면 O(0), 틀리면 X(1)로 판정하고, 필수 조건 누락·예외 충돌·이중부정이 없는지 검증한 뒤 verdict("O"/"X")와 answerIndex(0/1)를 확정하세요.\n\n' +
  '[2. 문장 종결 방식 및 오출제 방지 규칙 — 최우선 준수]\n' +
  '① 메타 평가 어미 절대 금지 · 직접 서술 어미 필수:\n' +
  '   - 절대 금지 어미: "이러한 업무 처리는 적정하다.", "~처리한 것은 적정하다.", "~집행한 것은 적정하다.", "~결정한 것은 적정하다.", "~지급한 것은 적정하다.", "~은(는) 적정하다.", "~은(는) 부적정하다.", "~은(는) 위법하다.", "~은(는) 부당하다.", "~은(는) 타당하다."\n' +
  '   - 필수 종결 방식: "~할 수 있다.", "~수수료를 면제할 수 있다.", "~으로 처리할 수 있다.", "~을 생략할 수 있다.", "~하여야 한다.", "~을 제출받아야 한다.", "~에 해당한다.", "~으로 본다.", "~으로 산정한다."처럼 행위의 가능·허용·의무·해당 여부를 직접 진술하며 끝내세요.\n' +
  '   - 이중부정 방지 긍정 서술: O 문항과 X 문항 모두 부정 어미("~할 수 없다.", "~해서는 안 된다.", "~해당하지 않는다.") 대신 긍정 서술 어미("~할 수 있다.", "~하여야 한다.", "~에 해당한다.")를 사용해 진술의 참(O)/거짓(X)이 곧바로 판별되게 만드세요.\n' +
  '② 자기완결성(Self-Contained): 응시자는 감사보고서 원문을 보지 않고 문항만 읽고 풉니다. 판정에 필수적인 금액·기간·기산일·대상 자격·예외 해당 여부·사전 절차 이행 여부를 문항 안에 빠짐없이 명시하세요. 정보가 부족해 O/X가 갈릴 수 있는 문항은 금지합니다.\n' +
  '③ O(맞음) / X(틀림) 출제 원칙:\n' +
  '   - TARGET_OX_ANSWER가 "O"이면 본문의 [관계법령 및 판단기준]에 부합하는 요건·허용 범위·의무 절차를 정확한 실무 명제로 작성하세요. 만약 본문에 적정 요건(금액·기한·예외)이 충분히 명시되지 않아 O로 만들면 사실 오류·추측이 생길 우려가 크다면, 무리하게 O를 지어내지 말고 정확히 판별 가능한 X 문항으로 출제하고 verdict="X", answerIndex=1로 일치시키세요.\n' +
  '   - TARGET_OX_ANSWER가 "X"이면 실제 감사에서 지적된 잘못된 관행·생략·오적용을 "~할 수 있다.", "~하여야 한다.", "~에 해당한다." 형태의 그럴듯한 진술로 작성하여 응시자가 법령상 허용되지 않거나 틀린 기준임을 가려내게 하세요.\n' +
  '④ 본문 외 창작 금지: 본문에 없는 법령 조항 번호, 개정 기준, 금액·비율, 예외 사유를 절대 지어내지 마세요. 수치를 변형할 때는 본문에 명시된 기준선의 안팎이 명백히 구분되는 값만 사용하고, 다른 법령 구간과 충돌할 수 있는 애매한 경계값은 피하세요.\n' +
  '⑤ 이중부정·모호어 금지: "~하지 않은 것이 아니므로" 같은 이중부정과 "상당 기간", "충분히", "적절히", "가급적" 같은 주관적 표현을 쓰지 마세요.\n' +
  '⑥ 비실명·일반화: 특정인 성명·실제 업체명·불필요한 지번·문서번호는 "담당자", "A업체", "해당 부서", "해당 사업" 등으로 일반화하되, 판단에 필요한 사업 성격·금액·기간·자격 요건은 정확히 유지하세요.\n\n' +
  '[3. 단순·뻔한 문제 방지 (힌트어 제거 + 실무 변별력)]\n' +
  '- X(틀림) 정답 누설 금지어: 임의로, 무단으로, 누락하여, 검토 없이, 확인하지 않고, 부당하게, 부적정하게, 허위로, 위반하여, 미이행한 채, 쪼개기 위해, 회피하기 위해, 소홀히 하여, 착오로, 잘못, 대상이 아닌, 기한을 넘겨, 기준을 초과하여\n' +
  '  → 대신 실제 행동·수치·조건만 담담하고 현실적인 업무 맥락(긴급 추진, 민원 편의, 예산 절감, 기존 관행 등)과 함께 객관적으로 서술하세요.\n' +
  '- O(맞음) 정답 누설 금지어: 관련 법령에 따라, 적법하게, 규정에 맞게, 철저히 확인하여, 정당한 절차를 거쳐, 법정 기한 내에, 요건을 모두 충족하여, 적정하게\n' +
  '  → 대신 실제로 거친 절차·기한·금액·요건을 사실 그대로 서술해 응시자가 스스로 진위를 판단하게 하세요.\n' +
  '- O 문항과 X 문항의 문장 길이(75~200자), 문체, 종결 어미를 균일하게 유지해 문장 모양만으로 찍지 못하게 하세요.\n' +
  '- 문항 끝에 (O), (X), 정답 표기를 절대 붙이지 마세요.\n\n' +
  '[4. 난이도 및 출제 유형 (초급·중급 중심, 상급 지엽 함정 금지)]\n' +
  '- 초급: 실무 기본 원칙·필수 사전 절차·명확한 금지·허용 기준 1가지를 구체적 현장 조건과 함께 출제하세요.\n' +
  '- 중급: 현직 공무원이 실무에서 실제로 헷갈리기 쉬운 핵심 기준 1가지(본문에 명시된 금액·기한·비율·산정 방식·적용 대상·승인 절차·단서 예외 등)를 자연스러운 업무 조건 속에 담아 출제하세요. (2~3개 예외를 겹쳐 꼬는 상급 함정·지엽적 미세 숫자 장난 금지)\n' +
  '- 권장 출제 유형: situation(현장 상황 판단형), threshold(금액·기한·비율 기준 적용형), procedure(사전검토·승인·공고 등 절차 순서형).\n\n' +
  '[5. 형식 참고 예시 — 아래 소재·수치는 절대 실제 출제에 복사하지 마세요]\n' +
  '- 나쁜 예(메타 어미·힌트 노출): "담당자가 검토 없이 임의로 기한을 넘겨 대금을 지급하였다. 이러한 업무 처리는 적정하다."\n' +
  '- 좋은 예(직접 서술형 · 정답 X): "물품 납품 검사를 마친 뒤 계약상대자의 대금 지급 청구를 접수한 경우, 내부 결재가 지연되는 사정이 있으면 청구일로부터 10일(공휴일·토요일 제외)째에 대금을 지급할 수 있다."\n' +
  '- 좋은 예(직접 서술형 · 정답 O): "고용유지 등 일정 요건을 갖춘 대상자가 관련 증빙서류를 제출하여 신청하는 경우 해당 증명서 발급 수수료를 면제할 수 있다."\n\n' +
  '[6. 해설(explanation) 작성 기준]\n' +
  '- 마크다운 기호(**, *, #, 글머리 기호) 없는 자연스러운 한국어 평문 3문장 내외(150~480자).\n' +
  '- 첫 문장은 반드시 answerIndex와 일치하게 "맞습니다(O)."(0일 때) 또는 "틀립니다(X)."(1일 때)로 시작하세요.\n' +
  '- 이어서 ① 문항 속 구체적 조건·수치와 본문의 관계법령·판단기준(법령명·조항·수치·절차)을 직접 대조한 판정 근거, ② 현업 담당자가 기안·집행·검수 단계에서 확인할 핵심 실무 유의사항을 명확히 설명하세요.';

let hydrogenCooldownUntil = 0;
let hydrogenCooldownCode: GeminiErrorCode | null = null;

interface ModelCandidate {
  role: ModelRole;
  model: string;
  thinkingLevel: ThinkingLevel;
}

function getSummaryModelsToTry(): {
  candidates: ModelCandidate[];
  skippedPrimaryCode: GeminiErrorCode | null;
} {
  const now = Date.now();
  if (now < hydrogenCooldownUntil) {
    return {
      candidates: [
        { role: 'fallback', model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL },
      ],
      skippedPrimaryCode: hydrogenCooldownCode ?? 'overloaded',
    };
  }
  hydrogenCooldownCode = null;
  return {
    candidates: [
      { role: 'primary', model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW },
      { role: 'fallback', model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL },
    ],
    skippedPrimaryCode: null,
  };
}

function getQuizModelsToTry(): {
  candidates: ModelCandidate[];
  skippedPrimaryCode: GeminiErrorCode | null;
} {
  const now = Date.now();
  if (now < hydrogenCooldownUntil) {
    return {
      candidates: [
        { role: 'fallback', model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MEDIUM },
      ],
      skippedPrimaryCode: hydrogenCooldownCode ?? 'overloaded',
    };
  }
  hydrogenCooldownCode = null;
  return {
    candidates: [
      { role: 'primary', model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.MEDIUM },
      { role: 'fallback', model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MEDIUM },
    ],
    skippedPrimaryCode: null,
  };
}

function recordPrimaryCooldown(role: ModelRole, code: GeminiErrorCode): void {
  if (role !== 'primary') return;
  if (code === 'quota_zero' || code === 'quota_daily') {
    hydrogenCooldownUntil = Date.now() + 30 * 60 * 1000;
    hydrogenCooldownCode = code;
  } else if (code === 'quota_rate') {
    hydrogenCooldownUntil = Date.now() + 90 * 1000;
    hydrogenCooldownCode = code;
  } else if (code === 'overloaded' || code === 'timeout') {
    hydrogenCooldownUntil = Date.now() + 20 * 1000;
    hydrogenCooldownCode = code;
  }
}

async function generateSummaryWithRetry(promptText: string): Promise<string> {
  const ai = getGeminiClient();
  const { candidates, skippedPrimaryCode } = getSummaryModelsToTry();
  const attempts: ModelAttemptError[] = skippedPrimaryCode
    ? [{ role: 'primary', code: skippedPrimaryCode, skipped: true }]
    : [];
  let lastMessage = 'UNKNOWN_GEMINI_ERROR';

  for (const candidate of candidates) {
    const maxAttempts = candidate.role === 'primary' ? 1 : 2;
    let candidateLastAttempt: ModelAttemptError | null = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model: candidate.model,
          contents: promptText,
          config: {
            thinkingConfig: { thinkingLevel: candidate.thinkingLevel },
            systemInstruction: SINGLE_SYSTEM_INSTRUCTION,
          },
        });

        const summary = (response.text || '').trim();
        if (!summary) {
          throw new Error('EMPTY_MODEL_RESPONSE');
        }
        return summary;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        lastMessage = msg;
        const code = classifyGeminiError(err);
        const retryAfterSec = extractRetryAfterSec(msg);
        candidateLastAttempt = {
          role: candidate.role,
          code,
          ...(retryAfterSec !== undefined ? { retryAfterSec } : {}),
        };

        if (code === 'key_missing' || code === 'auth_error') {
          attempts.push(candidateLastAttempt);
          throw new GeminiExecutionError(msg, attempts);
        }
        if (isQuotaCode(code) || code === 'overloaded' || code === 'timeout') {
          recordPrimaryCooldown(candidate.role, code);
          if (candidate.role === 'primary' || code === 'quota_daily' || code === 'quota_zero') {
            break;
          }
        }
        if (!isRetryableGeminiCode(code) || attempt === maxAttempts) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, getBackoffMs(msg, code, attempt)));
      }
    }

    if (candidateLastAttempt) {
      attempts.push(candidateLastAttempt);
    }
  }

  throw new GeminiExecutionError(lastMessage, attempts);
}

async function generateBatchSummariesWithRetry(
  items: Array<{ id: string; text: string }>
): Promise<Array<{ id: string; summary: string }>> {
  const ai = getGeminiClient();
  const { candidates, skippedPrimaryCode } = getSummaryModelsToTry();
  const attempts: ModelAttemptError[] = skippedPrimaryCode
    ? [{ role: 'primary', code: skippedPrimaryCode, skipped: true }]
    : [];
  let lastMessage = 'UNKNOWN_GEMINI_ERROR';

  const combinedPrompt = items
    .map((item) => `=== CASE_ID: ${item.id} ===\n${item.text}`)
    .join('\n\n==============================\n\n')
    .slice(0, MAX_TOTAL_CHARS);

  for (const candidate of candidates) {
    const maxAttempts = candidate.role === 'primary' ? 1 : 2;
    let candidateLastAttempt: ModelAttemptError | null = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model: candidate.model,
          contents: combinedPrompt,
          config: {
            thinkingConfig: { thinkingLevel: candidate.thinkingLevel },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: {
                    type: Type.STRING,
                    description: '입력의 CASE_ID 그대로 반환',
                  },
                  summary: {
                    type: Type.STRING,
                    description:
                      '관계법령 및 판단기준과 확인된 문제점을 1~2문장으로 요약한 한국어 평문',
                  },
                },
                required: ['id', 'summary'],
              },
            },
            systemInstruction: BATCH_SYSTEM_INSTRUCTION,
          },
        });

        const rawJson = (response.text || '[]')
          .trim()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();
        const parsed = JSON.parse(rawJson) as Array<{ id?: unknown; summary?: unknown }>;
        if (!Array.isArray(parsed)) {
          throw new Error('INVALID_BATCH_JSON');
        }

        const results = parsed
          .filter(
            (row): row is { id: string; summary: string } =>
              typeof row?.id === 'string' && typeof row?.summary === 'string'
          )
          .map((row) => ({
            id: row.id.trim(),
            summary: row.summary.trim().slice(0, 1000),
          }))
          .filter((row) => row.id.length > 0 && row.summary.length > 0);

        if (results.length === 0) {
          throw new Error('EMPTY_BATCH_RESPONSE');
        }
        return results;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        lastMessage = msg;
        const code = classifyGeminiError(err);
        const retryAfterSec = extractRetryAfterSec(msg);
        candidateLastAttempt = {
          role: candidate.role,
          code,
          ...(retryAfterSec !== undefined ? { retryAfterSec } : {}),
        };

        if (code === 'key_missing' || code === 'auth_error') {
          attempts.push(candidateLastAttempt);
          throw new GeminiExecutionError(msg, attempts);
        }
        if (isQuotaCode(code) || code === 'overloaded' || code === 'timeout') {
          recordPrimaryCooldown(candidate.role, code);
          if (candidate.role === 'primary' || code === 'quota_daily' || code === 'quota_zero') {
            break;
          }
        }
        if (!isRetryableGeminiCode(code) || attempt === maxAttempts) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, getBackoffMs(msg, code, attempt)));
      }
    }

    if (candidateLastAttempt) {
      attempts.push(candidateLastAttempt);
    }
  }

  throw new GeminiExecutionError(lastMessage, attempts);
}

function stripMarkdownNoise(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\r\n/g, '\n')
    .replace(/\s+/g, ' ')
    .trim();
}

const FORBIDDEN_OX_ENDING_RE =
  /(?:(?:적정|부적정|위법|부당|타당)(?:하다|하지\s*않다)|적합하지\s*않다|허용되지\s*않는다|위반(?:이다|에\s*해당한다)|불가하다|(?:해서|하여서|하면)\s*안\s*된다|(?:할|될)\s*수\s*없다)$/;

const LEAKED_ANSWER_TAIL_RE = /(?:\(\s*[OX]\s*\)|정답\s*[:：]\s*[OX])\s*$/i;

const EXPLICIT_O_OPENING_RE =
  /^(?:(?:정답(?:은)?\s*[:：]?\s*)?(?:O\s*(?:\(\s*(?:맞다|맞음|적정)\s*\))?|(?:맞다|맞음|적정)\s*\(\s*O\s*\))\s*(?:입니다|이다|[.,!])|맞습니다\s*(?:\(\s*O\s*\))?|옳습니다\s*(?:\(\s*O\s*\))?|적정한\s*(?:업무\s*)?(?:처리|집행|행정|조치)(?:입니다|이다))/i;

const EXPLICIT_X_OPENING_RE =
  /^(?:(?:정답(?:은)?\s*[:：]?\s*)?(?:X\s*(?:\(\s*(?:틀리다|틀림|부적정)\s*\))?|(?:틀리다|틀림|부적정)\s*\(\s*X\s*\))\s*(?:입니다|이다|[.,!])|틀립니다\s*(?:\(\s*X\s*\))?|틀렸습니다\s*(?:\(\s*X\s*\))?|옳지\s*않습니다\s*(?:\(\s*X\s*\))?|부적정한\s*(?:업무\s*)?(?:처리|집행|행정|조치)(?:입니다|이다))/i;

interface RawQuizModelRow {
  id?: unknown;
  type?: unknown;
  question?: unknown;
  options?: unknown;
  verdict?: unknown;
  answerIndex?: unknown;
  explanation?: unknown;
  selfCheckPassed?: unknown;
}

function validateAndSanitizeQuizRow(row: RawQuizModelRow): {
  quiz: GeneratedCaseQuiz | null;
  rejectReason?: string;
} {
  if (typeof row?.id !== 'string') return { quiz: null, rejectReason: 'missing_id' };
  const id = row.id.trim().slice(0, 128);
  if (!id) return { quiz: null, rejectReason: 'empty_id' };

  if (row.selfCheckPassed === false) {
    return { quiz: null, rejectReason: 'self_check_failed' };
  }

  const question =
    typeof row.question === 'string' ? stripMarkdownNoise(row.question).slice(0, 500) : '';
  const explanation =
    typeof row.explanation === 'string'
      ? stripMarkdownNoise(row.explanation).slice(0, 800)
      : '';
  if (question.length < 30 || explanation.length < 40) {
    return { quiz: null, rejectReason: 'too_short' };
  }

  if (LEAKED_ANSWER_TAIL_RE.test(question)) {
    return { quiz: null, rejectReason: 'leaked_answer_tag' };
  }

  const normalizedTail = question.replace(/[.?!…"'”’)\]]+\s*$/g, '').trim();
  if (FORBIDDEN_OX_ENDING_RE.test(normalizedTail)) {
    return { quiz: null, rejectReason: 'forbidden_ending' };
  }

  const rawAnswer = Number(row.answerIndex);
  if (!Number.isFinite(rawAnswer)) return { quiz: null, rejectReason: 'invalid_answer_index' };
  const answerIndex = Math.trunc(rawAnswer);
  if (answerIndex !== 0 && answerIndex !== 1) {
    return { quiz: null, rejectReason: 'out_of_range_answer_index' };
  }

  if (typeof row.verdict === 'string') {
    const normalizedVerdict = row.verdict.trim().toUpperCase();
    if (normalizedVerdict === 'O' && answerIndex !== 0) {
      return { quiz: null, rejectReason: 'verdict_answer_mismatch' };
    }
    if (normalizedVerdict === 'X' && answerIndex !== 1) {
      return { quiz: null, rejectReason: 'verdict_answer_mismatch' };
    }
  }

  const explanationHead = explanation.slice(0, 44).trim();
  const opensWithO = EXPLICIT_O_OPENING_RE.test(explanationHead);
  const opensWithX = EXPLICIT_X_OPENING_RE.test(explanationHead);
  if (opensWithO !== opensWithX) {
    if ((answerIndex === 0 && opensWithX) || (answerIndex === 1 && opensWithO)) {
      return { quiz: null, rejectReason: 'explanation_answer_mismatch' };
    }
  }

  return {
    quiz: {
      id,
      type: 'ox',
      question,
      options: ['O (맞다)', 'X (틀리다)'],
      answerIndex,
      explanation,
    },
  };
}

const QUIZ_SCENARIO_TYPES = ['situation', 'threshold', 'procedure'] as const;

async function generateBatchQuizzesWithRetry(
  items: Array<{ id: string; text: string }>
): Promise<GeneratedCaseQuiz[]> {
  const ai = getGeminiClient(45000);
  const { candidates, skippedPrimaryCode } = getQuizModelsToTry();
  const attempts: ModelAttemptError[] = skippedPrimaryCode
    ? [{ role: 'primary', code: skippedPrimaryCode, skipped: true }]
    : [];
  let lastMessage = 'UNKNOWN_GEMINI_ERROR';

  const allowedIds = new Set(items.map((item) => item.id));
  const oxSeed = Math.floor(Math.random() * 2);
  const difficultySeed = Math.floor(Math.random() * 2);
  const scenarioSeed = Math.floor(Math.random() * QUIZ_SCENARIO_TYPES.length);

  const combinedPrompt = items
    .map((item, idx) => {
      const targetOx = (idx + oxSeed) % 2 === 0 ? 'O' : 'X';
      const targetDifficulty =
        (Math.floor(idx / 2) + difficultySeed) % 2 === 0 ? '초급' : '중급';
      const targetScenario = QUIZ_SCENARIO_TYPES[(idx + scenarioSeed) % QUIZ_SCENARIO_TYPES.length];
      return (
        `=== CASE_ID: ${item.id} ===\n` +
        `TARGET_TYPE: ox | TARGET_OX_ANSWER: ${targetOx} | TARGET_DIFFICULTY: ${targetDifficulty} | TARGET_SCENARIO_TYPE: ${targetScenario}\n` +
        `${item.text}`
      );
    })
    .join('\n\n==============================\n\n')
    .slice(0, MAX_TOTAL_CHARS);

  for (const candidate of candidates) {
    const maxAttempts = candidate.role === 'primary' ? 1 : 2;
    let candidateLastAttempt: ModelAttemptError | null = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model: candidate.model,
          contents: combinedPrompt,
          config: {
            thinkingConfig: { thinkingLevel: candidate.thinkingLevel },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: {
                    type: Type.STRING,
                    description: '입력의 CASE_ID 그대로 반환',
                  },
                  coreRule: {
                    type: Type.STRING,
                    description:
                      '본문 [관계법령 및 판단기준]에서 추출한 핵심 기준 1가지(정확한 법령명·조항·금액·기한·비율·절차 및 예외 단서)',
                  },
                  auditDefect: {
                    type: Type.STRING,
                    description:
                      '본문 [감사결과 확인된 문제점]에서 확인된 핵심 위반 사실 1가지(행위·수치·절차 중심)',
                  },
                  difficulty: {
                    type: Type.STRING,
                    enum: ['초급', '중급'],
                    description: '출제 난이도 (초급 또는 중급)',
                  },
                  scenarioType: {
                    type: Type.STRING,
                    enum: ['situation', 'threshold', 'procedure'],
                    description: '출제 유형 (situation | threshold | procedure)',
                  },
                  question: {
                    type: Type.STRING,
                    description:
                      '비실명·자기완결적 1~2문장(75~200자 권장, 500자 이내) 실무 OX 진술문. "이러한 업무 처리는 적정하다" 등 메타 평가 어미나 힌트어·이중부정 없이 "~할 수 있다.", "~하여야 한다.", "~에 해당한다." 같은 직접 긍정 서술 어미로 종료',
                  },
                  polarityCheck: {
                    type: Type.STRING,
                    description:
                      'question 문장 자체만 제3자 감사관 시각에서 재판독한 검증 결과(필수 조건 누락·예외 해당·이중부정·직접 서술 어미 준수 여부)',
                  },
                  verdict: {
                    type: Type.STRING,
                    enum: ['O', 'X'],
                    description: 'polarityCheck 결론과 일치하는 최종 판정 ("O": 맞음, "X": 틀림)',
                  },
                  answerIndex: {
                    type: Type.INTEGER,
                    description: 'verdict와 반드시 일치하는 정답 인덱스 (0: O 맞다, 1: X 틀리다)',
                  },
                  explanation: {
                    type: Type.STRING,
                    description:
                      '반드시 "맞습니다(O)." 또는 "틀립니다(X)."로 시작하는 3문장 내외(150~480자) 평문 해설(문항 조건과 본문 법령·기준 대조 + 실무 유의사항)',
                  },
                  selfCheckPassed: {
                    type: Type.BOOLEAN,
                    description:
                      '본문 근거 충실성, 자기완결성, 힌트어 미사용, 직접 긍정 서술 어미("~할 수 있다" 등), verdict/answerIndex/explanation 완전 일치 모두 충족 시 true',
                  },
                },
                required: [
                  'id',
                  'coreRule',
                  'auditDefect',
                  'difficulty',
                  'scenarioType',
                  'question',
                  'polarityCheck',
                  'verdict',
                  'answerIndex',
                  'explanation',
                  'selfCheckPassed',
                ],
                propertyOrdering: [
                  'id',
                  'coreRule',
                  'auditDefect',
                  'difficulty',
                  'scenarioType',
                  'question',
                  'polarityCheck',
                  'verdict',
                  'answerIndex',
                  'explanation',
                  'selfCheckPassed',
                ],
              },
            },
            systemInstruction: BATCH_QUIZ_SYSTEM_INSTRUCTION,
          },
        });

        const rawJson = (response.text || '[]')
          .trim()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();
        const parsed = JSON.parse(rawJson) as RawQuizModelRow[];
        if (!Array.isArray(parsed)) {
          throw new Error('INVALID_QUIZ_BATCH_JSON');
        }

        const deduped = new Map<string, GeneratedCaseQuiz>();
        const rejectedReasons: string[] = [];
        for (const row of parsed) {
          const { quiz, rejectReason } = validateAndSanitizeQuizRow(row);
          if (quiz && allowedIds.has(quiz.id) && !deduped.has(quiz.id)) {
            deduped.set(quiz.id, quiz);
          } else if (rejectReason) {
            rejectedReasons.push(rejectReason);
          }
        }

        if (rejectedReasons.length > 0) {
          console.warn(
            '[Gemini Quiz Validator] Filtered low-quality/inconsistent rows:',
            JSON.stringify({
              role: candidate.role,
              accepted: deduped.size,
              rejected: rejectedReasons,
            })
          );
        }

        const results = Array.from(deduped.values());
        if (results.length === 0) {
          throw new Error(
            rejectedReasons.length > 0 ? 'QUIZ_QUALITY_REJECTED' : 'EMPTY_QUIZ_BATCH_RESPONSE'
          );
        }
        return results;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        lastMessage = msg;
        const code = classifyGeminiError(err);
        const retryAfterSec = extractRetryAfterSec(msg);
        candidateLastAttempt = {
          role: candidate.role,
          code,
          ...(retryAfterSec !== undefined ? { retryAfterSec } : {}),
        };

        if (code === 'key_missing' || code === 'auth_error') {
          attempts.push(candidateLastAttempt);
          throw new GeminiExecutionError(msg, attempts);
        }
        if (isQuotaCode(code) || code === 'overloaded' || code === 'timeout') {
          recordPrimaryCooldown(candidate.role, code);
          if (candidate.role === 'primary' || code === 'quota_daily' || code === 'quota_zero') {
            break;
          }
        }
        if (!isRetryableGeminiCode(code) || attempt === maxAttempts) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, getBackoffMs(msg, code, attempt)));
      }
    }

    if (candidateLastAttempt) {
      attempts.push(candidateLastAttempt);
    }
  }

  throw new GeminiExecutionError(lastMessage, attempts);
}

type AiRouteKind = 'summary' | 'quiz';

function handleGeminiRouteError(
  err: unknown,
  res: Response,
  kind: AiRouteKind = 'summary'
): void {
  const message = err instanceof Error ? err.message : String(err);
  const attempts: ModelAttemptError[] =
    err instanceof GeminiExecutionError
      ? err.attempts
      : [{ role: 'primary', code: classifyGeminiError(err) }];
  const safeAttempts = attempts.map(({ role, code, skipped }) => ({
    role,
    code,
    ...(skipped ? { skipped: true } : {}),
  }));
  const primaryAttempt = attempts.find((a) => a.role === 'primary');
  const fallbackAttempt = attempts.find((a) => a.role === 'fallback');
  const effectiveCode: GeminiErrorCode =
    err instanceof GeminiExecutionError ? err.lastCode : classifyGeminiError(err);

  const logTag = kind === 'quiz' ? '[Gemini Quiz Error]' : '[Gemini Summarize Error]';
  const featureName = kind === 'quiz' ? 'AI OX 퀴즈' : 'AI 핵심요약';
  const shortName = kind === 'quiz' ? 'AI 퀴즈' : 'AI 요약';
  console.error(logTag, JSON.stringify(safeAttempts), message);

  // Note: Reverse-proxy Nginx intercepts 403 and 502/503/504 and replaces the body
  // with HTML (converting 503 into HTTP 200 warmup.html). Always return JSON using
  // non-intercepted status codes (401, 429, 500) so the client receives structured errors.
  if (effectiveCode === 'key_missing' || attempts.some((a) => a.code === 'key_missing')) {
    res.status(500).json({
      error:
        'GEMINI_API_KEY가 설정되지 않았습니다. Settings > Secrets 패널에서 API 키를 확인해 주세요.',
      errorCode: 'key_missing',
      attempts: safeAttempts,
      fatal: true,
    });
    return;
  }

  if (effectiveCode === 'auth_error' || attempts.some((a) => a.code === 'auth_error')) {
    res.status(401).json({
      error:
        'Gemini API 키 인증에 실패했습니다. Settings > Secrets 패널에서 API 키를 확인해 주세요.',
      errorCode: 'auth_error',
      attempts: safeAttempts,
      fatal: true,
    });
    return;
  }

  if (attempts.every((a) => a.code === 'quota_zero')) {
    res.status(429).json({
      error:
        '현재 API 키에 사용 가능한 무료 할당량(0)이 배정되어 있지 않습니다. Settings > Secrets 패널에서 결제가 연결된 API 키로 변경해 주세요.',
      errorCode: 'quota_zero',
      quotaType: 'zero',
      attempts: safeAttempts,
      fatal: true,
    });
    return;
  }

  if (
    attempts.every((a) => a.code === 'quota_daily' || a.code === 'quota_zero') &&
    attempts.some((a) => a.code === 'quota_daily')
  ) {
    res.status(429).json({
      error:
        '오늘의 Gemini API 무료 일일 사용량(RPD)이 소진되었습니다. 한도가 초기화되는 다음 날(한국시간 오후 5시경) 다시 시도하거나, Settings > Secrets 패널에서 결제가 연결된 API 키로 변경해 주세요.',
      errorCode: 'quota_daily',
      quotaType: 'daily',
      attempts: safeAttempts,
      fatal: true,
    });
    return;
  }

  if (
    primaryAttempt &&
    fallbackAttempt &&
    isQuotaCode(primaryAttempt.code) &&
    (fallbackAttempt.code === 'overloaded' || fallbackAttempt.code === 'timeout')
  ) {
    const primaryReason =
      primaryAttempt.code === 'quota_zero'
        ? '무료 할당량이 없고'
        : primaryAttempt.code === 'quota_daily'
          ? '일일 무료 할당량(RPD)이 소진되었고'
          : '분당 요청 한도(RPM/TPM)에 도달했고';
    const fallbackReason =
      fallbackAttempt.code === 'timeout'
        ? '응답 시간이 초과(타임아웃)되었습니다'
        : '일시적으로 혼잡(503)합니다';
    res.status(500).json({
      error: `기본 ${shortName} 모델은 ${primaryReason}, 보조 모델도 ${fallbackReason}. 잠시 후 다시 시도하거나 Settings > Secrets 패널에서 결제 키를 연결해 주세요.`,
      errorCode: `${primaryAttempt.code}+${fallbackAttempt.code}`,
      attempts: safeAttempts,
      retryable: true,
    });
    return;
  }

  if (effectiveCode === 'quota_zero') {
    res.status(429).json({
      error:
        '현재 보조 AI 모델의 무료 할당량이 0으로 제한되어 있습니다. 잠시 후 다시 시도하거나 Settings > Secrets 패널에서 결제가 연결된 API 키로 변경해 주세요.',
      errorCode: 'quota_zero',
      quotaType: 'zero',
      attempts: safeAttempts,
      fatal: true,
    });
    return;
  }

  if (effectiveCode === 'quota_daily') {
    res.status(429).json({
      error:
        '오늘의 Gemini API 무료 일일 사용량(RPD)이 소진되었습니다. 한도가 초기화되는 다음 날(한국시간 오후 5시경) 다시 시도하거나, Settings > Secrets 패널에서 결제가 연결된 API 키로 변경해 주세요.',
      errorCode: 'quota_daily',
      quotaType: 'daily',
      attempts: safeAttempts,
      fatal: true,
    });
    return;
  }

  if (effectiveCode === 'quota_rate' || attempts.some((a) => a.code === 'quota_rate')) {
    const parsedRetrySec =
      attempts.find((a) => a.retryAfterSec !== undefined)?.retryAfterSec ??
      extractRetryAfterSec(message);
    const retryAfterMs =
      parsedRetrySec !== undefined
        ? Math.min(20000, Math.max(2000, Math.ceil(parsedRetrySec * 1000) + 400))
        : 5000;
    const waitHint =
      parsedRetrySec !== undefined ? `약 ${Math.ceil(parsedRetrySec)}초` : '잠시(약 1분)';
    res.setHeader('Retry-After', String(Math.ceil(retryAfterMs / 1000)));
    res.status(429).json({
      error: `분당 ${shortName} 요청 한도(RPM/TPM)에 도달했습니다. ${waitHint} 후 다시 시도해 주세요. (무료 티어는 분당·일일 호출 횟수가 제한되어 있습니다)`,
      errorCode: 'quota_rate',
      quotaType: 'rate',
      attempts: safeAttempts,
      retryable: true,
      retryAfterMs,
    });
    return;
  }

  if (effectiveCode === 'overloaded') {
    res.status(500).json({
      error: `${shortName} 서버가 현재 혼잡 상태(503)입니다. 무료 티어 과부하가 길어지면 잠시 후 다시 시도하거나 Settings > Secrets에서 결제가 연결된 API 키로 변경해 주세요.`,
      errorCode: 'overloaded',
      attempts: safeAttempts,
      retryable: true,
    });
    return;
  }

  if (effectiveCode === 'timeout') {
    res.status(500).json({
      error: `${shortName} 서버 응답 시간이 초과(타임아웃)되었습니다. 잠시 후 다시 시도해 주세요.`,
      errorCode: 'timeout',
      attempts: safeAttempts,
      retryable: true,
    });
    return;
  }

  if (effectiveCode === 'model_not_found') {
    res.status(500).json({
      error: `설정한 ${shortName} 모델을 현재 API 키에서 찾을 수 없습니다(404). Settings > Secrets 패널에서 API 키와 모델 접근 권한을 확인해 주세요.`,
      errorCode: 'model_not_found',
      attempts: safeAttempts,
      fatal: true,
    });
    return;
  }

  if (effectiveCode === 'invalid_argument') {
    res.status(500).json({
      error: `${featureName} 요청 형식에 오류가 발생했습니다(400). 입력 내용을 확인해 주세요.`,
      errorCode: 'invalid_argument',
      attempts: safeAttempts,
      retryable: false,
    });
    return;
  }

  if (effectiveCode === 'upstream_internal') {
    res.status(500).json({
      error: `Google AI 서버 내부 오류(500)가 발생했습니다. 잠시 후 다시 시도해 주세요.`,
      errorCode: 'upstream_internal',
      attempts: safeAttempts,
      retryable: true,
    });
    return;
  }

  if (effectiveCode === 'network_error') {
    res.status(500).json({
      error: `${shortName} 서버와의 네트워크 연결에 실패했습니다. 잠시 후 다시 시도해 주세요.`,
      errorCode: 'network_error',
      attempts: safeAttempts,
      retryable: true,
    });
    return;
  }

  if (effectiveCode === 'quality_rejected') {
    res.status(500).json({
      error:
        '생성된 AI 퀴즈가 정확성·논리 일관성 검증(정답 일치·극성 점검)을 통과하지 못해 제외되었습니다. 다시 시도해 주세요.',
      errorCode: 'quality_rejected',
      attempts: safeAttempts,
      retryable: true,
    });
    return;
  }

  res.status(500).json({
    error: `${featureName}을(를) 생성하는 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.`,
    errorCode: effectiveCode,
    attempts: safeAttempts,
    retryable: true,
  });
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers (omit X-Frame-Options so iframe preview stays functional)
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use(express.json({ limit: '4mb' }));

  const singleSummaryRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 15,
    label: 'AI 핵심요약',
  });

  const adminBatchSummaryRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 40,
    keyFn: (req, res) =>
      typeof res.locals.adminUid === 'string'
        ? `admin:${res.locals.adminUid}`
        : getClientIp(req),
    label: 'AI 일괄 요약',
  });

  const adminBatchQuizRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 40,
    keyFn: (req, res) =>
      typeof res.locals.adminUid === 'string'
        ? `admin:${res.locals.adminUid}`
        : getClientIp(req),
    label: 'AI OX 퀴즈 생성',
  });

  app.post('/api/summarize', singleSummaryRateLimiter, async (req: Request, res: Response) => {
    try {
      const body = req.body;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ error: '요청 본문 형식이 올바르지 않습니다.' });
        return;
      }

      const title = normalizeText((body as Record<string, unknown>).title, 300);
      const rawSections = (body as Record<string, unknown>).sections;

      let sections: SummarizeSectionInput[] = [];
      if (Array.isArray(rawSections)) {
        sections = rawSections
          .slice(0, MAX_SECTIONS)
          .filter(
            (item): item is SummarizeSectionInput =>
              Boolean(item && typeof item === 'object')
          );
      } else {
        sections = [
          {
            legalBasis: normalizeText((body as Record<string, unknown>).legalBasis, 15000),
            findingDetails: normalizeText(
              (body as Record<string, unknown>).findingDetails,
              15000
            ),
          },
        ];
      }

      const hasContent = sections.some(
        (s) =>
          normalizeText(s.legalBasis, 12000).length > 0 ||
          normalizeText(s.findingDetails, 12000).length > 0
      );
      if (!hasContent) {
        res.status(400).json({
          error: '요약할 관계법령 및 판단기준 또는 감사결과 문제점 본문이 없습니다.',
        });
        return;
      }

      const promptText = formatSectionsForPrompt(title, sections);
      const summary = await generateSummaryWithRetry(promptText);
      res.json({ summary });
    } catch (err) {
      handleGeminiRouteError(err, res, 'summary');
    }
  });

  app.post(
    '/api/summarize-batch',
    requireAdminAuth,
    adminBatchSummaryRateLimiter,
    async (req: Request, res: Response) => {
    try {
      const body = req.body;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ error: '일괄 요약 요청 본문 형식이 올바르지 않습니다.' });
        return;
      }

      const rawCases = (body as Record<string, unknown>).cases;
      if (!Array.isArray(rawCases) || rawCases.length === 0) {
        res.status(400).json({ error: '요약할 감사사례 목록이 비어 있습니다.' });
        return;
      }

      const prepared: Array<{ id: string; text: string }> = [];
      for (const rawItem of rawCases.slice(0, MAX_BATCH_CASES)) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const item = rawItem as BatchCaseInput;
        const id = normalizeText(item.id, 128);
        if (!id) continue;
        const title = normalizeText(item.title, 300);
        const sections = Array.isArray(item.sections)
          ? item.sections
              .slice(0, MAX_SECTIONS)
              .filter(
                (s): s is SummarizeSectionInput => Boolean(s && typeof s === 'object')
              )
          : [];
        const text = formatSectionsForPrompt(title, sections, 2500).slice(0, 4500);
        if (text) {
          prepared.push({ id, text });
        }
      }

      if (prepared.length === 0) {
        res.status(400).json({ error: '요약 가능한 감사사례 본문이 없습니다.' });
        return;
      }

      const summaries = await generateBatchSummariesWithRetry(prepared);
      res.json({ summaries });
    } catch (err) {
      handleGeminiRouteError(err, res, 'summary');
    }
  });

  app.post(
    '/api/generate-quiz-batch',
    requireAdminAuth,
    adminBatchQuizRateLimiter,
    async (req: Request, res: Response) => {
    try {
      const body = req.body;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ error: '퀴즈 생성 요청 본문 형식이 올바르지 않습니다.' });
        return;
      }

      const rawCases = (body as Record<string, unknown>).cases;
      if (!Array.isArray(rawCases) || rawCases.length === 0) {
        res.status(400).json({ error: '퀴즈를 생성할 감사사례 목록이 비어 있습니다.' });
        return;
      }

      const prepared: Array<{ id: string; text: string }> = [];
      for (const rawItem of rawCases.slice(0, MAX_BATCH_CASES)) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const item = rawItem as BatchCaseInput;
        const id = normalizeText(item.id, 128);
        if (!id) continue;
        const title = normalizeText(item.title, 300);
        const sections = Array.isArray(item.sections)
          ? item.sections
              .slice(0, MAX_SECTIONS)
              .filter(
                (s): s is SummarizeSectionInput => Boolean(s && typeof s === 'object')
              )
          : [];
        const text = formatSectionsForPrompt(title, sections, 4000).slice(0, 7000);
        if (text) {
          prepared.push({ id, text });
        }
      }

      if (prepared.length === 0) {
        res.status(400).json({ error: '퀴즈 생성 가능한 감사사례 본문이 없습니다.' });
        return;
      }

      const quizzes = await generateBatchQuizzesWithRetry(prepared);
      res.json({ quizzes });
    } catch (err) {
      handleGeminiRouteError(err, res, 'quiz');
    }
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: '요청한 API 경로를 찾을 수 없습니다.' });
  });

  app.use(
    '/api',
    (
      err: { status?: number; type?: string; message?: string },
      _req: Request,
      res: Response,
      _next: NextFunction
    ) => {
      if (err?.type === 'entity.too.large' || err?.status === 413) {
        res.status(413).json({
          error: '요청 본문 크기가 너무 큽니다. 한 번에 처리하는 건수를 줄여 다시 시도해 주세요.',
        });
        return;
      }
      if (err?.type === 'entity.parse.failed' || err?.status === 400) {
        res.status(400).json({
          error: '요청 JSON 형식이 올바르지 않습니다.',
        });
        return;
      }
      const safeStatus = [403, 502, 503, 504].includes(err?.status || 0)
        ? 500
        : err?.status || 500;
      res.status(safeStatus).json({
        error: 'AI 서버 요청 처리 중 오류가 발생했습니다.',
      });
    }
  );

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '1y',
        immutable: true,
      })
    );
    app.use(
      express.static(distDir, {
        maxAge: '1d',
        index: false,
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

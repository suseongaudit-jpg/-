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
  options: ['O (적정)', 'X (부적정)'];
  answerIndex: 0 | 1;
  explanation: string;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 18000,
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

function isRateLimitError(msg: string): boolean {
  return msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
}

function isDailyQuotaExhausted(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes('perday') ||
    lower.includes('per_day') ||
    lower.includes('daily') ||
    lower.includes('requests_per_day') ||
    lower.includes('rpd')
  );
}

function isAuthConfigError(msg: string): boolean {
  return (
    msg === 'GEMINI_API_KEY_MISSING' ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('API_KEY_INVALID') ||
    msg.includes('403')
  );
}

function isRetryableGeminiError(msg: string): boolean {
  if (isRateLimitError(msg) && isDailyQuotaExhausted(msg)) {
    return false;
  }
  return (
    isRateLimitError(msg) ||
    msg.includes('503') ||
    msg.includes('500') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('INTERNAL') ||
    msg.includes('DEADLINE_EXCEEDED') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('AbortError') ||
    msg.includes('aborted')
  );
}

function getBackoffMs(msg: string, attempt: number): number {
  const retryMatch = msg.match(/retry\s*(?:in|after)\s*([\d.]+)\s*s/i);
  if (retryMatch) {
    const parsedSec = Number(retryMatch[1]);
    if (Number.isFinite(parsedSec) && parsedSec > 0 && parsedSec <= 12) {
      return Math.ceil(parsedSec * 1000) + 300;
    }
  }
  return isRateLimitError(msg) ? 1500 * attempt : 600 * attempt;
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
  '당신은 대한민국 지방자치단체 공무원 대상 청렴·감사 교육 OX 퀴즈 출제 전문가입니다. ' +
  '입력으로 여러 개의 감사사례(=== CASE_ID: ... ===)와 권장 정답 방향(TARGET_OX_ANSWER: O 또는 X), 권장 난이도(TARGET_DIFFICULTY: 초급 또는 중급)가 주어집니다. ' +
  '각 사례마다 제공된 [관계법령 및 판단기준] 및 [감사결과 확인된 문제점]의 사실에만 엄격히 근거하여, ' +
  '현직 공무원이 10~20초 안에 부담 없이 풀면서도 핵심 감사 기준을 정확히 점검할 수 있는 초급 또는 중급 수준의 OX 퀴즈 1문항씩을 JSON 배열로 반환하세요. (상급 수준의 지나치게 꼬은 함정이나 지엽적인 예외 문제는 출제하지 마세요.)\n' +
  '출제 규칙:\n' +
  '1. 모든 입력 CASE_ID를 빠짐없이 포함하고 id 값을 정확히 유지하세요.\n' +
  '2. 특정 개인 이름·기관 고유명사·불필요한 세부 지번은 일반화하여 1~2문장(약 60~160자) 분량의 명료한 실무 문항으로 작성하세요.\n' +
  '3. 모든 문항은 반드시 OX 판별(type: "ox", options: ["O (적정)", "X (부적정)"])로 출제하고 answerIndex는 0(O·적정) 또는 1(X·부적정)로 지정하세요.\n' +
  '4. [자연스러운 문장 · 노골적 힌트 금지] 너무 뻔하게 정답이 드러나는 표현과 어미 분리는 피하세요.\n' +
  '   - X(부적정) 힌트 금지어: 임의로, 무단으로, 누락하여, 검토 없이, 부당하게, 부적정하게, 허위로, 위반하여, 미이행한 채, 쪼개기 위해, 회피하기 위해\n' +
  '   - O(적정) 힌트 금지어: 관련 법령에 따라, 적법하게, 규정에 맞게, 철저히 확인하여, 정당한 절차를 거쳐\n' +
  '   - 어미 통일: X에만 "~해도 적정하다", O에만 "~한 처리는 적정하다"처럼 나누지 말고, O와 X 모두 "~처리한 것은 적정하다.", "이러한 업무 처리는 적정하다." 같은 동일한 중립적 서술 어미를 사용하세요.\n' +
  '5. [난이도별 출제 기준 — 핵심 쟁점 1가지만 출제]\n' +
  '   - TARGET_DIFFICULTY가 "초급"일 때: 감사사례의 가장 기본적인 원칙·필수 절차·기본 금지사항 1가지를 쉽고 명확한 문장으로 출제하세요. (기본 실무 지식이 있으면 무난히 맞힐 수 있는 수준)\n' +
  '   - TARGET_DIFFICULTY가 "중급"일 때: 실무에서 자주 헷갈리는 대표적인 기준(본문에 명시된 금액·기한·비율·절차·대상 범위 등) 1가지를 일상적인 업무 상황 속에 자연스럽게 담아 한 번쯤 생각해 보게 출제하세요. (과도한 복합 함정, 예외의 예외, 지엽적 미세 숫자 장난 금지)\n' +
  '   - TARGET_OX_ANSWER가 "O"이면 본문 기준에 맞게 올바르게 처리한 상황을, "X"이면 감사 지적 내용에 해당하는 상황을 객관적 사실로만 서술하세요.\n' +
  '6. 본문에 없는 법령 조항·예외 규정·수치는 절대 지어내지 마세요. 이중부정이나 말장난을 피하고 정답이 명확해야 합니다.\n' +
  '7. explanation은 2~3문장(450자 이내)의 쉽고 명확한 평문으로 정답 이유, 본문에 근거한 법령·판단기준, 실무 유의사항을 설명하세요.\n' +
  '8. 마크다운 기호(**, *, # 등)는 절대 사용하지 말고 자연스러운 한국어 평문만 출력하세요.';

let hydrogenCooldownUntil = 0;

function getSummaryModelsToTry(): Array<{ model: string; thinkingLevel: ThinkingLevel }> {
  const now = Date.now();
  if (now < hydrogenCooldownUntil) {
    return [{ model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL }];
  }
  return [
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW },
    { model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL },
  ];
}

function markModelRateLimited(model: string, msg: string): void {
  if (model === 'gemini-4-hydrogen') {
    const cooldownMs = isDailyQuotaExhausted(msg) ? 30 * 60 * 1000 : 90 * 1000;
    hydrogenCooldownUntil = Date.now() + cooldownMs;
  }
}

function markModelTemporarilyUnavailable(model: string): void {
  if (model === 'gemini-4-hydrogen') {
    hydrogenCooldownUntil = Date.now() + 20 * 1000;
  }
}

async function generateSummaryWithRetry(promptText: string): Promise<string> {
  const ai = getGeminiClient();
  const modelsToTry = getSummaryModelsToTry();
  let lastError: unknown = null;

  for (const candidate of modelsToTry) {
    const maxAttempts = candidate.model === 'gemini-4-hydrogen' ? 1 : 2;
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
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        if (isAuthConfigError(msg)) {
          throw err;
        }
        if (isRateLimitError(msg)) {
          markModelRateLimited(candidate.model, msg);
          if (candidate.model === 'gemini-4-hydrogen' || isDailyQuotaExhausted(msg)) {
            break;
          }
        }
        if (
          msg.includes('503') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('DEADLINE_EXCEEDED') ||
          msg.includes('ETIMEDOUT') ||
          msg.includes('AbortError')
        ) {
          markModelTemporarilyUnavailable(candidate.model);
          if (candidate.model === 'gemini-4-hydrogen') {
            break;
          }
        }
        if (!isRetryableGeminiError(msg) || attempt === maxAttempts) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, getBackoffMs(msg, attempt)));
      }
    }
  }

  throw lastError;
}

async function generateBatchSummariesWithRetry(
  items: Array<{ id: string; text: string }>
): Promise<Array<{ id: string; summary: string }>> {
  const ai = getGeminiClient();
  const modelsToTry = getSummaryModelsToTry();
  let lastError: unknown = null;

  const combinedPrompt = items
    .map((item) => `=== CASE_ID: ${item.id} ===\n${item.text}`)
    .join('\n\n==============================\n\n')
    .slice(0, MAX_TOTAL_CHARS);

  for (const candidate of modelsToTry) {
    const maxAttempts = candidate.model === 'gemini-4-hydrogen' ? 1 : 2;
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
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        if (isAuthConfigError(msg)) {
          throw err;
        }
        if (isRateLimitError(msg)) {
          markModelRateLimited(candidate.model, msg);
          if (candidate.model === 'gemini-4-hydrogen' || isDailyQuotaExhausted(msg)) {
            break;
          }
        } else if (msg.includes('503') || msg.includes('UNAVAILABLE')) {
          markModelTemporarilyUnavailable(candidate.model);
          if (candidate.model === 'gemini-4-hydrogen') {
            break;
          }
        }
        if (!isRetryableGeminiError(msg) || attempt === maxAttempts) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, getBackoffMs(msg, attempt)));
      }
    }
  }

  throw lastError;
}

function stripMarkdownNoise(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\r\n/g, '\n')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeGeneratedQuizRow(row: {
  id?: unknown;
  type?: unknown;
  question?: unknown;
  options?: unknown;
  answerIndex?: unknown;
  explanation?: unknown;
}): GeneratedCaseQuiz | null {
  if (typeof row?.id !== 'string') return null;
  const id = row.id.trim().slice(0, 128);
  if (!id) return null;

  const question =
    typeof row.question === 'string' ? stripMarkdownNoise(row.question).slice(0, 500) : '';
  const explanation =
    typeof row.explanation === 'string'
      ? stripMarkdownNoise(row.explanation).slice(0, 800)
      : '';
  if (!question || !explanation) return null;

  const rawAnswer = Number(row.answerIndex);
  if (!Number.isFinite(rawAnswer)) return null;
  const answerIndex = Math.trunc(rawAnswer);
  if (answerIndex !== 0 && answerIndex !== 1) return null;

  return {
    id,
    type: 'ox',
    question,
    options: ['O (적정)', 'X (부적정)'],
    answerIndex,
    explanation,
  };
}

async function generateBatchQuizzesWithRetry(
  items: Array<{ id: string; text: string }>
): Promise<GeneratedCaseQuiz[]> {
  const ai = getGeminiClient();
  const modelsToTry = getSummaryModelsToTry();
  let lastError: unknown = null;

  const allowedIds = new Set(items.map((item) => item.id));
  const oxSeed = Math.floor(Math.random() * 2);
  const difficultySeed = Math.floor(Math.random() * 2);

  const combinedPrompt = items
    .map((item, idx) => {
      const targetOx = (idx + oxSeed) % 2 === 0 ? 'O' : 'X';
      const targetDifficulty =
        (Math.floor(idx / 2) + difficultySeed) % 2 === 0 ? '초급' : '중급';
      return `=== CASE_ID: ${item.id} ===\nTARGET_TYPE: ox | TARGET_OX_ANSWER: ${targetOx} | TARGET_DIFFICULTY: ${targetDifficulty}\n${item.text}`;
    })
    .join('\n\n==============================\n\n')
    .slice(0, MAX_TOTAL_CHARS);

  for (const candidate of modelsToTry) {
    const maxAttempts = candidate.model === 'gemini-4-hydrogen' ? 1 : 2;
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
                  type: {
                    type: Type.STRING,
                    description: '항상 "ox"',
                  },
                  question: {
                    type: Type.STRING,
                    description:
                      '노골적 정답 힌트 없이 중립적 어미로 작성한 1~2문장(60~160자 권장, 500자 이내) 초급·중급 실무 OX 질문',
                  },
                  options: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: '항상 ["O (적정)", "X (부적정)"]',
                  },
                  answerIndex: {
                    type: Type.INTEGER,
                    description: '정답 인덱스 (0: O 적정, 1: X 부적정)',
                  },
                  explanation: {
                    type: Type.STRING,
                    description:
                      '정답 이유, 본문 근거 법령·판단기준, 실무 유의사항을 알기 쉽게 담은 평문 해설 (2~3문장, 450자 이내)',
                  },
                },
                required: ['id', 'type', 'question', 'options', 'answerIndex', 'explanation'],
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
        const parsed = JSON.parse(rawJson) as Array<Record<string, unknown>>;
        if (!Array.isArray(parsed)) {
          throw new Error('INVALID_QUIZ_BATCH_JSON');
        }

        const deduped = new Map<string, GeneratedCaseQuiz>();
        for (const row of parsed) {
          const clean = sanitizeGeneratedQuizRow(row);
          if (clean && allowedIds.has(clean.id) && !deduped.has(clean.id)) {
            deduped.set(clean.id, clean);
          }
        }

        const results = Array.from(deduped.values());
        if (results.length === 0) {
          throw new Error('EMPTY_QUIZ_BATCH_RESPONSE');
        }
        return results;
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        if (isAuthConfigError(msg)) {
          throw err;
        }
        if (isRateLimitError(msg)) {
          markModelRateLimited(candidate.model, msg);
          if (candidate.model === 'gemini-4-hydrogen' || isDailyQuotaExhausted(msg)) {
            break;
          }
        } else if (
          msg.includes('503') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('DEADLINE_EXCEEDED') ||
          msg.includes('ETIMEDOUT') ||
          msg.includes('AbortError')
        ) {
          markModelTemporarilyUnavailable(candidate.model);
          if (candidate.model === 'gemini-4-hydrogen') {
            break;
          }
        }
        if (!isRetryableGeminiError(msg) || attempt === maxAttempts) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, getBackoffMs(msg, attempt)));
      }
    }
  }

  throw lastError;
}

type AiRouteKind = 'summary' | 'quiz';

function handleGeminiRouteError(
  err: unknown,
  res: Response,
  kind: AiRouteKind = 'summary'
): void {
  const message = err instanceof Error ? err.message : String(err);
  const logTag = kind === 'quiz' ? '[Gemini Quiz Error]' : '[Gemini Summarize Error]';
  const featureName = kind === 'quiz' ? 'AI OX 퀴즈' : 'AI 핵심요약';
  const shortName = kind === 'quiz' ? 'AI 퀴즈' : 'AI 요약';
  console.error(logTag, message);

  // Note: Reverse-proxy Nginx intercepts 403 and 502/503/504 and replaces the body
  // with HTML (converting 503 into HTTP 200 warmup.html). Always return JSON using
  // non-intercepted status codes (401, 429, 500) so the client receives structured errors.
  if (message === 'GEMINI_API_KEY_MISSING') {
    res.status(500).json({
      error:
        'GEMINI_API_KEY가 설정되지 않았습니다. Settings > Secrets 패널에서 API 키를 확인해 주세요.',
      fatal: true,
    });
    return;
  }

  if (
    message.includes('PERMISSION_DENIED') ||
    message.includes('API_KEY_INVALID') ||
    message.includes('403')
  ) {
    res.status(401).json({
      error:
        'Gemini API 키 인증에 실패했습니다. Settings > Secrets 패널에서 API 키를 확인해 주세요.',
      fatal: true,
    });
    return;
  }

  if (isRateLimitError(message)) {
    if (isDailyQuotaExhausted(message)) {
      res.status(429).json({
        error:
          '오늘의 Gemini API 무료 일일 사용량(RPD)이 소진되었습니다. 한도가 초기화되는 다음 날 다시 시도하거나, Settings > Secrets 패널에서 결제가 연결된 API 키로 변경해 주세요.',
        quotaType: 'daily',
        fatal: true,
      });
      return;
    }

    const retryMatch = message.match(/retry\s*(?:in|after)\s*([\d.]+)\s*s/i);
    const parsedRetrySec = retryMatch ? Number(retryMatch[1]) : NaN;
    const retryAfterMs =
      Number.isFinite(parsedRetrySec) && parsedRetrySec > 0
        ? Math.min(20000, Math.max(2000, Math.ceil(parsedRetrySec * 1000) + 400))
        : 5000;
    const waitHint = retryMatch
      ? `약 ${Math.ceil(Number(retryMatch[1]))}초`
      : '잠시(약 1분)';
    res.setHeader('Retry-After', String(Math.ceil(retryAfterMs / 1000)));
    res.status(429).json({
      error: `분당 ${shortName} 요청 한도(RPM/TPM)에 도달했습니다. ${waitHint} 후 다시 시도해 주세요. (무료 티어는 분당·일일 호출 횟수가 제한되어 있습니다)`,
      quotaType: 'rate',
      retryable: true,
      retryAfterMs,
    });
    return;
  }

  if (
    message.includes('503') ||
    message.includes('UNAVAILABLE') ||
    message.includes('DEADLINE_EXCEEDED') ||
    message.includes('ETIMEDOUT') ||
    message.includes('AbortError')
  ) {
    res.status(500).json({
      error: `${shortName} 서버가 일시적으로 혼잡하거나 응답이 지연되고 있습니다. 잠시 후 다시 시도해 주세요.`,
      retryable: true,
    });
    return;
  }

  res.status(500).json({
    error: `${featureName}을(를) 생성하는 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.`,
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
        const text = formatSectionsForPrompt(title, sections, 2500).slice(0, 4500);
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

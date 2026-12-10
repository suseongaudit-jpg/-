export const QUIZ_STATS_STORAGE_KEY = 'suseong_audit_quiz_stats_v1';
const MAX_TRACKED_SOLVED_IDS = 1000;
const MAX_COUNTER_VALUE = 1000000;
const MAX_TODAY_COUNTER_VALUE = 100000;
const VALID_SOLVED_ID_RE = /^[a-zA-Z0-9_:-]{1,140}$/;

export interface QuizStats {
  totalAnswered: number;
  totalCorrect: number;
  currentStreak: number;
  bestStreak: number;
  todayDateKey: string;
  todayAnswered: number;
  todayCorrect: number;
  completedRounds: number;
  perfectRounds: number;
  solvedIds: string[];
}

export interface QuizBadgeDefinition {
  id: string;
  title: string;
  description: string;
  unlocked: boolean;
  progressText: string;
}

export function getTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createEmptyQuizStats(): QuizStats {
  return {
    totalAnswered: 0,
    totalCorrect: 0,
    currentStreak: 0,
    bestStreak: 0,
    todayDateKey: getTodayDateKey(),
    todayAnswered: 0,
    todayCorrect: 0,
    completedRounds: 0,
    perfectRounds: 0,
    solvedIds: [],
  };
}

function clampInt(raw: unknown, min: number, max: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return min;
  return Math.min(max, Math.max(min, Math.trunc(num)));
}

export function normalizeQuizStats(raw: Partial<QuizStats> | null | undefined): QuizStats {
  const todayKey = getTodayDateKey();
  if (!raw || typeof raw !== 'object') {
    return createEmptyQuizStats();
  }

  const totalAnswered = clampInt(raw.totalAnswered, 0, MAX_COUNTER_VALUE);
  const totalCorrect = clampInt(raw.totalCorrect, 0, totalAnswered);
  const currentStreak = clampInt(raw.currentStreak, 0, MAX_COUNTER_VALUE);
  const bestStreak = clampInt(raw.bestStreak, currentStreak, MAX_COUNTER_VALUE);
  const isSameDay = raw.todayDateKey === todayKey;
  const todayAnswered = isSameDay ? clampInt(raw.todayAnswered, 0, MAX_TODAY_COUNTER_VALUE) : 0;
  const todayCorrect = isSameDay ? clampInt(raw.todayCorrect, 0, todayAnswered) : 0;
  const completedRounds = clampInt(raw.completedRounds, 0, MAX_COUNTER_VALUE);
  const perfectRounds = clampInt(raw.perfectRounds, 0, completedRounds);

  const uniqueSolved: string[] = [];
  const seen = new Set<string>();
  if (Array.isArray(raw.solvedIds)) {
    for (const item of raw.solvedIds) {
      if (typeof item !== 'string') continue;
      const trimmed = item.trim();
      if (!VALID_SOLVED_ID_RE.test(trimmed) || seen.has(trimmed)) continue;
      seen.add(trimmed);
      uniqueSolved.push(trimmed);
    }
  }

  return {
    totalAnswered,
    totalCorrect,
    currentStreak,
    bestStreak,
    todayDateKey: todayKey,
    todayAnswered,
    todayCorrect,
    completedRounds,
    perfectRounds,
    solvedIds: uniqueSolved.slice(-MAX_TRACKED_SOLVED_IDS),
  };
}

export function hasQuizProgress(stats: QuizStats): boolean {
  return (
    stats.totalAnswered > 0 ||
    stats.completedRounds > 0 ||
    stats.solvedIds.length > 0
  );
}

export function loadQuizStats(): QuizStats {
  const fallback = createEmptyQuizStats();
  if (typeof window === 'undefined') return fallback;

  try {
    const raw = window.localStorage.getItem(QUIZ_STATS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<QuizStats>;
    return normalizeQuizStats(parsed);
  } catch {
    return fallback;
  }
}

export function persistQuizStats(stats: QuizStats): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(QUIZ_STATS_STORAGE_KEY, JSON.stringify(normalizeQuizStats(stats)));
  } catch {
    // Ignore localStorage quota or private browsing errors
  }
}

export function clearLocalQuizStats(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(QUIZ_STATS_STORAGE_KEY);
  } catch {
    // Ignore localStorage errors
  }
}

export function applyQuizAnswer(
  prev: QuizStats,
  quizId: string,
  isCorrect: boolean
): QuizStats {
  const base = normalizeQuizStats(prev);
  const nextStreak = isCorrect ? base.currentStreak + 1 : 0;
  const nextBestStreak = Math.max(base.bestStreak, nextStreak);
  const nextSolvedSet = new Set(base.solvedIds);
  const cleanId = quizId.trim();
  if (VALID_SOLVED_ID_RE.test(cleanId)) {
    nextSolvedSet.add(cleanId);
  }
  const nextSolvedIds = Array.from(nextSolvedSet).slice(-MAX_TRACKED_SOLVED_IDS);

  return normalizeQuizStats({
    totalAnswered: base.totalAnswered + 1,
    totalCorrect: base.totalCorrect + (isCorrect ? 1 : 0),
    currentStreak: nextStreak,
    bestStreak: nextBestStreak,
    todayDateKey: base.todayDateKey,
    todayAnswered: base.todayAnswered + 1,
    todayCorrect: base.todayCorrect + (isCorrect ? 1 : 0),
    completedRounds: base.completedRounds,
    perfectRounds: base.perfectRounds,
    solvedIds: nextSolvedIds,
  });
}

export function applyQuizRoundCompleted(
  prev: QuizStats,
  totalQuestions: number,
  correctCount: number
): QuizStats {
  const base = normalizeQuizStats(prev);
  const isPerfect = totalQuestions >= 3 && correctCount === totalQuestions;
  return normalizeQuizStats({
    ...base,
    completedRounds: base.completedRounds + 1,
    perfectRounds: base.perfectRounds + (isPerfect ? 1 : 0),
  });
}

export function mergeQuizStats(cloudRaw: QuizStats, localRaw: QuizStats): QuizStats {
  const cloud = normalizeQuizStats(cloudRaw);
  const local = normalizeQuizStats(localRaw);
  if (!hasQuizProgress(local)) {
    return cloud;
  }
  if (!hasQuizProgress(cloud)) {
    return local;
  }

  const totalAnswered = Math.min(MAX_COUNTER_VALUE, cloud.totalAnswered + local.totalAnswered);
  const totalCorrect = Math.min(totalAnswered, cloud.totalCorrect + local.totalCorrect);

  let currentStreak = cloud.currentStreak;
  if (local.totalAnswered > 0) {
    currentStreak =
      local.currentStreak === local.totalAnswered
        ? cloud.currentStreak + local.currentStreak
        : local.currentStreak;
  }
  currentStreak = Math.min(MAX_COUNTER_VALUE, Math.max(0, currentStreak));
  const bestStreak = Math.min(
    MAX_COUNTER_VALUE,
    Math.max(cloud.bestStreak, local.bestStreak, currentStreak)
  );

  const todayAnswered = Math.min(MAX_TODAY_COUNTER_VALUE, cloud.todayAnswered + local.todayAnswered);
  const todayCorrect = Math.min(todayAnswered, cloud.todayCorrect + local.todayCorrect);
  const completedRounds = Math.min(MAX_COUNTER_VALUE, cloud.completedRounds + local.completedRounds);
  const perfectRounds = Math.min(completedRounds, cloud.perfectRounds + local.perfectRounds);

  const mergedSolvedSet = new Set<string>([...cloud.solvedIds, ...local.solvedIds]);
  const solvedIds = Array.from(mergedSolvedSet).slice(-MAX_TRACKED_SOLVED_IDS);

  return normalizeQuizStats({
    totalAnswered,
    totalCorrect,
    currentStreak,
    bestStreak,
    todayDateKey: getTodayDateKey(),
    todayAnswered,
    todayCorrect,
    completedRounds,
    perfectRounds,
    solvedIds,
  });
}

export function recordQuizAnswer(
  prev: QuizStats,
  quizId: string,
  isCorrect: boolean
): QuizStats {
  const next = applyQuizAnswer(prev, quizId, isCorrect);
  persistQuizStats(next);
  return next;
}

export function recordQuizRoundCompleted(
  prev: QuizStats,
  totalQuestions: number,
  correctCount: number
): QuizStats {
  const next = applyQuizRoundCompleted(prev, totalQuestions, correctCount);
  persistQuizStats(next);
  return next;
}

export function resetQuizStats(): QuizStats {
  const empty = createEmptyQuizStats();
  persistQuizStats(empty);
  return empty;
}

export function getQuizBadges(stats: QuizStats): QuizBadgeDefinition[] {
  return [
    {
      id: 'steady_start',
      title: '성실한 첫걸음',
      description: '감사 퀴즈 누적 30문항 이상 풀이',
      unlocked: stats.totalAnswered >= 30,
      progressText: `${Math.min(stats.totalAnswered, 30)}/30`,
    },
    {
      id: 'streak_10',
      title: '10연속 정확 판별',
      description: '10문항 연속 정답 달성',
      unlocked: stats.bestStreak >= 10,
      progressText: `${Math.min(stats.bestStreak, 10)}/10`,
    },
    {
      id: 'streak_25',
      title: '25연속 감사 마스터',
      description: '25문항 연속 정답 달성',
      unlocked: stats.bestStreak >= 25,
      progressText: `${Math.min(stats.bestStreak, 25)}/25`,
    },
    {
      id: 'perfect_round_10',
      title: '만점 라운드 장인',
      description: '3문항 이상 만점 라운드 10회 달성',
      unlocked: stats.perfectRounds >= 10,
      progressText: `${Math.min(stats.perfectRounds, 10)}/10`,
    },
    {
      id: 'rounds_30',
      title: '꾸준한 감사 루틴',
      description: '퀴즈 라운드 누적 30회 완료',
      unlocked: stats.completedRounds >= 30,
      progressText: `${Math.min(stats.completedRounds, 30)}/30`,
    },
    {
      id: 'correct_150',
      title: '150문항 정복',
      description: '누적 150문항 이상 정답 달성',
      unlocked: stats.totalCorrect >= 150,
      progressText: `${Math.min(stats.totalCorrect, 150)}/150`,
    },
  ];
}

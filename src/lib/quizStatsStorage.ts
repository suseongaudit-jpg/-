const QUIZ_STATS_STORAGE_KEY = 'suseong_audit_quiz_stats_v1';
const MAX_TRACKED_SOLVED_IDS = 1000;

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

export function loadQuizStats(): QuizStats {
  const todayKey = getTodayDateKey();
  const fallback = createEmptyQuizStats();
  if (typeof window === 'undefined') return fallback;

  try {
    const raw = window.localStorage.getItem(QUIZ_STATS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<QuizStats>;
    const isSameDay = parsed.todayDateKey === todayKey;
    const solvedIds = Array.isArray(parsed.solvedIds)
      ? parsed.solvedIds.filter((v): v is string => typeof v === 'string' && v.length > 0).slice(-MAX_TRACKED_SOLVED_IDS)
      : [];

    return {
      totalAnswered: Math.max(0, Math.trunc(Number(parsed.totalAnswered) || 0)),
      totalCorrect: Math.max(0, Math.trunc(Number(parsed.totalCorrect) || 0)),
      currentStreak: Math.max(0, Math.trunc(Number(parsed.currentStreak) || 0)),
      bestStreak: Math.max(0, Math.trunc(Number(parsed.bestStreak) || 0)),
      todayDateKey: todayKey,
      todayAnswered: isSameDay ? Math.max(0, Math.trunc(Number(parsed.todayAnswered) || 0)) : 0,
      todayCorrect: isSameDay ? Math.max(0, Math.trunc(Number(parsed.todayCorrect) || 0)) : 0,
      completedRounds: Math.max(0, Math.trunc(Number(parsed.completedRounds) || 0)),
      perfectRounds: Math.max(0, Math.trunc(Number(parsed.perfectRounds) || 0)),
      solvedIds,
    };
  } catch {
    return fallback;
  }
}

function persistQuizStats(stats: QuizStats): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(QUIZ_STATS_STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // Ignore localStorage quota or private browsing errors
  }
}

export function recordQuizAnswer(
  prev: QuizStats,
  quizId: string,
  isCorrect: boolean
): QuizStats {
  const todayKey = getTodayDateKey();
  const isSameDay = prev.todayDateKey === todayKey;
  const nextStreak = isCorrect ? prev.currentStreak + 1 : 0;
  const nextBestStreak = Math.max(prev.bestStreak, nextStreak);
  const nextSolvedSet = new Set(prev.solvedIds);
  if (quizId) nextSolvedSet.add(quizId);
  const nextSolvedIds = Array.from(nextSolvedSet).slice(-MAX_TRACKED_SOLVED_IDS);

  const next: QuizStats = {
    totalAnswered: prev.totalAnswered + 1,
    totalCorrect: prev.totalCorrect + (isCorrect ? 1 : 0),
    currentStreak: nextStreak,
    bestStreak: nextBestStreak,
    todayDateKey: todayKey,
    todayAnswered: (isSameDay ? prev.todayAnswered : 0) + 1,
    todayCorrect: (isSameDay ? prev.todayCorrect : 0) + (isCorrect ? 1 : 0),
    completedRounds: prev.completedRounds,
    perfectRounds: prev.perfectRounds,
    solvedIds: nextSolvedIds,
  };
  persistQuizStats(next);
  return next;
}

export function recordQuizRoundCompleted(
  prev: QuizStats,
  totalQuestions: number,
  correctCount: number
): QuizStats {
  const isPerfect = totalQuestions >= 3 && correctCount === totalQuestions;
  const next: QuizStats = {
    ...prev,
    completedRounds: prev.completedRounds + 1,
    perfectRounds: prev.perfectRounds + (isPerfect ? 1 : 0),
  };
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
      id: 'first_check',
      title: '첫 판별 완료',
      description: '감사 퀴즈 1문항 이상 풀이',
      unlocked: stats.totalAnswered >= 1,
      progressText: `${Math.min(stats.totalAnswered, 1)}/1`,
    },
    {
      id: 'streak_3',
      title: '3연속 적정 판별',
      description: '3문항 연속 정답 달성',
      unlocked: stats.bestStreak >= 3,
      progressText: `${Math.min(stats.bestStreak, 3)}/3`,
    },
    {
      id: 'streak_5',
      title: '5연속 감사 마스터',
      description: '5문항 연속 정답 달성',
      unlocked: stats.bestStreak >= 5,
      progressText: `${Math.min(stats.bestStreak, 5)}/5`,
    },
    {
      id: 'perfect_round',
      title: '만점 라운드',
      description: '3문항 이상 라운드 전 문항 정답',
      unlocked: stats.perfectRounds >= 1,
      progressText: stats.perfectRounds >= 1 ? `${stats.perfectRounds}회` : '0/1',
    },
    {
      id: 'solved_10',
      title: '10문항 정복',
      description: '누적 10문항 이상 풀이 완료',
      unlocked: stats.totalAnswered >= 10,
      progressText: `${Math.min(stats.totalAnswered, 10)}/10`,
    },
    {
      id: 'daily_routine',
      title: '오늘의 청렴 루틴',
      description: '오늘 3문항 이상 풀이 완료',
      unlocked: stats.todayAnswered >= 3,
      progressText: `${Math.min(stats.todayAnswered, 3)}/3`,
    },
  ];
}

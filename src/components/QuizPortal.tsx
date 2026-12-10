import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Cloud,
  Flame,
  LogIn,
  Play,
  RotateCcw,
  Scale,
  Search,
  Settings2,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  AUDIT_CATEGORIES,
  type AuditCaseRecord,
  type AuditCategory,
} from '../types/audit';
import { fetchAiSummaryForCase } from '../lib/aiSummaryClient';
import {
  getQuizBadges,
  type QuizStats,
} from '../lib/quizStatsStorage';
import { AuditCaseCard } from './AuditCaseCard';
import { ConfirmModal } from './ConfirmModal';

type QuizPhase = 'lobby' | 'playing' | 'result';

const COUNT_OPTIONS = [1, 3, 5, 10] as const;

interface PlayableQuizItem {
  id: string;
  category: AuditCategory;
  type: 'ox';
  question: string;
  options: string[];
  answerIndex: number;
  explanation: string;
  sourceCase: AuditCaseRecord;
}

interface RoundAnswerRecord {
  item: PlayableQuizItem;
  selectedIndex: number;
  isCorrect: boolean;
}

interface QuizPortalProps {
  cases: AuditCaseRecord[];
  isLoading: boolean;
  isAdmin: boolean;
  favoriteIds: string[];
  stats: QuizStats;
  userEmail?: string | null;
  isQuizStatsCloudSynced?: boolean;
  isQuizStatsSyncing?: boolean;
  authBusy?: boolean;
  onSignInForQuizStats?: () => void;
  onRecordQuizAnswer: (quizId: string, isCorrect: boolean) => void;
  onRecordQuizRoundCompleted: (totalQuestions: number, correctCount: number) => void;
  onResetQuizStats: () => void;
  onToggleFavorite: (caseId: string) => void;
  onSearchKeyword: (keyword: string) => void;
  onNavigateSearch: () => void;
  onNavigateAdminQuiz: () => void;
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function selectRoundItems(
  pool: PlayableQuizItem[],
  count: number,
  solvedIds: string[]
): PlayableQuizItem[] {
  if (pool.length === 0) return [];
  const solvedSet = new Set(solvedIds);
  const unsolved = shuffleArray(pool.filter((item) => !solvedSet.has(item.id)));
  const solved = shuffleArray(pool.filter((item) => solvedSet.has(item.id)));
  return [...unsolved, ...solved].slice(0, Math.min(count, pool.length));
}

export const QuizPortal: React.FC<QuizPortalProps> = ({
  cases,
  isLoading,
  isAdmin,
  favoriteIds,
  stats,
  userEmail = null,
  isQuizStatsCloudSynced = false,
  isQuizStatsSyncing = false,
  authBusy = false,
  onSignInForQuizStats,
  onRecordQuizAnswer,
  onRecordQuizRoundCompleted,
  onResetQuizStats,
  onToggleFavorite,
  onSearchKeyword,
  onNavigateSearch,
  onNavigateAdminQuiz,
}) => {
  const prefersReducedMotion = useReducedMotion();

  const [phase, setPhase] = useState<QuizPhase>('lobby');
  const [categoryFilter, setCategoryFilter] = useState<string>('전체');
  const [questionCount, setQuestionCount] = useState<number>(5);

  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  // Active Round State
  const [roundItems, setRoundItems] = useState<PlayableQuizItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [roundAnswers, setRoundAnswers] = useState<RoundAnswerRecord[]>([]);
  const [roundBestStreak, setRoundBestStreak] = useState(0);
  const [roundCurrentStreak, setRoundCurrentStreak] = useState(0);
  const [isDailySingleMode, setIsDailySingleMode] = useState(false);

  // Inline source case viewer state (for AuditCaseCard)
  const [expandedCaseIds, setExpandedCaseIds] = useState<Record<string, boolean>>({});
  const [expandedReviewIds, setExpandedReviewIds] = useState<Record<string, boolean>>({});
  const [summaryById, setSummaryById] = useState<Record<string, string>>({});
  const [summaryLoadingIds, setSummaryLoadingIds] = useState<Record<string, boolean>>({});
  const [summaryErrorById, setSummaryErrorById] = useState<Record<string, string>>({});
  const [summaryVisibleIds, setSummaryVisibleIds] = useState<Record<string, boolean>>({});

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const caseQuizItems = useMemo<PlayableQuizItem[]>(() => {
    const items: PlayableQuizItem[] = [];
    for (const record of cases) {
      if (!record.quiz || record.quiz.type !== 'ox') continue;
      items.push({
        id: `case:${record.id}`,
        category: record.category,
        type: 'ox',
        question: record.quiz.question,
        options: ['O (맞다)', 'X (틀리다)'],
        answerIndex: record.quiz.answerIndex === 0 ? 0 : 1,
        explanation: record.quiz.explanation,
        sourceCase: record,
      });
    }
    return items;
  }, [cases]);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of caseQuizItems) {
      map.set(item.category, (map.get(item.category) || 0) + 1);
    }
    return map;
  }, [caseQuizItems]);

  const filteredPool = useMemo(() => {
    if (categoryFilter === '전체') return caseQuizItems;
    return caseQuizItems.filter((item) => item.category === categoryFilter);
  }, [caseQuizItems, categoryFilter]);

  const unsolvedInPoolCount = useMemo(() => {
    const solvedSet = new Set(stats.solvedIds);
    return filteredPool.filter((item) => !solvedSet.has(item.id)).length;
  }, [filteredPool, stats.solvedIds]);

  const lastDailyQuizIdRef = useRef<string | null>(null);

  const accuracyPct =
    stats.totalAnswered > 0
      ? Math.round((stats.totalCorrect / stats.totalAnswered) * 100)
      : 0;

  const badges = useMemo(() => getQuizBadges(stats), [stats]);
  const unlockedBadgeCount = badges.filter((b) => b.unlocked).length;

  const startRoundWithItems = useCallback(
    (items: PlayableQuizItem[], dailyMode = false) => {
      if (items.length === 0) return;
      setRoundItems(items);
      setCurrentIndex(0);
      setSelectedIndex(null);
      setRoundAnswers([]);
      setRoundBestStreak(0);
      setRoundCurrentStreak(0);
      setExpandedCaseIds({});
      setExpandedReviewIds({});
      setIsDailySingleMode(dailyMode);
      setPhase('playing');
      window.scrollTo({ top: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
    },
    [prefersReducedMotion]
  );

  const handleStartConfiguredRound = useCallback(() => {
    const picked = selectRoundItems(filteredPool, questionCount, stats.solvedIds);
    startRoundWithItems(picked, false);
  }, [filteredPool, questionCount, stats.solvedIds, startRoundWithItems]);

  const handleStartDailyOne = useCallback(() => {
    if (caseQuizItems.length === 0) return;
    const candidatePool =
      caseQuizItems.length > 1 && lastDailyQuizIdRef.current
        ? caseQuizItems.filter((item) => item.id !== lastDailyQuizIdRef.current)
        : caseQuizItems;
    const picked = selectRoundItems(candidatePool, 1, stats.solvedIds);
    if (picked.length === 0) return;
    lastDailyQuizIdRef.current = picked[0].id;
    startRoundWithItems(picked, true);
  }, [caseQuizItems, stats.solvedIds, startRoundWithItems]);

  const handleReplayRound = useCallback(() => {
    const pool = filteredPool.length > 0 ? filteredPool : caseQuizItems;
    const count = isDailySingleMode ? 3 : questionCount;
    const picked = selectRoundItems(pool, count, stats.solvedIds);
    startRoundWithItems(picked, false);
  }, [
    filteredPool,
    caseQuizItems,
    isDailySingleMode,
    questionCount,
    stats.solvedIds,
    startRoundWithItems,
  ]);

  const currentItem = roundItems[currentIndex] || null;
  const isAnswered = selectedIndex !== null;

  const handleSelectOption = useCallback(
    (optionIdx: number) => {
      if (!currentItem || selectedIndex !== null) return;
      if (optionIdx < 0 || optionIdx >= currentItem.options.length) return;

      const isCorrect = optionIdx === currentItem.answerIndex;
      setSelectedIndex(optionIdx);
      setRoundAnswers((prev) => [
        ...prev,
        { item: currentItem, selectedIndex: optionIdx, isCorrect },
      ]);

      setRoundCurrentStreak((prev) => {
        const next = isCorrect ? prev + 1 : 0;
        setRoundBestStreak((best) => Math.max(best, next));
        return next;
      });

      onRecordQuizAnswer(currentItem.id, isCorrect);
    },
    [currentItem, selectedIndex, onRecordQuizAnswer]
  );

  const handleNextQuestion = useCallback(() => {
    if (!currentItem || selectedIndex === null) return;
    if (currentIndex + 1 < roundItems.length) {
      setCurrentIndex((prev) => prev + 1);
      setSelectedIndex(null);
      setExpandedCaseIds({});
      window.scrollTo({ top: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
    } else {
      const correctCount = roundAnswers.filter((a) => a.isCorrect).length;
      onRecordQuizRoundCompleted(roundItems.length, correctCount);
      setPhase('result');
      window.scrollTo({ top: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
    }
  }, [
    currentItem,
    selectedIndex,
    currentIndex,
    roundItems.length,
    roundAnswers,
    onRecordQuizRoundCompleted,
    prefersReducedMotion,
  ]);

  // Keyboard shortcuts while playing (O/X, 1-4, Enter)
  useEffect(() => {
    if (phase !== 'playing' || !currentItem) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (selectedIndex === null) {
        const keyLower = e.key.toLowerCase();
        if (keyLower === 'o' || e.key === '1') {
          e.preventDefault();
          handleSelectOption(0);
        } else if (keyLower === 'x' || e.key === '2') {
          e.preventDefault();
          handleSelectOption(1);
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        handleNextQuestion();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [phase, currentItem, selectedIndex, handleSelectOption, handleNextQuestion]);

  // AI Summary support inside inline AuditCaseCard viewer (prefers pre-saved aiSummary)
  const loadSummaryForCase = useCallback(async (record: AuditCaseRecord) => {
    setSummaryLoadingIds((prev) => ({ ...prev, [record.id]: true }));
    setSummaryErrorById((prev) => ({ ...prev, [record.id]: '' }));
    try {
      const text = await fetchAiSummaryForCase({
        caseId: record.id,
        title: record.title,
        legalBasis: record.legalBasis,
        findingDetails: record.findingDetails,
        subItems: record.subItems,
      });
      setSummaryById((prev) => ({ ...prev, [record.id]: text }));
    } catch (err) {
      setSummaryErrorById((prev) => ({
        ...prev,
        [record.id]:
          err instanceof Error
            ? err.message
            : 'AI 핵심요약을 불러오지 못했습니다.',
      }));
    } finally {
      setSummaryLoadingIds((prev) => ({ ...prev, [record.id]: false }));
    }
  }, []);

  const handleToggleAiSummary = useCallback(
    (record: AuditCaseRecord) => {
      const currentlyVisible = Boolean(summaryVisibleIds[record.id]);
      if (currentlyVisible) {
        setSummaryVisibleIds((prev) => ({ ...prev, [record.id]: false }));
        return;
      }
      setSummaryVisibleIds((prev) => ({ ...prev, [record.id]: true }));
      const existing = summaryById[record.id] || record.aiSummary;
      if (existing && !summaryById[record.id]) {
        setSummaryById((prev) => ({ ...prev, [record.id]: existing }));
        return;
      }
      if (!existing && !summaryLoadingIds[record.id]) {
        void loadSummaryForCase(record);
      }
    },
    [summaryVisibleIds, summaryById, summaryLoadingIds, loadSummaryForCase]
  );

  const renderInlineCaseCard = (record: AuditCaseRecord) => (
    <div className="mt-4 pt-4 border-t border-slate-200">
      <AuditCaseCard
        record={record}
        searchTerms={[]}
        isFavorite={favoriteSet.has(record.id)}
        isCollapsed={false}
        summaryText={summaryById[record.id] || record.aiSummary || ''}
        isSummaryLoading={Boolean(summaryLoadingIds[record.id])}
        summaryError={summaryErrorById[record.id]}
        isSummaryVisible={Boolean(summaryVisibleIds[record.id])}
        onToggleFavorite={onToggleFavorite}
        onToggleCollapse={() =>
          setExpandedCaseIds((prev) => ({ ...prev, [record.id]: false }))
        }
        onToggleAiSummary={handleToggleAiSummary}
        onRetryAiSummary={(rec) => void loadSummaryForCase(rec)}
        onCloseAiSummary={(id) =>
          setSummaryVisibleIds((prev) => ({ ...prev, [id]: false }))
        }
        onKeywordClick={(kw) => onSearchKeyword(kw)}
      />
    </div>
  );

  // Result Metrics
  const roundCorrectCount = roundAnswers.filter((a) => a.isCorrect).length;
  const roundTotalCount = roundItems.length;
  const roundAccuracyPct =
    roundTotalCount > 0 ? Math.round((roundCorrectCount / roundTotalCount) * 100) : 0;

  const resultHeadline =
    roundAccuracyPct === 100
      ? '모든 문항을 정확하게 판별했습니다!'
      : roundAccuracyPct >= 70
      ? '탄탄한 감사·실무 감각을 갖추고 계시네요.'
      : roundAccuracyPct >= 40
      ? '핵심 판단기준을 한 번 더 짚어보세요.'
      : '오답 해설과 관련 사례를 확인해 두면 실무에 큰 도움이 됩니다.';

  const progressRatio =
    roundTotalCount > 0
      ? (currentIndex + (isAnswered ? 1 : 0)) / roundTotalCount
      : 0;

  return (
    <div className="max-w-[1040px] mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
      <AnimatePresence mode="wait">
        {/* PHASE 1: LOBBY */}
        {phase === 'lobby' && (
          <motion.div
            key="quiz-lobby"
            initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-6"
          >
            {/* Institutional Header Banner */}
            <section className="rounded-2xl bg-gradient-to-br from-[#0f1f45] via-[#173268] to-[#1e4489] text-white px-6 py-7 sm:px-9 sm:py-9 shadow-sm">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
                <div className="space-y-2.5 max-w-xl">
                  <p className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-100/90 tracking-wide">
                    <Scale className="w-3.5 h-3.5 text-[#95C94B]" />
                    <span>수성구 자체감사 OX 퀴즈</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      총 {caseQuizItems.length}문항 저장됨
                    </span>
                  </p>
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                    OX 미니 퀴즈로 풀어보기!
                  </h1>
                  <p className="text-sm text-blue-100/90 leading-relaxed">
                    감사사례 검색 웹앱에 등록된 사례의 핵심 내용을 O/X 퀴즈로 빠르게 확인해 보세요.
                    <br />
                    풀이 직후 해설과 원문 사례를 바로 확인할 수 있습니다.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row md:flex-col items-stretch sm:items-center md:items-end gap-2.5 shrink-0">
                  <button
                    type="button"
                    disabled={caseQuizItems.length === 0}
                    onClick={handleStartDailyOne}
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold rounded-xl bg-white text-[#0f1f45] hover:bg-blue-50 active:scale-[0.99] transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-4 h-4 text-[#006B3F] daily-quiz-sparkle-icon" />
                    <span className="daily-quiz-sparkle-text">오늘의 1문제 바로 풀기</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <span className="text-xs text-blue-100/80 text-center md:text-right tabular-nums">
                    {caseQuizItems.length === 0 && !isLoading
                      ? '등록된 사례 퀴즈가 아직 없습니다'
                      : isLoading && caseQuizItems.length === 0
                      ? '저장된 사례 퀴즈를 불러오는 중입니다'
                      : `저장된 사례 OX 퀴즈 ${caseQuizItems.length}건 중 1문제 랜덤 출제`}
                  </span>
                </div>
              </div>
            </section>

            {/* Personal Local Progress Strip */}
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
                <div className="px-5 py-4">
                  <div className="text-xs text-slate-500 flex items-center gap-1">
                    <Flame className="w-3.5 h-3.5 text-amber-600" />
                    <span>현재 연속 정답</span>
                  </div>
                  <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                    {stats.currentStreak}
                    <span className="text-xs font-medium text-slate-500 ml-1">연속</span>
                  </div>
                </div>
                <div className="px-5 py-4">
                  <div className="text-xs text-slate-500">최고 연속 기록</div>
                  <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                    {stats.bestStreak}
                    <span className="text-xs font-medium text-slate-500 ml-1">연속</span>
                  </div>
                </div>
                <div className="px-5 py-4">
                  <div className="text-xs text-slate-500">누적 정답률</div>
                  <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                    {stats.totalAnswered > 0 ? `${accuracyPct}%` : '-'}
                    <span className="text-xs font-medium text-slate-500 ml-1.5">
                      ({stats.totalCorrect}/{stats.totalAnswered})
                    </span>
                  </div>
                </div>
                <div className="px-5 py-4 flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs text-slate-500">오늘 풀이</div>
                    <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                      {stats.todayAnswered}
                      <span className="text-xs font-medium text-slate-500 ml-1">문항</span>
                    </div>
                  </div>
                  {(stats.totalAnswered > 0 || stats.completedRounds > 0) && (
                    <button
                      type="button"
                      onClick={() => setResetConfirmOpen(true)}
                      title="풀이 기록 초기화"
                      className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-red-700 transition-colors cursor-pointer shrink-0 pt-0.5"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>초기화</span>
                    </button>
                  )}
                </div>
              </div>
              <div className="border-t border-slate-100 bg-slate-50/60 px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                {isQuizStatsCloudSynced ? (
                  <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                    <Cloud className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {isQuizStatsSyncing
                        ? 'Google 계정에 풀이·배지 기록을 동기화하는 중...'
                        : `${userEmail || 'Google 계정'}에 풀이·배지 기록 자동 동기화됨`}
                    </span>
                  </span>
                ) : (
                  <>
                    <span className="text-slate-500">
                      현재 브라우저에 임시 저장 중 · Google 로그인 시 다른 기기에서도 풀이·배지 기록이 자동 동기화됩니다.
                    </span>
                    {onSignInForQuizStats && (
                      <button
                        type="button"
                        disabled={authBusy}
                        onClick={onSignInForQuizStats}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-900 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Google 로그인하여 동기화</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </section>

            {/* Round Configuration Card */}
            <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-7 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <Settings2 className="w-4 h-4 text-blue-900" />
                  <h2 className="text-base font-semibold text-slate-900">퀴즈 라운드 설정</h2>
                </div>
                <p className="text-xs text-slate-500 tabular-nums">
                  저장된 사례 퀴즈 {caseQuizItems.length}건
                </p>
              </div>

              {/* Count Selection */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-slate-700">문항 수</span>
                <div className="flex flex-wrap items-center gap-2">
                  {COUNT_OPTIONS.map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setQuestionCount(cnt)}
                      className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                        questionCount === cnt
                          ? 'bg-blue-900 text-white border-blue-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {cnt}문제
                    </button>
                  ))}
                </div>
              </div>

              {/* Category Filter */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-slate-700">분야 선택</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('전체')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                      categoryFilter === '전체'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    전체 ({caseQuizItems.length})
                  </button>
                  {AUDIT_CATEGORIES.map((cat) => {
                    const cnt = categoryCounts.get(cat) || 0;
                    if (cnt === 0) return null;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategoryFilter(cat)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                          categoryFilter === cat
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {cat} ({cnt})
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Start Action Footer */}
              <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="text-xs text-slate-600 tabular-nums">
                  {filteredPool.length > 0 ? (
                    <>
                      조건에 맞는 <strong className="text-slate-900">{filteredPool.length}문항</strong>{' '}
                      중{' '}
                      <strong className="text-blue-900">
                        {Math.min(questionCount, filteredPool.length)}문항
                      </strong>{' '}
                      출제
                      <span className="text-slate-400 mx-1.5" aria-hidden="true">
                        ·
                      </span>
                      <span>
                        {unsolvedInPoolCount > 0
                          ? `안 푼 문제 ${unsolvedInPoolCount}건 우선 출제`
                          : '모든 문항을 1회 이상 풀었습니다 (랜덤 복습)'}
                      </span>
                    </>
                  ) : isLoading ? (
                    <span>저장된 사례 퀴즈를 불러오는 중입니다...</span>
                  ) : caseQuizItems.length === 0 ? (
                    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span>아직 등록된 사례 OX 퀴즈가 없습니다.</span>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={onNavigateAdminQuiz}
                          className="text-blue-900 font-semibold underline underline-offset-2 hover:text-blue-700 cursor-pointer"
                        >
                          자료 관리 → 퀴즈 관리에서 사례 퀴즈 생성하기
                        </button>
                      )}
                    </span>
                  ) : (
                    <span>선택한 조건에 해당하는 퀴즈가 없습니다. 필터를 조정해 주세요.</span>
                  )}
                </div>

                <button
                  type="button"
                  disabled={filteredPool.length === 0}
                  onClick={handleStartConfiguredRound}
                  className="quiz-start-border-spin inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white rounded-xl transition-transform active:scale-[0.99] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>퀴즈 시작하기</span>
                </button>
              </div>
            </section>

            {/* Milestone Badges Grid */}
            <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-7 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Award className="w-4 h-4 text-[#006B3F]" />
                  <h2 className="text-base font-semibold text-slate-900">학습 배지</h2>
                </div>
                <span className="text-xs text-slate-500 tabular-nums">
                  {unlockedBadgeCount} / {badges.length} 달성
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {badges.map((badge) => (
                  <div
                    key={badge.id}
                    className={`rounded-xl border p-4 flex items-start gap-3 transition-colors ${
                      badge.unlocked
                        ? 'border-emerald-200 bg-emerald-50/40'
                        : 'border-slate-200 bg-slate-50/40'
                    }`}
                  >
                    <div
                      className={`p-2 rounded-lg shrink-0 ${
                        badge.unlocked
                          ? 'bg-[#006B3F]/10 text-[#006B3F]'
                          : 'bg-slate-200/70 text-slate-400'
                      }`}
                    >
                      {badge.unlocked ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : (
                        <Award className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-sm font-semibold truncate ${
                            badge.unlocked ? 'text-slate-900' : 'text-slate-600'
                          }`}
                        >
                          {badge.title}
                        </span>
                        <span
                          className={`text-[11px] font-medium tabular-nums shrink-0 ${
                            badge.unlocked ? 'text-[#006B3F]' : 'text-slate-400'
                          }`}
                        >
                          {badge.unlocked ? '달성' : badge.progressText}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                        {badge.description}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-slate-400">
                {isQuizStatsCloudSynced
                  ? '※ 누적 풀이·연속 정답·학습 배지는 Google 계정에 자동 동기화되어 PC·모바일 등 다른 기기에서도 이어서 이용할 수 있습니다.'
                  : '※ 누적 풀이·연속 정답·학습 배지는 현재 브라우저에 자동 저장되며, Google 로그인 시 다른 기기와도 자동 동기화됩니다.'}
              </p>
            </section>
          </motion.div>
        )}

        {/* PHASE 2: PLAYING */}
        {phase === 'playing' && currentItem && (
          <motion.div
            key="quiz-playing"
            initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
            className="space-y-5"
          >
            {/* Top Progress Strip */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setPhase('lobby')}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>퀴즈 로비로</span>
                </button>

                <div className="flex items-center gap-3 text-xs text-slate-600 tabular-nums">
                  {roundCurrentStreak >= 2 && (
                    <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                      <Flame className="w-3.5 h-3.5" />
                      <span>{roundCurrentStreak}연속 정답</span>
                    </span>
                  )}
                  <span className="font-semibold text-slate-900">
                    문제 {currentIndex + 1} / {roundTotalCount}
                  </span>
                </div>
              </div>

              <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                <motion.div
                  className="h-full w-full bg-blue-900 origin-left"
                  initial={false}
                  animate={{ scaleX: Math.max(0.03, progressRatio) }}
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : { duration: 0.35, ease: [0.22, 1, 0.36, 1] }
                  }
                />
              </div>
            </div>

            {/* Active Question Card */}
            <AnimatePresence mode="wait">
              <motion.article
                key={`${currentItem.id}-${currentIndex}`}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-6"
              >
                {/* Plain metadata kicker with middle-dot separators (no static pills) */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    {isDailySingleMode && (
                      <>
                        <span className="font-semibold text-[#006B3F]">오늘의 1문제</span>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    <span className="font-semibold text-blue-900">{currentItem.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>OX 진위 판별</span>
                    <span aria-hidden="true">·</span>
                    <span>{currentItem.sourceCase.auditYear}년 감사사례 기반</span>
                  </div>
                  <span className="text-[11px] text-slate-400 hidden sm:inline">
                    단축키: O / X 선택 · Enter 다음
                  </span>
                </div>

                {/* Question Prompt */}
                <h2 className="text-lg sm:text-[21px] font-semibold text-slate-900 leading-relaxed break-keep">
                  <span className="text-blue-900 font-bold mr-2 tabular-nums">
                    Q{currentIndex + 1}.
                  </span>
                  {currentItem.question}
                </h2>

                {/* OX Answer Options */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                  {[
                    {
                      idx: 0,
                      symbol: 'O',
                      title: '맞다',
                      subtitle: '제시된 내용이 법령·기준에 맞음',
                    },
                    {
                      idx: 1,
                      symbol: 'X',
                      title: '틀리다',
                      subtitle: '제시된 내용이 법령·기준과 다름',
                    },
                  ].map((choice) => {
                    const isPicked = selectedIndex === choice.idx;
                    const isCorrectChoice = currentItem.answerIndex === choice.idx;

                    let cardStyle =
                      'border-slate-200 bg-white hover:border-blue-900 hover:bg-blue-50/40 text-slate-900';
                    let iconColor =
                      choice.idx === 0 ? 'text-[#006B3F]' : 'text-rose-700';

                    if (isAnswered) {
                      if (isCorrectChoice) {
                        cardStyle =
                          'border-[#006B3F] bg-emerald-50/70 text-slate-900 ring-1 ring-[#006B3F]/20';
                        iconColor = 'text-[#006B3F]';
                      } else if (isPicked) {
                        cardStyle =
                          'border-rose-500 bg-rose-50/70 text-slate-900 ring-1 ring-rose-500/20';
                        iconColor = 'text-rose-700';
                      } else {
                        cardStyle = 'border-slate-200 bg-slate-50/60 text-slate-400 opacity-65';
                        iconColor = 'text-slate-300';
                      }
                    }

                    return (
                      <button
                        key={choice.idx}
                        type="button"
                        disabled={isAnswered}
                        onClick={() => handleSelectOption(choice.idx)}
                        className={`group rounded-xl border-2 p-5 sm:p-6 text-left transition-all flex items-center gap-4 cursor-pointer disabled:cursor-default ${cardStyle}`}
                      >
                        <div
                          className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 border ${
                            isAnswered && isCorrectChoice
                              ? 'bg-white border-emerald-200'
                              : isAnswered && isPicked
                              ? 'bg-white border-rose-200'
                              : 'bg-slate-50 border-slate-200 group-hover:bg-white'
                          }`}
                        >
                          {choice.idx === 0 ? (
                            <Circle className={`w-7 h-7 stroke-[2.5] ${iconColor}`} />
                          ) : (
                            <X className={`w-7 h-7 stroke-[2.7] ${iconColor}`} />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-base font-bold">
                              {choice.symbol} · {choice.title}
                            </span>
                            {isAnswered && isCorrectChoice && (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#006B3F] shrink-0">
                                <CheckCircle2 className="w-4 h-4" />
                                <span>정답</span>
                              </span>
                            )}
                            {isAnswered && isPicked && !isCorrectChoice && (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 shrink-0">
                                <XCircle className="w-4 h-4" />
                                <span>오답</span>
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">{choice.subtitle}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Instant Explanation Panel */}
                {isAnswered && (
                  <motion.div
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.22 }}
                    className={`rounded-xl border p-5 space-y-3.5 ${
                      selectedIndex === currentItem.answerIndex
                        ? 'border-emerald-200 bg-emerald-50/50'
                        : 'border-rose-200 bg-rose-50/40'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      {selectedIndex === currentItem.answerIndex ? (
                        <>
                          <CheckCircle2 className="w-5 h-5 text-[#006B3F] shrink-0" />
                          <span className="text-sm font-bold text-[#006B3F]">
                            정답입니다!
                          </span>
                        </>
                      ) : (
                        <>
                          <XCircle className="w-5 h-5 text-rose-700 shrink-0" />
                          <span className="text-sm font-bold text-rose-800">
                            오답입니다 · 정답은 {currentItem.options[currentItem.answerIndex]}
                            입니다.
                          </span>
                        </>
                      )}
                    </div>

                    <p className="text-sm text-slate-800 leading-relaxed break-keep">
                      {currentItem.explanation}
                    </p>

                    {/* Source Reference + Direct Action */}
                    <div className="pt-3 border-t border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="text-xs text-slate-600 min-w-0">
                        <span className="truncate block">
                          출처: {currentItem.sourceCase.auditYear}년{' '}
                          {currentItem.sourceCase.caseNumber
                            ? `${currentItem.sourceCase.caseNumber} · `
                            : ''}
                          {currentItem.sourceCase.title}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const cid = currentItem.sourceCase.id;
                            setExpandedCaseIds((prev) => ({ ...prev, [cid]: !prev[cid] }));
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-900 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>
                            {expandedCaseIds[currentItem.sourceCase.id]
                              ? '사례 원문 접기'
                              : '해당 감사사례 원문 보기'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={handleNextQuestion}
                          className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <span>
                            {currentIndex + 1 < roundTotalCount
                              ? '다음 문제'
                              : '결과 확인'}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {expandedCaseIds[currentItem.sourceCase.id] &&
                      renderInlineCaseCard(currentItem.sourceCase)}
                  </motion.div>
                )}
              </motion.article>
            </AnimatePresence>
          </motion.div>
        )}

        {/* PHASE 3: RESULT */}
        {phase === 'result' && (
          <motion.div
            key="quiz-result"
            initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-6"
          >
            {/* Score Summary Card */}
            <section className="rounded-2xl bg-white border border-slate-200 p-7 sm:p-9 shadow-sm text-center space-y-5">
              <p className="text-xs font-semibold text-blue-900 tracking-wide">
                {isDailySingleMode ? '오늘의 1문제 완료' : '퀴즈 라운드 완료'}
              </p>

              <div className="space-y-2">
                <div className="text-4xl sm:text-5xl font-bold text-slate-900 tabular-nums">
                  {roundCorrectCount}
                  <span className="text-2xl sm:text-3xl font-medium text-slate-400 mx-1">
                    /
                  </span>
                  {roundTotalCount}
                  <span className="text-lg sm:text-xl font-semibold text-[#006B3F] ml-2.5">
                    {roundAccuracyPct}%
                  </span>
                </div>
                <h2 className="text-lg sm:text-xl font-semibold text-slate-900">
                  {resultHeadline}
                </h2>
              </div>

              <div className="inline-flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-slate-600 tabular-nums">
                <span>이번 라운드 최고 연속 {roundBestStreak}문항</span>
                <span aria-hidden="true">·</span>
                <span>누적 정답률 {accuracyPct}%</span>
                <span aria-hidden="true">·</span>
                <span>오늘 풀이 {stats.todayAnswered}문항</span>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleReplayRound}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-900 hover:bg-blue-800 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>
                    {isDailySingleMode ? '3문제 이어서 풀기' : '새 문제로 다시 풀기'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setPhase('lobby')}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Settings2 className="w-4 h-4" />
                  <span>설정 변경</span>
                </button>
                <button
                  type="button"
                  onClick={onNavigateSearch}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Search className="w-4 h-4" />
                  <span>사례 검색으로</span>
                </button>
              </div>
            </section>

            {/* Question-by-Question Review */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  문항별 해설 및 원문 복습 ({roundAnswers.length}건)
                </h3>
                <span className="text-xs text-slate-500 tabular-nums">
                  정답 {roundCorrectCount} · 오답 {roundAnswers.length - roundCorrectCount}
                </span>
              </div>

              <div className="space-y-3">
                {roundAnswers.map((ans, idx) => {
                  const reviewKey = `${ans.item.id}-${idx}`;
                  const isOpen = Boolean(expandedReviewIds[reviewKey]);
                  const sourceCase = ans.item.sourceCase;
                  const isCaseOpen = Boolean(sourceCase && expandedCaseIds[sourceCase.id]);

                  return (
                    <div
                      key={reviewKey}
                      className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                            {ans.isCorrect ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-[#006B3F]">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>정답</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 font-semibold text-rose-700">
                                <XCircle className="w-3.5 h-3.5" />
                                <span>오답</span>
                              </span>
                            )}
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-medium text-slate-700">
                              {ans.item.category}
                            </span>
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-slate-500">OX 판별</span>
                          </div>
                          <p className="text-sm font-semibold text-slate-900 leading-relaxed break-keep">
                            Q{idx + 1}. {ans.item.question}
                          </p>
                          <p className="text-xs text-slate-600">
                            내 선택:{' '}
                            <span
                              className={
                                ans.isCorrect
                                  ? 'font-semibold text-[#006B3F]'
                                  : 'font-semibold text-rose-700'
                              }
                            >
                              {ans.item.options[ans.selectedIndex]}
                            </span>
                            {!ans.isCorrect && (
                              <>
                                <span className="mx-1.5 text-slate-300" aria-hidden="true">
                                  ·
                                </span>
                                정답:{' '}
                                <span className="font-semibold text-[#006B3F]">
                                  {ans.item.options[ans.item.answerIndex]}
                                </span>
                              </>
                            )}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedReviewIds((prev) => ({
                              ...prev,
                              [reviewKey]: !prev[reviewKey],
                            }))
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors shrink-0 cursor-pointer"
                        >
                          <span>{isOpen ? '해설 접기' : '해설 보기'}</span>
                          {isOpen ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      {isOpen && (
                        <div className="pt-3 border-t border-slate-100 space-y-3">
                          <p className="text-sm text-slate-700 leading-relaxed break-keep">
                            {ans.item.explanation}
                          </p>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                            <span>
                              출처: {sourceCase.auditYear}년{' '}
                              {sourceCase.caseNumber ? `${sourceCase.caseNumber} · ` : ''}
                              {sourceCase.title}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedCaseIds((prev) => ({
                                  ...prev,
                                  [sourceCase.id]: !prev[sourceCase.id],
                                }))
                              }
                              className="inline-flex items-center gap-1 font-semibold text-blue-900 hover:text-blue-700 cursor-pointer"
                            >
                              <BookOpen className="w-3.5 h-3.5" />
                              <span>
                                {isCaseOpen ? '원문 접기' : '감사사례 원문 보기'}
                              </span>
                            </button>
                          </div>

                          {isCaseOpen && renderInlineCaseCard(sourceCase)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </motion.div>
        )}
      </AnimatePresence>

      <ConfirmModal
        isOpen={resetConfirmOpen}
        title="퀴즈 풀이 기록을 초기화할까요?"
        description={
          isQuizStatsCloudSynced
            ? 'Google 계정에 동기화된 연속 정답, 누적 정답률, 달성 배지 및 풀이 완료 목록이 모두 초기화됩니다.'
            : '현재 브라우저에 저장된 연속 정답, 누적 정답률, 달성 배지 및 풀이 완료 목록이 모두 초기화됩니다.'
        }
        confirmLabel="초기화"
        isDanger
        onCancel={() => setResetConfirmOpen(false)}
        onConfirm={() => {
          onResetQuizStats();
          setResetConfirmOpen(false);
        }}
      />
    </div>
  );
};

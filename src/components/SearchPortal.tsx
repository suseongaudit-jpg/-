import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutGroup, animate, motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Dices,
  FileText,
  LogIn,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { AUDIT_CATEGORIES, type AuditCaseRecord } from '../types/audit';
import { buildSearchText } from '../lib/hwpxParser';
import { fetchAiSummaryForCase, getCachedAiSummary } from '../lib/aiSummaryClient';
import { AuditCaseCard } from './AuditCaseCard';
import { ConfirmModal } from './ConfirmModal';
import { DiscoveryBoard, pickNextRandomCase } from './DiscoveryBoard';

const ITEMS_PER_PAGE = 10;
const HERO_TITLE_WORDS = ['수성구', '감사', '사례', '검색', '웹앱'] as const;
const HERO_SUBTITLE_WORDS = ['AI', '활용', '수성구', '자체감사', '통합검색', 'Tool'] as const;

function getTodayViewedStorageKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `suseong_audit_viewed_${y}-${m}-${d}`;
}

function readTodayViewedIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getTodayViewedStorageKey());
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : [];
  } catch {
    return [];
  }
}

function getReportDisplayName(fileName: string): string {
  return (fileName || '').replace(/\.hwpx$/i, '').trim() || '미분류 감사자료';
}

interface IndexedAuditCase {
  item: AuditCaseRecord;
  reportName: string;
  haystackLower: string;
  haystackCompact: string;
  titleLower: string;
  titleCompact: string;
  kwLower: string;
  kwCompact: string;
  legalLower: string;
  legalCompact: string;
  findingLower: string;
  findingCompact: string;
  serialNumber: number;
  createdAtMs: number;
}

const AnimatedCount: React.FC<{ value: number; reducedMotion?: boolean }> = ({
  value,
  reducedMotion = false,
}) => {
  const [displayValue, setDisplayValue] = useState(reducedMotion ? value : 0);
  const prevValueRef = useRef(reducedMotion ? value : 0);

  useEffect(() => {
    if (reducedMotion) {
      prevValueRef.current = value;
      setDisplayValue(value);
      return;
    }

    const from = prevValueRef.current;
    if (from === value) {
      setDisplayValue(value);
      return;
    }

    const controls = animate(from, value, {
      duration: from === 0 ? 1.15 : 0.9,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => {
        const rounded = Math.round(latest);
        prevValueRef.current = rounded;
        setDisplayValue(rounded);
      },
      onComplete: () => {
        prevValueRef.current = value;
        setDisplayValue(value);
      },
    });

    return () => controls.stop();
  }, [value, reducedMotion]);

  return <>{displayValue}</>;
};

interface SearchPortalProps {
  cases: AuditCaseRecord[];
  isLoading: boolean;
  isAdmin: boolean;
  userEmail?: string | null;
  isFavoritesCloudSynced?: boolean;
  isFavoritesSyncing?: boolean;
  authBusy?: boolean;
  onSignInForFavorites?: () => void;
  viewMode?: 'search' | 'favorites';
  favoriteIds: string[];
  onToggleFavorite: (id: string) => void;
  onClearFavorites: () => void;
  onNavigateAdmin: () => void;
  onNavigateSearch?: () => void;
  externalKeywordRequest?: { keyword: string; seq: number } | null;
  onConsumeExternalKeyword?: () => void;
}

export const SearchPortal: React.FC<SearchPortalProps> = ({
  cases,
  isLoading,
  isAdmin,
  userEmail = null,
  isFavoritesCloudSynced = false,
  isFavoritesSyncing = false,
  authBusy = false,
  onSignInForFavorites,
  viewMode = 'search',
  favoriteIds,
  onToggleFavorite,
  onClearFavorites,
  onNavigateAdmin,
  onNavigateSearch,
  externalKeywordRequest = null,
  onConsumeExternalKeyword,
}) => {
  const isFavoritesView = viewMode === 'favorites';
  const prefersReducedMotion = useReducedMotion();

  const [inputText, setInputText] = useState('');
  const [queryText, setQueryText] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('전체');
  const [selectedYear, setSelectedYear] = useState<string>('전체');
  const [selectedReport, setSelectedReport] = useState<string>('전체');
  const [sortBy, setSortBy] = useState<'saved' | 'relevance' | 'year' | 'title'>(
    isFavoritesView ? 'saved' : 'title'
  );
  const [summaryById, setSummaryById] = useState<Record<string, string>>({});
  const [summaryLoadingIds, setSummaryLoadingIds] = useState<Record<string, boolean>>({});
  const [summaryErrorById, setSummaryErrorById] = useState<Record<string, string>>({});
  const [summaryVisibleIds, setSummaryVisibleIds] = useState<Record<string, boolean>>({});
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [discoveryCaseId, setDiscoveryCaseId] = useState<string | null>(null);
  const [discoveryDrawCount, setDiscoveryDrawCount] = useState(0);
  const [focusedCaseId, setFocusedCaseId] = useState<string | null>(null);
  const [viewedTodayIds, setViewedTodayIds] = useState<string[]>(() => readTodayViewedIds());
  const focusedSeenRef = useRef<Set<string>>(new Set());

  const recordCaseViewedToday = useCallback((caseId: string) => {
    if (!caseId) return;
    setViewedTodayIds((prev) => {
      if (prev.includes(caseId)) return prev;
      const next = [...prev, caseId];
      try {
        window.localStorage.setItem(getTodayViewedStorageKey(), JSON.stringify(next));
      } catch {
        // Ignore storage quota or private mode restrictions
      }
      return next;
    });
  }, []);

  const lastAppliedKeywordSeqRef = useRef<number>(0);

  useEffect(() => {
    setInputText('');
    setQueryText('');
    setSelectedCategory('전체');
    setSelectedYear('전체');
    setSelectedReport('전체');
    setSortBy(viewMode === 'favorites' ? 'saved' : 'title');
    setCurrentPage(1);
    setFocusedCaseId(null);
  }, [viewMode]);

  useEffect(() => {
    if (
      viewMode !== 'search' ||
      !externalKeywordRequest ||
      !externalKeywordRequest.keyword.trim() ||
      externalKeywordRequest.seq === lastAppliedKeywordSeqRef.current
    ) {
      return;
    }
    lastAppliedKeywordSeqRef.current = externalKeywordRequest.seq;
    const kw = externalKeywordRequest.keyword.trim();
    setInputText(kw);
    setQueryText(kw);
    setSelectedCategory('전체');
    setSelectedYear('전체');
    setSelectedReport('전체');
    setSortBy('relevance');
    setCurrentPage(1);
    setFocusedCaseId(null);
    onConsumeExternalKeyword?.();
  }, [viewMode, externalKeywordRequest, onConsumeExternalKeyword]);

  const favoriteIdSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const favoriteOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    favoriteIds.forEach((id, idx) => map.set(id, idx));
    return map;
  }, [favoriteIds]);

  const indexedAllCases = useMemo<IndexedAuditCase[]>(() => {
    return cases.map((item) => {
      let haystackLower = (item.searchText || '').toLowerCase();
      if (!haystackLower) {
        haystackLower = buildSearchText({
          caseNumber: item.caseNumber,
          title: item.title,
          auditYear: item.auditYear,
          category: item.category,
          legalBasis: item.legalBasis,
          findingDetails: item.findingDetails,
          subItems: item.subItems || [],
          footnotes: item.footnotes || [],
          keywords: item.keywords || [],
          fileName: item.fileName,
        });
      }
      const titleLower = item.title.toLowerCase();
      const kwLower = (item.keywords || []).join(' ').toLowerCase();
      const legalLower = item.legalBasis.toLowerCase();
      const findingLower = item.findingDetails.toLowerCase();

      return {
        item,
        reportName: getReportDisplayName(item.fileName),
        haystackLower,
        haystackCompact: haystackLower.replace(/\s+/g, ''),
        titleLower,
        titleCompact: titleLower.replace(/\s+/g, ''),
        kwLower,
        kwCompact: kwLower.replace(/\s+/g, ''),
        legalLower,
        legalCompact: legalLower.replace(/\s+/g, ''),
        findingLower,
        findingCompact: findingLower.replace(/\s+/g, ''),
        serialNumber: Number(item.caseNumber.match(/\d+/)?.[0] || 0),
        createdAtMs: item.createdAt?.toMillis?.() || 0,
      };
    });
  }, [cases]);

  const indexedBaseCases = useMemo(() => {
    if (!isFavoritesView) return indexedAllCases;
    return indexedAllCases.filter((entry) => favoriteIdSet.has(entry.item.id));
  }, [favoriteIdSet, indexedAllCases, isFavoritesView]);

  const baseCases = useMemo(
    () => indexedBaseCases.map((entry) => entry.item),
    [indexedBaseCases]
  );

  const searchTerms = useMemo(
    () =>
      queryText
        .trim()
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length > 0),
    [queryText]
  );

  const normalizedSearchTerms = useMemo(
    () =>
      searchTerms.map((t) => {
        const lower = t.toLowerCase();
        return { lower, compact: lower.replace(/\s+/g, '') };
      }),
    [searchTerms]
  );

  const availableYears = useMemo(() => {
    return Array.from(new Set(indexedBaseCases.map((e) => e.item.auditYear))).sort(
      (a, b) => b - a
    );
  }, [indexedBaseCases]);

  const availableReports = useMemo(() => {
    const yearFiltered =
      selectedYear === '전체'
        ? indexedBaseCases
        : indexedBaseCases.filter((e) => String(e.item.auditYear) === selectedYear);

    const reportYearMap = new Map<string, number>();
    for (const entry of yearFiltered) {
      const label = entry.reportName;
      const prevYear = reportYearMap.get(label) ?? 0;
      if (entry.item.auditYear > prevYear) {
        reportYearMap.set(label, entry.item.auditYear);
      }
    }

    return Array.from(reportYearMap.entries())
      .sort((a, b) => {
        if (b[1] !== a[1]) return b[1] - a[1];
        return a[0].localeCompare(b[0], 'ko');
      })
      .map(([name]) => name);
  }, [indexedBaseCases, selectedYear]);

  useEffect(() => {
    if (selectedReport !== '전체' && !availableReports.includes(selectedReport)) {
      setSelectedReport('전체');
    }
  }, [availableReports, selectedReport]);

  const nonCategoryFilteredCases = useMemo(() => {
    return indexedBaseCases.filter((entry) => {
      if (selectedYear !== '전체' && String(entry.item.auditYear) !== selectedYear) {
        return false;
      }
      if (selectedReport !== '전체' && entry.reportName !== selectedReport) {
        return false;
      }
      if (normalizedSearchTerms.length === 0) return true;

      return normalizedSearchTerms.every(
        ({ lower, compact }) =>
          entry.haystackLower.includes(lower) ||
          (compact.length > 0 && entry.haystackCompact.includes(compact))
      );
    });
  }, [indexedBaseCases, normalizedSearchTerms, selectedReport, selectedYear]);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    map.set('전체', nonCategoryFilteredCases.length);
    for (const cat of AUDIT_CATEGORIES) {
      map.set(cat, 0);
    }
    for (const entry of nonCategoryFilteredCases) {
      map.set(entry.item.category, (map.get(entry.item.category) || 0) + 1);
    }
    return map;
  }, [nonCategoryFilteredCases]);

  const hasActiveFilters =
    queryText.trim() !== '' ||
    selectedCategory !== '전체' ||
    selectedYear !== '전체' ||
    selectedReport !== '전체';

  const filteredCases = useMemo(() => {
    if (!isFavoritesView && !hasActiveFilters) return [];

    const scored = nonCategoryFilteredCases
      .filter(
        (entry) => selectedCategory === '전체' || entry.item.category === selectedCategory
      )
      .map((entry) => {
        let score = 0;
        let titleMatchCount = 0;
        if (normalizedSearchTerms.length > 0) {
          for (const { lower, compact } of normalizedSearchTerms) {
            const hasCompact = compact.length > 0;
            if (
              entry.titleLower.includes(lower) ||
              (hasCompact && entry.titleCompact.includes(compact))
            ) {
              score += 10;
              titleMatchCount += 1;
            }
            if (
              entry.kwLower.includes(lower) ||
              (hasCompact && entry.kwCompact.includes(compact))
            ) {
              score += 6;
            }
            if (
              entry.legalLower.includes(lower) ||
              (hasCompact && entry.legalCompact.includes(compact))
            ) {
              score += 3;
            }
            if (
              entry.findingLower.includes(lower) ||
              (hasCompact && entry.findingCompact.includes(compact))
            ) {
              score += 3;
            }
            score += 1;
          }
        }
        return { entry, score, titleMatchCount };
      });

    scored.sort((a, b) => {
      if (sortBy === 'saved' && isFavoritesView) {
        const orderA = favoriteOrderMap.get(a.entry.item.id) ?? Number.MAX_SAFE_INTEGER;
        const orderB = favoriteOrderMap.get(b.entry.item.id) ?? Number.MAX_SAFE_INTEGER;
        if (orderA !== orderB) return orderB - orderA; // Most recently favorited first
      }
      if (
        sortBy === 'relevance' &&
        normalizedSearchTerms.length > 0 &&
        b.score !== a.score
      ) {
        return b.score - a.score;
      }
      if (sortBy === 'title') {
        if (normalizedSearchTerms.length > 0 && b.titleMatchCount !== a.titleMatchCount) {
          return b.titleMatchCount - a.titleMatchCount;
        }
        if (b.entry.item.auditYear !== a.entry.item.auditYear) {
          return b.entry.item.auditYear - a.entry.item.auditYear;
        }
        const titleCompare = a.entry.item.title.localeCompare(b.entry.item.title, 'ko');
        if (titleCompare !== 0) return titleCompare;
      }
      if (b.entry.item.auditYear !== a.entry.item.auditYear) {
        return b.entry.item.auditYear - a.entry.item.auditYear;
      }
      if (
        a.entry.serialNumber &&
        b.entry.serialNumber &&
        a.entry.serialNumber !== b.entry.serialNumber
      ) {
        return a.entry.serialNumber - b.entry.serialNumber;
      }
      return b.entry.createdAtMs - a.entry.createdAtMs;
    });

    return scored.map((s) => s.entry.item);
  }, [
    favoriteOrderMap,
    hasActiveFilters,
    isFavoritesView,
    nonCategoryFilteredCases,
    normalizedSearchTerms,
    selectedCategory,
    sortBy,
  ]);

  useEffect(() => {
    setCurrentPage(1);
  }, [queryText, selectedCategory, selectedYear, selectedReport, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredCases.length / ITEMS_PER_PAGE));

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginatedCases = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredCases.slice(start, start + ITEMS_PER_PAGE);
  }, [currentPage, filteredCases]);

  const pageNumbers = useMemo(() => {
    const pages: (number | 'ellipsis')[] = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i += 1) pages.push(i);
      return pages;
    }
    pages.push(1);
    const start = Math.max(2, currentPage - 1);
    const end = Math.min(totalPages - 1, currentPage + 1);
    if (start > 2) pages.push('ellipsis');
    for (let i = start; i <= end; i += 1) pages.push(i);
    if (end < totalPages - 1) pages.push('ellipsis');
    pages.push(totalPages);
    return pages;
  }, [currentPage, totalPages]);

  const handlePageChange = (page: number) => {
    const next = Math.min(totalPages, Math.max(1, page));
    setCurrentPage(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setQueryText(inputText.trim());
    setCurrentPage(1);
  };

  useEffect(() => {
    if (hasActiveFilters) {
      setFocusedCaseId(null);
    }
  }, [hasActiveFilters]);

  const focusedCase = useMemo(() => {
    if (!focusedCaseId || isFavoritesView || hasActiveFilters) return null;
    return cases.find((c) => c.id === focusedCaseId) || null;
  }, [cases, focusedCaseId, hasActiveFilters, isFavoritesView]);

  const handleOpenDiscoveryCase = useCallback(
    (record: AuditCaseRecord) => {
      focusedSeenRef.current.add(record.id);
      setDiscoveryCaseId(record.id);
      setFocusedCaseId(record.id);
      setCollapsedIds((prev) => ({ ...prev, [record.id]: false }));
      recordCaseViewedToday(record.id);
    },
    [recordCaseViewedToday]
  );

  const handleShuffleFocusedCase = useCallback(() => {
    if (cases.length <= 1) return;
    const next = pickNextRandomCase(cases, focusedCaseId, focusedSeenRef.current);
    if (!next) return;
    setDiscoveryCaseId(next.id);
    setFocusedCaseId(next.id);
    setDiscoveryDrawCount((prev) => prev + 1);
    setCollapsedIds((prev) => ({ ...prev, [next.id]: false }));
    recordCaseViewedToday(next.id);
  }, [cases, focusedCaseId, recordCaseViewedToday]);

  const canResetFilters =
    hasActiveFilters ||
    Boolean(focusedCaseId) ||
    inputText.trim() !== '' ||
    sortBy !== (isFavoritesView ? 'saved' : 'title');

  const handleResetFilters = () => {
    setInputText('');
    setQueryText('');
    setSelectedCategory('전체');
    setSelectedYear('전체');
    setSelectedReport('전체');
    setSortBy(isFavoritesView ? 'saved' : 'title');
    setCurrentPage(1);
    setFocusedCaseId(null);
  };

  const onToggleFavoriteRef = useRef(onToggleFavorite);
  onToggleFavoriteRef.current = onToggleFavorite;
  const handleToggleFavoriteStable = useCallback((id: string) => {
    onToggleFavoriteRef.current(id);
  }, []);

  const summaryLoadingRef = useRef(summaryLoadingIds);
  summaryLoadingRef.current = summaryLoadingIds;
  const summaryByIdRef = useRef(summaryById);
  summaryByIdRef.current = summaryById;

  const toggleCardCollapse = useCallback((id: string) => {
    setCollapsedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const handleToggleAllCollapse = (collapse: boolean) => {
    const next: Record<string, boolean> = {};
    for (const c of filteredCases) {
      next[c.id] = collapse;
    }
    setCollapsedIds(next);
  };

  const requestAiSummary = useCallback(async (record: AuditCaseRecord) => {
    setSummaryVisibleIds((prev) => ({ ...prev, [record.id]: true }));
    setSummaryLoadingIds((prev) => ({ ...prev, [record.id]: true }));
    setSummaryErrorById((prev) => {
      const next = { ...prev };
      delete next[record.id];
      return next;
    });

    try {
      const summary = await fetchAiSummaryForCase({
        caseId: record.id,
        title: record.title,
        legalBasis: record.legalBasis,
        findingDetails: record.findingDetails,
        subItems: record.subItems,
      });
      if (!summary) {
        throw new Error('요약할 관계법령 및 판단기준 또는 문제점 내용이 없습니다.');
      }
      setSummaryById((prev) => ({ ...prev, [record.id]: summary }));
    } catch (err) {
      setSummaryErrorById((prev) => ({
        ...prev,
        [record.id]:
          err instanceof Error
            ? err.message
            : 'AI 핵심요약 요청 중 오류가 발생했습니다.',
      }));
    } finally {
      setSummaryLoadingIds((prev) => ({ ...prev, [record.id]: false }));
    }
  }, []);

  const handleToggleAiSummary = useCallback(
    (record: AuditCaseRecord) => {
      if (summaryLoadingRef.current[record.id]) return;

      const existingSummary =
        (record.aiSummary || '').trim() || summaryByIdRef.current[record.id];
      if (existingSummary) {
        setSummaryVisibleIds((prev) => ({ ...prev, [record.id]: !prev[record.id] }));
        return;
      }

      const cachedSummary = getCachedAiSummary(record.id);
      if (cachedSummary) {
        setSummaryById((prev) => ({ ...prev, [record.id]: cachedSummary }));
        setSummaryVisibleIds((prev) => ({ ...prev, [record.id]: true }));
        return;
      }

      void requestAiSummary(record);
    },
    [requestAiSummary]
  );

  const handleRetryAiSummary = useCallback(
    (record: AuditCaseRecord) => {
      void requestAiSummary(record);
    },
    [requestAiSummary]
  );

  const handleCloseAiSummary = useCallback((id: string) => {
    setSummaryVisibleIds((prev) => ({ ...prev, [id]: false }));
  }, []);

  const handleKeywordClick = useCallback((kw: string) => {
    setFocusedCaseId(null);
    setInputText(kw);
    setQueryText(kw);
    setCurrentPage(1);
  }, []);

  const showResultsHeaderBar = isFavoritesView
    ? baseCases.length > 0
    : hasActiveFilters && filteredCases.length > 0;

  return (
    <div className="max-w-[1180px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Hero / Header Block */}
      <section className="bg-white border border-slate-200 rounded-xl px-6 py-4 lg:px-8 lg:py-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1.5">
            {isFavoritesView ? (
              <>
                <div className="inline-flex items-center gap-2 text-amber-600">
                  <Star className="w-5 h-5 fill-amber-400 text-amber-500" aria-hidden="true" />
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                    즐겨찾기 감사사례
                  </h1>
                </div>
                <p className="text-sm text-slate-600">
                  자주 확인하는 감사 사례를 별도로 모아보고 키워드·분류·연도별로 바로 찾아볼 수 있습니다.
                </p>
                <div className="flex flex-wrap items-center gap-2.5 pt-1 text-xs">
                  {isFavoritesCloudSynced ? (
                    <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                      <Cloud className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {isFavoritesSyncing
                          ? 'Google 계정에 즐겨찾기를 동기화하는 중...'
                          : `${userEmail || 'Google 계정'}에 자동 동기화됨`}
                      </span>
                    </span>
                  ) : (
                    <>
                      <span className="text-slate-500">
                        현재 브라우저에 임시 저장 중 · Google 로그인 시 계정에 자동 동기화됩니다.
                      </span>
                      {onSignInForFavorites && (
                        <button
                          type="button"
                          disabled={authBusy}
                          onClick={onSignInForFavorites}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-900 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                        >
                          <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Google 로그인하여 동기화</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              </>
            ) : (
              <>
                <h1
                  aria-label="수성구 감사 사례 검색 웹앱"
                  className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900"
                >
                  {HERO_TITLE_WORDS.map((word, idx) => (
                    <React.Fragment key={word}>
                      <motion.span
                        initial={
                          prefersReducedMotion
                            ? false
                            : { opacity: 0, y: 12, filter: 'blur(8px)' }
                        }
                        animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                        transition={{
                          duration: 0.78,
                          delay: 0.12 + idx * 0.21,
                          ease: [0.22, 1, 0.36, 1],
                        }}
                        className="inline-block will-change-[transform,opacity,filter]"
                      >
                        {word}
                      </motion.span>
                      {idx < HERO_TITLE_WORDS.length - 1 ? ' ' : ''}
                    </React.Fragment>
                  ))}
                </h1>
                <p
                  aria-label="AI 활용 수성구 자체감사 통합검색 Tool"
                  className="text-sm text-slate-600"
                >
                  {HERO_SUBTITLE_WORDS.map((word, idx) => (
                    <React.Fragment key={word}>
                      <motion.span
                        initial={
                          prefersReducedMotion
                            ? false
                            : { opacity: 0, y: 10, filter: 'blur(7px)' }
                        }
                        animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                        transition={{
                          duration: 0.7,
                          delay: 1.15 + idx * 0.15,
                          ease: [0.22, 1, 0.36, 1],
                        }}
                        className="inline-block will-change-[transform,opacity,filter]"
                      >
                        {word}
                      </motion.span>
                      {idx < HERO_SUBTITLE_WORDS.length - 1 ? ' ' : ''}
                    </React.Fragment>
                  ))}
                </p>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 tabular-nums shrink-0">
            {isFavoritesView ? (
              <>
                <span>
                  저장된 즐겨찾기{' '}
                  <strong className="text-slate-900 font-semibold">{baseCases.length}건</strong>
                </span>
                {hasActiveFilters && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      필터 결과{' '}
                      <strong className="text-blue-900 font-semibold">{filteredCases.length}건</strong>
                    </span>
                  </>
                )}
                {baseCases.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setClearConfirmOpen(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>전체 해제</span>
                  </button>
                )}
              </>
            ) : (
              <>
                <span>
                  전체 공개 사례{' '}
                  <strong className="text-slate-900 font-semibold">{cases.length}건</strong>
                </span>
                {hasActiveFilters && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      검색 결과{' '}
                      <strong className="text-blue-900 font-semibold tabular-nums">
                        <AnimatedCount
                          value={filteredCases.length}
                          reducedMotion={Boolean(prefersReducedMotion)}
                        />
                        건
                      </strong>
                    </span>
                  </>
                )}
                <button
                  type="button"
                  disabled={!canResetFilters}
                  onClick={handleResetFilters}
                  title="검색어와 분류·연도·사례별 필터를 모두 초기화"
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 bg-slate-50 hover:bg-slate-100 hover:text-slate-900 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:pointer-events-none"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>초기화</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Dominant Search Input */}
        {(!isFavoritesView || baseCases.length > 0) && (
          <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row items-stretch gap-2.5">
            <div className="ai-studio-search-shell flex-1">
              <div className="relative z-10 flex items-center w-full bg-white rounded-[23px]">
                <Search
                  className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder={
                    isFavoritesView
                      ? '즐겨찾기 사례 내 키워드 검색 (예: 수의계약, 기간제근로자)'
                      : '검색할 키워드를 입력하세요 (예: 수의계약, 기간제근로자, 면접, 출장여비 등)'
                  }
                  aria-label={isFavoritesView ? '즐겨찾기 감사사례 검색' : '감사사례 키워드 검색'}
                  className="w-full pl-12 pr-11 py-3.5 text-base bg-transparent rounded-[23px] text-slate-900 placeholder:text-slate-400 focus:outline-none"
                />
                {inputText && (
                  <button
                    type="button"
                    onClick={() => {
                      setInputText('');
                      setQueryText('');
                    }}
                    aria-label="검색어 지우기"
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 rounded-full hover:bg-slate-100 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </form>
        )}
      </section>

      {/* Category & Toolbar Controls */}
      {(!isFavoritesView || baseCases.length > 0) && (
        <section className="space-y-3">
          <LayoutGroup id={`category-tabs-${viewMode}`}>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {(['전체', ...AUDIT_CATEGORIES] as const).map((cat) => {
                const count = categoryCounts.get(cat) || 0;
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`relative px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors duration-200 whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                      active
                        ? 'text-white border-slate-900 bg-white'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId={`category-active-bg-${viewMode}`}
                        transition={
                          prefersReducedMotion
                            ? { duration: 0 }
                            : { type: 'spring', stiffness: 420, damping: 34 }
                        }
                        className="absolute inset-0 bg-slate-900 rounded-[7px] z-0"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10">
                      {cat} ({count})
                    </span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>

          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-4 py-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>정렬 및 필터</span>
              </div>

              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                aria-label="감사연도 필터"
                className="px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-blue-900 tabular-nums"
              >
                <option value="전체">전체 연도</option>
                {availableYears.map((y) => (
                  <option key={y} value={String(y)}>
                    {y}년
                  </option>
                ))}
              </select>

              <select
                value={selectedReport}
                onChange={(e) => setSelectedReport(e.target.value)}
                aria-label="감사 사례별 필터"
                className="px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-blue-900 max-w-[260px] sm:max-w-[320px] truncate"
              >
                <option value="전체">감사 사례별 (전체)</option>
                {availableReports.map((reportName) => (
                  <option key={reportName} value={reportName}>
                    {reportName}
                  </option>
                ))}
              </select>

              <select
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as 'saved' | 'relevance' | 'year' | 'title')
                }
                aria-label="정렬 기준"
                className="px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-blue-900"
              >
                {isFavoritesView && <option value="saved">최근 저장순</option>}
                <option value="title">제목순</option>
                <option value="relevance">관련도·일련번호순</option>
                <option value="year">감사연도순</option>
              </select>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>초기화</span>
                </button>
              )}
            </div>

            {showResultsHeaderBar && filteredCases.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleToggleAllCollapse(false)}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap"
                >
                  모두 펼치기
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleAllCollapse(true)}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap"
                >
                  제목만 보기
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Card List Search Results / Favorites */}
      {isLoading ? (
        <div className="space-y-5">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 animate-pulse"
            >
              <div className="h-3 w-48 bg-slate-200 rounded" />
              <div className="h-6 w-2/3 bg-slate-200 rounded" />
              <div className="h-24 w-full bg-slate-100 rounded" />
            </div>
          ))}
        </div>
      ) : isFavoritesView && baseCases.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center max-w-2xl mx-auto">
          <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-500 flex items-center justify-center mx-auto mb-4">
            <Star className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-semibold text-slate-900">
            저장된 즐겨찾기 감사사례가 없습니다
          </h2>
          <p className="text-sm text-slate-600 mt-2 leading-relaxed">
            <strong>사례 검색</strong>에서 감사사례 카드 상단의 <strong>즐겨찾기</strong> 버튼을 누르면 이 탭에서 언제든 다시 모아볼 수 있습니다.
            {!isFavoritesCloudSynced && ' Google 계정으로 로그인하면 다른 기기에서도 즐겨찾기가 자동 동기화됩니다.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
            {onNavigateSearch && (
              <button
                type="button"
                onClick={onNavigateSearch}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg hover:bg-blue-800 transition-colors"
              >
                <Search className="w-4 h-4" />
                <span>사례 검색으로 이동</span>
              </button>
            )}
            {!isFavoritesCloudSynced && onSignInForFavorites && (
              <button
                type="button"
                disabled={authBusy}
                onClick={onSignInForFavorites}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-50"
              >
                <LogIn className="w-4 h-4" />
                <span>Google 로그인하여 동기화</span>
              </button>
            )}
          </div>
        </div>
      ) : !isFavoritesView && cases.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center max-w-2xl mx-auto">
          <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto mb-4">
            <FileText className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-semibold text-slate-900">
            등록된 공개 감사사례가 아직 없습니다
          </h2>
          <p className="text-sm text-slate-600 mt-2 leading-relaxed">
            관리자가 HWPX 형식의 감사 결과 파일을 업로드하고 게시하면 이 화면에서 카드형 리스트로 즉시 검색할 수 있습니다.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
            <button
              type="button"
              onClick={onNavigateAdmin}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap"
            >
              {isAdmin ? '자료 관리에서 HWPX 업로드' : '관리자 자료 관리로 이동'}
            </button>
          </div>
        </div>
      ) : !isFavoritesView && !hasActiveFilters ? (
        focusedCase ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-4 py-3">
              <button
                type="button"
                onClick={() => setFocusedCaseId(null)}
                className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-slate-700 hover:text-blue-900 transition-colors cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>오늘의 감사 1분 카드로 돌아가기</span>
              </button>

              <div className="flex items-center gap-3">
                <span className="text-xs text-slate-500 tabular-nums hidden sm:inline">
                  오늘 살펴본 사례{' '}
                  <strong className="font-semibold text-slate-900">
                    {viewedTodayIds.length}건
                  </strong>
                </span>
                <button
                  type="button"
                  disabled={cases.length <= 1}
                  onClick={handleShuffleFocusedCase}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 disabled:opacity-45 disabled:pointer-events-none transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Dices className="w-3.5 h-3.5 text-[#006b3f]" aria-hidden="true" />
                  <span>다른 사례 뽑기</span>
                </button>
              </div>
            </div>

            {(() => {
              const isSummaryLoading = Boolean(summaryLoadingIds[focusedCase.id]);
              const summaryText =
                summaryById[focusedCase.id] || (focusedCase.aiSummary || '').trim();
              const summaryError = summaryErrorById[focusedCase.id];
              const isSummaryVisible =
                Boolean(summaryVisibleIds[focusedCase.id]) &&
                (isSummaryLoading || Boolean(summaryText) || Boolean(summaryError));

              return (
                <AuditCaseCard
                  key={focusedCase.id}
                  record={focusedCase}
                  searchTerms={[]}
                  isFavorite={favoriteIdSet.has(focusedCase.id)}
                  isCollapsed={Boolean(collapsedIds[focusedCase.id])}
                  summaryText={summaryText}
                  isSummaryLoading={isSummaryLoading}
                  summaryError={summaryError}
                  isSummaryVisible={isSummaryVisible}
                  onToggleFavorite={handleToggleFavoriteStable}
                  onToggleCollapse={toggleCardCollapse}
                  onToggleAiSummary={handleToggleAiSummary}
                  onRetryAiSummary={handleRetryAiSummary}
                  onCloseAiSummary={handleCloseAiSummary}
                  onKeywordClick={handleKeywordClick}
                />
              );
            })()}
          </div>
        ) : (
          <DiscoveryBoard
            cases={cases}
            favoriteIdSet={favoriteIdSet}
            activeCaseId={discoveryCaseId}
            onActiveCaseIdChange={setDiscoveryCaseId}
            onOpenCase={handleOpenDiscoveryCase}
            onSelectKeyword={handleKeywordClick}
            onSelectCategory={(cat) => {
              setFocusedCaseId(null);
              setSelectedCategory(cat);
              setCurrentPage(1);
            }}
            onToggleFavorite={handleToggleFavoriteStable}
            drawCount={discoveryDrawCount}
            onRecordViewed={recordCaseViewedToday}
            viewedTodayCount={viewedTodayIds.length}
            onIncrementDraw={() => setDiscoveryDrawCount((prev) => prev + 1)}
            onResetDraw={() => setDiscoveryDrawCount(0)}
          />
        )
      ) : filteredCases.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <h2 className="text-base font-semibold text-slate-900">
            검색 조건과 일치하는 {isFavoritesView ? '즐겨찾기 ' : ''}감사사례가 없습니다
          </h2>
          <p className="text-sm text-slate-600 mt-1.5">
            검색어를 줄이거나 분류·연도·감사 사례별 필터를 초기화해 다시 조회해 보세요.
          </p>
          <button
            type="button"
            onClick={handleResetFilters}
            className="mt-5 inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg hover:bg-blue-800 transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            <span>검색 조건 초기화</span>
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {paginatedCases.map((record) => {
            const isSummaryLoading = Boolean(summaryLoadingIds[record.id]);
            const summaryText = summaryById[record.id] || (record.aiSummary || '').trim();
            const summaryError = summaryErrorById[record.id];
            const isSummaryVisible =
              Boolean(summaryVisibleIds[record.id]) &&
              (isSummaryLoading || Boolean(summaryText) || Boolean(summaryError));

            return (
              <AuditCaseCard
                key={record.id}
                record={record}
                searchTerms={searchTerms}
                isFavorite={favoriteIdSet.has(record.id)}
                isCollapsed={Boolean(collapsedIds[record.id])}
                summaryText={summaryText}
                isSummaryLoading={isSummaryLoading}
                summaryError={summaryError}
                isSummaryVisible={isSummaryVisible}
                onToggleFavorite={handleToggleFavoriteStable}
                onToggleCollapse={toggleCardCollapse}
                onToggleAiSummary={handleToggleAiSummary}
                onRetryAiSummary={handleRetryAiSummary}
                onCloseAiSummary={handleCloseAiSummary}
                onKeywordClick={handleKeywordClick}
              />
            );
          })}

          {totalPages > 1 && (
            <nav
              aria-label="검색 결과 페이지 이동"
              className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-4 py-3"
            >
              <span className="text-xs text-slate-600 tabular-nums">
                전체 <strong className="text-slate-900 font-semibold">{filteredCases.length}건</strong> 중{' '}
                <strong className="text-blue-900 font-semibold">
                  {(currentPage - 1) * ITEMS_PER_PAGE + 1}–
                  {Math.min(currentPage * ITEMS_PER_PAGE, filteredCases.length)}건
                </strong>{' '}
                표시 ({currentPage} / {totalPages} 페이지)
              </span>

              <div className="flex items-center gap-1 tabular-nums">
                <button
                  type="button"
                  disabled={currentPage === 1}
                  onClick={() => handlePageChange(currentPage - 1)}
                  aria-label="이전 페이지"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                >
                  <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>이전</span>
                </button>

                {pageNumbers.map((item, idx) =>
                  item === 'ellipsis' ? (
                    <span
                      key={`ellipsis-${idx}`}
                      className="px-2 py-1.5 text-xs text-slate-400 select-none"
                    >
                      …
                    </span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      onClick={() => handlePageChange(item)}
                      aria-current={item === currentPage ? 'page' : undefined}
                      className={`min-w-8 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                        item === currentPage
                          ? 'bg-blue-900 text-white border-blue-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {item}
                    </button>
                  )
                )}

                <button
                  type="button"
                  disabled={currentPage === totalPages}
                  onClick={() => handlePageChange(currentPage + 1)}
                  aria-label="다음 페이지"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                >
                  <span>다음</span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </nav>
          )}
        </div>
      )}

      <ConfirmModal
        isOpen={clearConfirmOpen}
        title="즐겨찾기 전체 해제"
        description={`현재 저장된 즐겨찾기 감사사례 ${baseCases.length}건을 모두 해제하시겠습니까?`}
        confirmLabel="전체 해제"
        onConfirm={() => {
          onClearFavorites();
          setClearConfirmOpen(false);
        }}
        onCancel={() => setClearConfirmOpen(false)}
      />
    </div>
  );
};

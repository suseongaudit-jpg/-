import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { BookOpen, Dices, RotateCcw, Sparkles, Star } from 'lucide-react';
import type { AuditCaseRecord } from '../types/audit';
import { stripRichTableTokensForSearch } from '../lib/hwpxParser';

interface DiscoveryBoardProps {
  cases: AuditCaseRecord[];
  favoriteIdSet: Set<string>;
  activeCaseId: string | null;
  onActiveCaseIdChange: (id: string | null) => void;
  onOpenCase: (record: AuditCaseRecord) => void;
  onSelectKeyword: (keyword: string) => void;
  onSelectCategory: (category: string) => void;
  onToggleFavorite: (id: string) => void;
  drawCount: number;
  onRecordViewed: (caseId: string) => void;
  viewedTodayCount: number;
  onIncrementDraw: () => void;
  onResetDraw: () => void;
}

function getLocalDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatTodayKorean(): string {
  const now = new Date();
  const weekdays = ['일', '월', '화', '수', '목', '금', '토'];
  return `${now.getMonth() + 1}월 ${now.getDate()}일 (${weekdays[now.getDay()]})`;
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function getReportDisplayName(fileName: string): string {
  return (fileName || '').replace(/\.hwpx$/i, '').trim() || '미분류 감사자료';
}

function cleanSnippetText(raw: string): string {
  if (!raw) return '';
  return stripRichTableTokensForSearch(raw)
    .replace(/\[주\d+\]/g, '')
    .replace(/\|[^|\n]*\|/g, ' ')
    .replace(/^[\s\-•◦▪▫○●□■▶◆※*]+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildCasePreview(record: AuditCaseRecord): {
  mode: 'ai' | 'excerpt';
  text: string;
  legalCue: string;
  subCount: number;
} {
  const aiSummary = (record.aiSummary || '').trim();
  const subItems = record.subItems || [];

  const rawLegal =
    cleanSnippetText(record.legalBasis) ||
    cleanSnippetText(subItems.find((s) => s.legalBasis?.trim())?.legalBasis || '');
  const legalCue = rawLegal
    ? rawLegal.length > 130
      ? `${rawLegal.slice(0, 130).trim()}…`
      : rawLegal
    : '';

  if (aiSummary) {
    return {
      mode: 'ai',
      text: aiSummary,
      legalCue,
      subCount: subItems.length,
    };
  }

  const rawFinding =
    cleanSnippetText(record.findingDetails) ||
    cleanSnippetText(subItems.find((s) => s.findingDetails?.trim())?.findingDetails || '');

  const source =
    rawFinding ||
    rawLegal ||
    '사례 원문을 열어 관계법령 및 감사결과 확인된 문제점을 확인해 보세요.';
  const maxLen = 240;
  if (source.length <= maxLen) {
    return {
      mode: 'excerpt',
      text: source,
      legalCue: rawFinding ? legalCue : '',
      subCount: subItems.length,
    };
  }

  const sliced = source.slice(0, maxLen);
  const lastPeriod = Math.max(
    sliced.lastIndexOf('다.'),
    sliced.lastIndexOf('음.'),
    sliced.lastIndexOf('함.'),
    sliced.lastIndexOf('. ')
  );
  const text =
    lastPeriod >= 80
      ? `${sliced.slice(0, lastPeriod + (sliced[lastPeriod] === '.' ? 1 : 2)).trim()}`
      : `${sliced.trim()}…`;

  return {
    mode: 'excerpt',
    text,
    legalCue: rawFinding ? legalCue : '',
    subCount: subItems.length,
  };
}

export function getDailyFeaturedCase(cases: AuditCaseRecord[]): AuditCaseRecord | null {
  if (cases.length === 0) return null;
  const sorted = [...cases].sort((a, b) => a.id.localeCompare(b.id));
  const dateKey = getLocalDateKey();
  const idx = hashString(`suseong-audit-${dateKey}`) % sorted.length;
  return sorted[idx];
}

export function pickNextRandomCase(
  cases: AuditCaseRecord[],
  currentId: string | null,
  seenIds: Set<string>
): AuditCaseRecord | null {
  if (cases.length === 0) return null;
  if (cases.length === 1) return cases[0];

  let pool = cases.filter((c) => c.id !== currentId && !seenIds.has(c.id));
  if (pool.length === 0) {
    seenIds.clear();
    if (currentId) seenIds.add(currentId);
    pool = cases.filter((c) => c.id !== currentId);
  }
  const chosen = pool[Math.floor(Math.random() * pool.length)];
  if (chosen) seenIds.add(chosen.id);
  return chosen || cases[0];
}

export const DiscoveryBoard: React.FC<DiscoveryBoardProps> = ({
  cases,
  favoriteIdSet,
  activeCaseId,
  onActiveCaseIdChange,
  onOpenCase,
  onSelectKeyword,
  onSelectCategory,
  onToggleFavorite,
  drawCount,
  onRecordViewed,
  viewedTodayCount,
  onIncrementDraw,
  onResetDraw,
}) => {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const seenIdsRef = useRef<Set<string>>(new Set());

  const [flipDirection, setFlipDirection] = useState<1 | -1>(1);
  const [diceSpin, setDiceSpin] = useState(0);
  const [favPulse, setFavPulse] = useState(0);

  const dailyCase = useMemo(() => getDailyFeaturedCase(cases), [cases]);

  const currentCase = useMemo(() => {
    if (cases.length === 0) return null;
    if (activeCaseId) {
      const found = cases.find((c) => c.id === activeCaseId);
      if (found) return found;
    }
    return dailyCase;
  }, [activeCaseId, cases, dailyCase]);

  const isDailyPick = Boolean(
    currentCase && dailyCase && currentCase.id === dailyCase.id && drawCount === 0
  );

  useEffect(() => {
    if (currentCase) {
      seenIdsRef.current.add(currentCase.id);
      onRecordViewed(currentCase.id);
    }
  }, [currentCase, onRecordViewed]);

  const handleDrawRandom = useCallback(() => {
    if (cases.length <= 1) return;
    const next = pickNextRandomCase(cases, currentCase?.id || null, seenIdsRef.current);
    if (!next) return;
    setFlipDirection(1);
    setDiceSpin((prev) => prev + 1);
    onActiveCaseIdChange(next.id);
    onIncrementDraw();
  }, [cases, currentCase?.id, onActiveCaseIdChange, onIncrementDraw]);

  const handleReturnDaily = useCallback(() => {
    if (!dailyCase) return;
    setFlipDirection(-1);
    onActiveCaseIdChange(dailyCase.id);
    onResetDraw();
  }, [dailyCase, onActiveCaseIdChange, onResetDraw]);

  const preview = useMemo(
    () => (currentCase ? buildCasePreview(currentCase) : null),
    [currentCase]
  );

  if (!currentCase || !preview) {
    return null;
  }

  const isFavorite = favoriteIdSet.has(currentCase.id);
  const displayReport = getReportDisplayName(currentCase.fileName);
  const todayLabel = formatTodayKorean();

  return (
    <section aria-label="오늘의 감사 1분 카드" className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
        {/* Card Top Bar */}
        <div className="px-6 py-4 bg-gradient-to-r from-[#0f1f45] via-[#173268] to-[#1e4489] text-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-blue-100 tabular-nums">
            <span className="discovery-sparkle-title font-semibold text-white tracking-tight">
              <Sparkles
                className="w-3.5 h-3.5 shrink-0 discovery-sparkle-icon"
                aria-hidden="true"
              />
              <span className="discovery-sparkle-text">
                {isDailyPick ? '오늘의 감사 1분 카드' : '랜덤 감사사례 뽑기'}
              </span>
            </span>
            <span aria-hidden="true" className="text-blue-300/60">
              ·
            </span>
            <span>{isDailyPick ? todayLabel : `${drawCount}번째 추천`}</span>
          </div>

          <div className="flex items-center gap-3 text-xs tabular-nums">
            {!isDailyPick && (
              <button
                type="button"
                onClick={handleReturnDaily}
                className="inline-flex items-center gap-1 text-blue-100 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>오늘 사례로</span>
              </button>
            )}
            <span className="text-sky-200/95">
              오늘 살펴본 사례{' '}
              <strong className="font-semibold text-white">{viewedTodayCount}건</strong>
            </span>
          </div>
        </div>

        {/* Animated Flip / Swap Body */}
        <div className="p-6 sm:p-7 flex flex-col justify-between [perspective:1000px]">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={currentCase.id}
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : {
                      opacity: 0,
                      y: flipDirection > 0 ? 12 : -10,
                      rotateX: flipDirection > 0 ? -8 : 8,
                      scale: 0.985,
                    }
              }
              animate={{ opacity: 1, y: 0, rotateX: 0, scale: 1 }}
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : {
                      opacity: 0,
                      y: flipDirection > 0 ? -10 : 10,
                      rotateX: flipDirection > 0 ? 8 : -8,
                      scale: 0.985,
                    }
              }
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-4 will-change-[transform,opacity]"
            >
              {/* Clean unboxed metadata kicker */}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 tabular-nums">
                <span className="font-mono font-medium text-blue-900">
                  {currentCase.caseNumber || '일련번호: -'}
                </span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => onSelectCategory(currentCase.category)}
                  className="font-semibold text-[#006b3f] hover:underline cursor-pointer"
                  title={`${currentCase.category} 분야 전체 사례 보기`}
                >
                  {currentCase.category}
                </button>
                <span aria-hidden="true">·</span>
                <span>{currentCase.auditYear}년</span>
                <span aria-hidden="true">·</span>
                <span className="truncate max-w-[280px] sm:max-w-[460px]" title={displayReport}>
                  {displayReport}
                </span>
              </div>

              {/* Title */}
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900 leading-snug tracking-tight">
                <button
                  type="button"
                  onClick={() => onOpenCase(currentCase)}
                  className="text-left hover:text-blue-900 transition-colors cursor-pointer focus-visible:outline-none focus-visible:underline"
                >
                  {currentCase.title}
                </button>
              </h2>

              {/* 1-Minute Summary / Excerpt */}
              <div className="pt-3.5 border-t border-slate-100 space-y-2.5">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-semibold text-slate-700">
                    {preview.mode === 'ai' ? 'AI 핵심 요약' : '확인된 문제점 미리보기'}
                  </span>
                  {preview.subCount > 0 && (
                    <span className="tabular-nums">세부항목 {preview.subCount}건</span>
                  )}
                </div>
                <p className="text-[0.95rem] text-slate-700 leading-[1.72] break-words max-w-4xl">
                  {preview.text}
                </p>
                {preview.legalCue && (
                  <p className="text-xs text-slate-500 leading-relaxed line-clamp-1 pt-0.5 max-w-4xl">
                    <span className="font-medium text-slate-600">관계법령 기준</span>
                    <span aria-hidden="true" className="mx-1.5 text-slate-300">
                      |
                    </span>
                    {preview.legalCue}
                  </p>
                )}
              </div>

              {/* Interactive case keywords */}
              {currentCase.keywords && currentCase.keywords.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1 text-xs">
                  <span className="text-slate-400">관련 키워드</span>
                  {currentCase.keywords.slice(0, 6).map((kw) => (
                    <button
                      key={kw}
                      type="button"
                      onClick={() => onSelectKeyword(kw)}
                      className="text-slate-600 hover:text-blue-900 hover:underline underline-offset-4 font-medium transition-colors cursor-pointer"
                    >
                      #{kw}
                    </button>
                  ))}
                </div>
              )}
            </motion.div>
          </AnimatePresence>

          {/* Footer Controls */}
          <div className="mt-6 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenCase(currentCase)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-medium text-white bg-blue-900 rounded-lg hover:bg-blue-800 active:scale-[0.99] transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-900 focus-visible:ring-offset-2"
              >
                <BookOpen className="w-4 h-4" aria-hidden="true" />
                <span>사례 원문 보기</span>
              </button>

              <button
                type="button"
                disabled={cases.length <= 1}
                onClick={handleDrawRandom}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 hover:border-slate-300 active:scale-[0.98] disabled:opacity-45 disabled:pointer-events-none transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2"
              >
                <motion.span
                  key={diceSpin}
                  initial={prefersReducedMotion ? false : { rotate: -180, scale: 0.85 }}
                  animate={{ rotate: 0, scale: 1 }}
                  transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
                  className="inline-flex"
                >
                  <Dices className="w-4 h-4 text-[#006b3f]" aria-hidden="true" />
                </motion.span>
                <span>다른 사례 뽑기</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setFavPulse((prev) => prev + 1);
                onToggleFavorite(currentCase.id);
              }}
              aria-pressed={isFavorite}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 ${
                isFavorite
                  ? 'text-amber-800 bg-amber-50 border-amber-200 hover:bg-amber-100/70'
                  : 'text-slate-600 bg-white border-slate-200 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <motion.span
                key={favPulse}
                initial={prefersReducedMotion ? false : { scale: 0.72 }}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 520, damping: 18 }}
                className="inline-flex"
              >
                <Star
                  className={`w-3.5 h-3.5 ${
                    isFavorite ? 'fill-amber-400 text-amber-500' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
              </motion.span>
              <span>{isFavorite ? '저장됨' : '즐겨찾기'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Quiet bottom guidance */}
      <p className="text-center text-xs text-slate-500">
        상단 검색창에 키워드를 입력하고{' '}
        <strong className="font-medium text-slate-700">Enter</strong>를 누르거나, 분류·연도·사례별
        필터를 선택해 전체 목록을 조회할 수 있습니다.
      </p>
    </section>
  );
};

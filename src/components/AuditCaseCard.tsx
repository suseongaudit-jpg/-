import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ChevronDown,
  ChevronUp,
  Loader2,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import type { AuditCaseRecord } from '../types/audit';
import { HighlightedText } from './HighlightedText';
import { RichAuditContent } from './RichAuditContent';

interface AuditCaseCardProps {
  record: AuditCaseRecord;
  searchTerms: string[];
  isFavorite: boolean;
  isCollapsed: boolean;
  summaryText: string;
  isSummaryLoading: boolean;
  summaryError?: string;
  isSummaryVisible: boolean;
  onToggleFavorite: (id: string) => void;
  onToggleCollapse: (id: string) => void;
  onToggleAiSummary: (record: AuditCaseRecord) => void;
  onRetryAiSummary: (record: AuditCaseRecord) => void;
  onCloseAiSummary: (id: string) => void;
  onKeywordClick: (kw: string) => void;
}

const StreamedSummaryText: React.FC<{
  summaryText: string;
  searchTerms: string[];
  isActive: boolean;
  prefersReducedMotion: boolean;
}> = React.memo(({ summaryText, searchTerms, isActive, prefersReducedMotion }) => {
  const [streamedLength, setStreamedLength] = useState(0);

  useEffect(() => {
    if (!isActive || !summaryText) {
      setStreamedLength(0);
      return;
    }
    if (prefersReducedMotion) {
      setStreamedLength(summaryText.length);
      return;
    }

    setStreamedLength(0);
    const total = summaryText.length;
    const step = Math.max(2, Math.ceil(total / 46));
    const timer = window.setInterval(() => {
      setStreamedLength((prev) => {
        const next = prev + step;
        if (next >= total) {
          window.clearInterval(timer);
          return total;
        }
        return next;
      });
    }, 18);

    return () => window.clearInterval(timer);
  }, [isActive, summaryText, prefersReducedMotion]);

  const displayedSummary = prefersReducedMotion
    ? summaryText
    : summaryText.slice(0, streamedLength);
  const isStreaming =
    isActive && summaryText.length > 0 && streamedLength < summaryText.length;

  return (
    <p className="text-sm text-slate-800 leading-relaxed break-words">
      <HighlightedText text={displayedSummary} terms={searchTerms} />
      {isStreaming && (
        <span
          aria-hidden="true"
          className="inline-block w-[2px] h-[1em] align-[-0.15em] ml-1 bg-blue-600 rounded-full animate-pulse"
        />
      )}
    </p>
  );
});

const AuditCaseCardInner: React.FC<AuditCaseCardProps> = ({
  record,
  searchTerms,
  isFavorite,
  isCollapsed,
  summaryText,
  isSummaryLoading,
  summaryError,
  isSummaryVisible,
  onToggleFavorite,
  onToggleCollapse,
  onToggleAiSummary,
  onRetryAiSummary,
  onCloseAiSummary,
  onKeywordClick,
}) => {
  const hasSubItems = record.subItems && record.subItems.length > 0;
  const hasFootnotes = record.footnotes && record.footnotes.length > 0;
  const displayFileName = (record.fileName || '').replace(/\.hwpx$/i, '');
  const prefersReducedMotion = Boolean(useReducedMotion());

  const [isSummaryHovered, setIsSummaryHovered] = useState(false);
  const [favBurstCount, setFavBurstCount] = useState(0);

  return (
    <article className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs hover:border-blue-900/40 transition-colors">
      {/* Card Header: Deep Navy Gradient Title Banner + Metadata + Actions */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 px-6 sm:px-7 py-5 bg-gradient-to-r from-[#0f1f45] via-[#173268] to-[#1e4489] text-white">
        <div className="space-y-2 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-blue-100/85 tabular-nums">
            <span className="font-mono font-semibold text-sky-200">
              [<HighlightedText text={record.caseNumber || '일련번호: -'} terms={searchTerms} />]
            </span>
            <span aria-hidden="true" className="text-blue-300/50">
              ·
            </span>
            <span className="font-semibold text-white">
              <HighlightedText text={record.category} terms={searchTerms} />
            </span>
            <span aria-hidden="true" className="text-blue-300/50">
              ·
            </span>
            <span>{record.auditYear}년</span>
            <span aria-hidden="true" className="text-blue-300/50">
              ·
            </span>
            <span className="truncate max-w-xs">
              <HighlightedText text={displayFileName} terms={searchTerms} />
            </span>
          </div>

          <h2 className="text-lg sm:text-xl font-semibold text-white tracking-[0.005em] leading-snug">
            <HighlightedText text={record.title} terms={searchTerms} />
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <motion.button
            type="button"
            aria-pressed={isFavorite}
            onClick={() => {
              setFavBurstCount((c) => c + 1);
              onToggleFavorite(record.id);
            }}
            whileHover={prefersReducedMotion ? undefined : { scale: 1.03 }}
            whileTap={prefersReducedMotion ? undefined : { scale: 0.94 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            title={isFavorite ? '즐겨찾기에서 해제' : '즐겨찾기에 저장'}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isFavorite
                ? 'bg-amber-400/25 border-amber-300/70 text-amber-100 hover:bg-amber-400/35'
                : 'bg-white/10 border-white/20 text-white hover:bg-white/20'
            }`}
          >
            <span className="relative inline-flex items-center justify-center">
              {!prefersReducedMotion && isFavorite && favBurstCount > 0 && (
                <motion.span
                  key={`fav-ring-${favBurstCount}`}
                  initial={{ scale: 0.5, opacity: 0.85 }}
                  animate={{ scale: 2.1, opacity: 0 }}
                  transition={{ duration: 0.45, ease: 'easeOut' }}
                  className="absolute inset-0 rounded-full border border-amber-300 pointer-events-none"
                  aria-hidden="true"
                />
              )}
              <motion.span
                key={`fav-star-${favBurstCount}-${isFavorite ? 'on' : 'off'}`}
                initial={
                  prefersReducedMotion || favBurstCount === 0
                    ? false
                    : isFavorite
                      ? { scale: 0.7, rotate: -22 }
                      : { scale: 1.15 }
                }
                animate={
                  prefersReducedMotion || favBurstCount === 0
                    ? { scale: 1, rotate: 0 }
                    : isFavorite
                      ? { scale: [0.7, 1.45, 0.9, 1.12, 1], rotate: [-22, 14, -6, 0] }
                      : { scale: [1.15, 0.8, 1], rotate: 0 }
                }
                transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                className="inline-flex items-center justify-center"
              >
                <Star
                  className={`w-3.5 h-3.5 transition-colors duration-200 ${
                    isFavorite ? 'fill-amber-300 text-amber-300' : 'text-amber-200'
                  }`}
                  aria-hidden="true"
                />
              </motion.span>
            </span>
            <span>{isFavorite ? '저장됨' : '즐겨찾기'}</span>
          </motion.button>

          <motion.button
            type="button"
            disabled={isSummaryLoading}
            onClick={() => onToggleAiSummary(record)}
            onMouseEnter={() => setIsSummaryHovered(true)}
            onMouseLeave={() => setIsSummaryHovered(false)}
            whileHover={prefersReducedMotion ? undefined : { scale: 1.03 }}
            whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-70 ${
              isSummaryVisible
                ? 'bg-sky-400/25 border-sky-200/70 text-white shadow-[0_0_12px_rgba(125,211,252,0.22)]'
                : 'bg-white/10 border-white/20 text-white hover:bg-white/20'
            }`}
          >
            {isSummaryLoading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-200" />
                <span>요약 중...</span>
              </>
            ) : (
              <>
                <span className="relative inline-flex items-center justify-center">
                  <motion.span
                    animate={
                      !prefersReducedMotion && (isSummaryHovered || isSummaryVisible)
                        ? {
                            rotate: isSummaryHovered ? [0, -14, 14, 0] : [0, 10, 0],
                            scale: isSummaryHovered ? [1, 1.24, 1.12] : 1,
                          }
                        : { rotate: 0, scale: 1 }
                    }
                    transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                    className="inline-flex items-center justify-center"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-sky-200" />
                  </motion.span>
                  {!prefersReducedMotion && (isSummaryHovered || isSummaryVisible) && (
                    <motion.svg
                      key={isSummaryVisible ? 'active-twinkle' : 'hover-twinkle'}
                      viewBox="0 0 12 12"
                      className="w-2 h-2 text-amber-200 absolute -top-1 -right-1.5 pointer-events-none"
                      initial={{ scale: 0, opacity: 0, rotate: -20 }}
                      animate={{
                        scale: [0, 1.25, 0.9],
                        opacity: [0, 1, 0.85],
                        rotate: [-20, 15, 0],
                      }}
                      transition={{ duration: 0.45, ease: 'easeOut' }}
                      aria-hidden="true"
                    >
                      <path
                        fill="currentColor"
                        d="M6 0L7.4 4.6L12 6L7.4 7.4L6 12L4.6 7.4L0 6L4.6 4.6Z"
                      />
                    </motion.svg>
                  )}
                </span>
                <span>{isSummaryVisible ? '요약 닫기' : 'AI 핵심요약'}</span>
              </>
            )}
          </motion.button>

          <button
            type="button"
            onClick={() => onToggleCollapse(record.id)}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-white/10 border border-white/20 rounded-lg hover:bg-white/20 transition-colors whitespace-nowrap shrink-0"
          >
            {isCollapsed ? (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>펼치기</span>
              </>
            ) : (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>접기</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* AI Key Summary Strip */}
      <AnimatePresence initial={false}>
        {isSummaryVisible && (
          <motion.div
            key="ai-summary-strip"
            initial={prefersReducedMotion ? false : { height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={{
              height: { duration: 0.34, ease: [0.22, 1, 0.36, 1] },
              opacity: { duration: 0.24 },
            }}
            className="overflow-hidden"
          >
            <motion.div
              initial={prefersReducedMotion ? false : { y: -8, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { y: -6, opacity: 0 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className={`px-6 sm:px-7 py-4 bg-gradient-to-b from-blue-50/90 via-sky-50/55 to-blue-50/45 space-y-2 ${
                !isCollapsed ? 'border-b border-blue-100' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-950">
                  <motion.span
                    animate={
                      prefersReducedMotion
                        ? undefined
                        : isSummaryLoading
                          ? { scale: [1, 1.2, 1], rotate: [0, 12, -12, 0] }
                          : { scale: [0.65, 1.22, 1], rotate: [-25, 10, 0] }
                    }
                    transition={
                      isSummaryLoading
                        ? { duration: 1.5, repeat: Infinity, ease: 'easeInOut' }
                        : { duration: 0.45, ease: [0.22, 1, 0.36, 1] }
                    }
                    className="inline-flex items-center justify-center"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-blue-700" />
                  </motion.span>
                  <span>
                    {isSummaryLoading ? 'AI 핵심요약 생성 중...' : 'AI 핵심요약'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onCloseAiSummary(record.id)}
                  aria-label="요약 닫기"
                  className="p-1 text-slate-500 hover:text-slate-800 rounded hover:bg-blue-100/70 transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {isSummaryLoading ? (
                <div className="space-y-2 py-0.5" aria-label="AI 핵심요약을 생성하고 있습니다">
                  <div className="h-3.5 w-11/12 rounded-full ai-shimmer-bar" />
                  <div className="h-3.5 w-full rounded-full ai-shimmer-bar" />
                  <div className="h-3.5 w-3/4 rounded-full ai-shimmer-bar" />
                </div>
              ) : summaryError ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-red-700">
                  <span>{summaryError}</span>
                  <button
                    type="button"
                    onClick={() => onRetryAiSummary(record)}
                    className="px-2.5 py-1 font-medium text-blue-900 bg-white border border-blue-200 rounded hover:bg-blue-50 transition-colors whitespace-nowrap"
                  >
                    다시 시도
                  </button>
                </div>
              ) : (
                <StreamedSummaryText
                  summaryText={summaryText}
                  searchTerms={searchTerms}
                  isActive={isSummaryVisible && !isSummaryLoading && !summaryError}
                  prefersReducedMotion={prefersReducedMotion}
                />
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Card Body */}
      {!isCollapsed && (
        <div className="p-6 sm:p-7 space-y-6">
          {hasSubItems ? (
            <div className="space-y-6">
              {record.subItems.map((sub, idx) => {
                const num = idx + 1;
                return (
                  <div
                    key={idx}
                    className={
                      idx > 0 ? 'pt-6 border-t border-slate-200 space-y-4' : 'space-y-4'
                    }
                  >
                    <h3 className="text-base font-semibold text-slate-900">
                      <span className="text-blue-900 tabular-nums mr-1.5">
                        소제목 {num}.
                      </span>
                      <HighlightedText text={sub.subtitle} terms={searchTerms} />
                    </h3>

                    <div className="space-y-4 pl-0 sm:pl-3">
                      <section className="space-y-2">
                        <h4 className="text-sm font-semibold text-slate-800">
                          가. 관계법령 및 판단기준
                        </h4>
                        <RichAuditContent
                          text={sub.legalBasis}
                          terms={searchTerms}
                        />
                      </section>

                      <section className="space-y-2 pt-3 border-t border-slate-100">
                        <h4 className="text-sm font-semibold text-slate-800">
                          나. 감사결과 확인된 문제점
                        </h4>
                        <RichAuditContent
                          text={sub.findingDetails}
                          terms={searchTerms}
                        />
                      </section>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-5">
              <section className="space-y-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  관계법령 및 판단기준
                </h3>
                <RichAuditContent
                  text={record.legalBasis}
                  terms={searchTerms}
                />
              </section>

              <section className="pt-5 border-t border-slate-100 space-y-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  감사결과 확인된 문제점
                </h3>
                <RichAuditContent
                  text={record.findingDetails}
                  terms={searchTerms}
                />
              </section>
            </div>
          )}

          {/* Footnotes (주석) */}
          {hasFootnotes && (
            <section className="border-t border-slate-200 space-y-1.5 bg-slate-50/70 rounded-lg px-4 py-2.5">
              <h3 className="text-xs font-semibold text-slate-600">주석</h3>
              <ol className="space-y-1.5 text-sm text-slate-700 leading-6">
                {record.footnotes.map((fn, fIdx) => (
                  <li key={fIdx} className="flex items-start gap-2">
                    <span className="font-semibold text-blue-900 tabular-nums shrink-0">
                      {fn.marker}
                    </span>
                    <div className="min-w-0 flex-1">
                      <RichAuditContent text={fn.text} terms={searchTerms} />
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {/* Keywords Footer */}
          {record.keywords && record.keywords.length > 0 && (
            <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-slate-400 mr-1">키워드:</span>
              {record.keywords.map((kw) => (
                <button
                  key={kw}
                  type="button"
                  onClick={() => onKeywordClick(kw)}
                  className="px-2.5 py-0.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-blue-50 hover:text-blue-900 border border-slate-200 rounded transition-colors"
                >
                  #<HighlightedText text={kw} terms={searchTerms} />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </article>
  );
};

export const AuditCaseCard = React.memo(AuditCaseCardInner);

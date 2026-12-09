import React, { useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  AUDIT_CATEGORIES,
  type AuditCaseQuiz,
  type AuditCaseRecord,
} from '../types/audit';
import {
  cleanTextForAi,
  fetchCaseQuizzesBatch,
  fetchQuizForSingleCase,
} from '../lib/aiSummaryClient';
import {
  batchSaveCaseQuizzes,
  deleteCaseQuiz,
  saveCaseQuiz,
} from '../lib/auditService';
import { ConfirmModal } from './ConfirmModal';

const ITEMS_PER_PAGE = 25;

interface AdminQuizManagerProps {
  cases: AuditCaseRecord[];
  onQuizzesUpdated?: (entries: Array<{ id: string; quiz: AuditCaseQuiz }>) => void;
  onQuizDeleted?: (caseId: string) => void;
}

interface NoticeState {
  tone: 'success' | 'warning' | 'error';
  text: string;
}

interface EditorDraft {
  question: string;
  answerIndex: 0 | 1;
  explanation: string;
}

function createEmptyDraft(): EditorDraft {
  return {
    question: '',
    answerIndex: 1,
    explanation: '',
  };
}

function quizToOxDraft(quiz?: AuditCaseQuiz): EditorDraft {
  if (!quiz) return createEmptyDraft();
  return {
    question: quiz.question,
    answerIndex: quiz.type === 'ox' && quiz.answerIndex === 0 ? 0 : 1,
    explanation: quiz.explanation,
  };
}

function buildCaseSnippet(record: AuditCaseRecord): string {
  if (record.subItems && record.subItems.length > 0) {
    const first = record.subItems[0];
    const parts = [
      first.legalBasis ? `[관계법령] ${cleanTextForAi(first.legalBasis)}` : '',
      first.findingDetails ? `[문제점] ${cleanTextForAi(first.findingDetails)}` : '',
    ].filter(Boolean);
    return parts.join('\n\n').slice(0, 1200);
  }
  const parts = [
    record.legalBasis ? `[관계법령] ${cleanTextForAi(record.legalBasis)}` : '',
    record.findingDetails ? `[문제점] ${cleanTextForAi(record.findingDetails)}` : '',
  ].filter(Boolean);
  return parts.join('\n\n').slice(0, 1200);
}

export const AdminQuizManager: React.FC<AdminQuizManagerProps> = ({
  cases,
  onQuizzesUpdated,
  onQuizDeleted,
}) => {
  const prefersReducedMotion = useReducedMotion();

  // Filter & pagination
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'saved' | 'missing'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('전체');
  const [currentPage, setCurrentPage] = useState(1);

  // Batch generation state (OX-only)
  const [batchLimit, setBatchLimit] = useState<'5' | '10' | '20' | 'all'>('10');
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [batchDone, setBatchDone] = useState(0);
  const [batchTotal, setBatchTotal] = useState(0);
  const [batchSavedCount, setBatchSavedCount] = useState(0);
  const cancelRef = useRef<{ current: boolean }>({ current: false });

  // Single-row generating & notice
  const [generatingRowIds, setGeneratingRowIds] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState<NoticeState | null>(null);

  // Editor modal state
  const [editingCase, setEditingCase] = useState<AuditCaseRecord | null>(null);
  const [editorDraft, setEditorDraft] = useState<EditorDraft>(() => createEmptyDraft());
  const [editorSaving, setEditorSaving] = useState(false);
  const [editorGenerating, setEditorGenerating] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<AuditCaseRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const savedOxCount = useMemo(
    () => cases.filter((c) => c.quiz?.type === 'ox').length,
    [cases]
  );
  const publishedSavedOxCount = useMemo(
    () => cases.filter((c) => c.status === 'published' && c.quiz?.type === 'ox').length,
    [cases]
  );
  const missingCount = cases.length - savedOxCount;

  const missingCandidates = useMemo(() => {
    return cases.filter((c) => {
      if (c.quiz?.type === 'ox') return false;
      if (categoryFilter !== '전체' && c.category !== categoryFilter) return false;
      return true;
    });
  }, [cases, categoryFilter]);

  const filteredCases = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return cases.filter((c) => {
      const hasOx = c.quiz?.type === 'ox';
      if (statusFilter === 'saved' && !hasOx) return false;
      if (statusFilter === 'missing' && hasOx) return false;
      if (categoryFilter !== '전체' && c.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.caseNumber.toLowerCase().includes(q) ||
        (c.fileName || '').toLowerCase().includes(q) ||
        (c.quiz?.question || '').toLowerCase().includes(q)
      );
    });
  }, [cases, statusFilter, categoryFilter, searchText]);

  const totalPages = Math.max(1, Math.ceil(filteredCases.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const pageItems = useMemo(() => {
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredCases.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredCases, safePage]);

  const targetCountForBatch =
    batchLimit === 'all'
      ? missingCandidates.length
      : Math.min(Number(batchLimit), missingCandidates.length);

  const handleStartBatch = async () => {
    if (isBatchRunning || targetCountForBatch === 0) return;

    const targets = missingCandidates.slice(0, targetCountForBatch);
    cancelRef.current = { current: false };
    setIsBatchRunning(true);
    setBatchDone(0);
    setBatchTotal(targets.length);
    setBatchSavedCount(0);
    setNotice(null);

    let persistedTotal = 0;

    try {
      const result = await fetchCaseQuizzesBatch(
        targets.map((c) => ({
          id: c.id,
          title: c.title,
          legalBasis: c.legalBasis,
          findingDetails: c.findingDetails,
          subItems: c.subItems,
        })),
        {
          cancelRef: cancelRef.current,
          onProgress: (done, total) => {
            setBatchDone(done);
            setBatchTotal(total);
          },
          onChunkSuccess: async (entries) => {
            const saved = await batchSaveCaseQuizzes(entries);
            persistedTotal += saved;
            setBatchSavedCount(persistedTotal);
            onQuizzesUpdated?.(entries);
          },
        }
      );

      if (result.cancelled) {
        setNotice({
          tone: 'warning',
          text: `일괄 생성이 중단되었습니다. 중단 전까지 생성된 ${persistedTotal}건의 OX 퀴즈는 Firestore에 안전하게 저장되었습니다.`,
        });
      } else if (result.errorMessage) {
        setNotice({
          tone: persistedTotal > 0 ? 'warning' : 'error',
          text:
            persistedTotal > 0
              ? `${persistedTotal}건의 OX 퀴즈를 저장한 뒤 중단되었습니다: ${result.errorMessage}`
              : result.errorMessage,
        });
      } else {
        setNotice({
          tone: 'success',
          text: `총 ${persistedTotal}건의 감사사례 OX 퀴즈를 생성하여 Firestore에 사전 저장했습니다.`,
        });
      }
    } catch (err) {
      setNotice({
        tone: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'OX 퀴즈 일괄 생성·저장 중 오류가 발생했습니다.',
      });
    } finally {
      setIsBatchRunning(false);
    }
  };

  const handleGenerateSingleRow = async (record: AuditCaseRecord) => {
    if (generatingRowIds[record.id] || isBatchRunning) return;
    setGeneratingRowIds((prev) => ({ ...prev, [record.id]: true }));
    setNotice(null);

    try {
      const quiz = await fetchQuizForSingleCase({
        id: record.id,
        title: record.title,
        legalBasis: record.legalBasis,
        findingDetails: record.findingDetails,
        subItems: record.subItems,
      });
      const savedQuiz = await saveCaseQuiz(record.id, quiz);
      onQuizzesUpdated?.([{ id: record.id, quiz: savedQuiz }]);
      setNotice({
        tone: 'success',
        text: `「${record.title}」 사례의 OX 퀴즈를 생성하여 저장했습니다.`,
      });
    } catch (err) {
      setNotice({
        tone: 'error',
        text:
          err instanceof Error
            ? err.message
            : '개별 OX 퀴즈 생성 중 오류가 발생했습니다.',
      });
    } finally {
      setGeneratingRowIds((prev) => ({ ...prev, [record.id]: false }));
    }
  };

  const openEditor = (record: AuditCaseRecord) => {
    setEditingCase(record);
    setEditorDraft(quizToOxDraft(record.quiz));
    setEditorError(null);
  };

  const handleFillAiDraftInModal = async () => {
    if (!editingCase || editorGenerating) return;
    setEditorGenerating(true);
    setEditorError(null);
    try {
      const generated = await fetchQuizForSingleCase({
        id: editingCase.id,
        title: editingCase.title,
        legalBasis: editingCase.legalBasis,
        findingDetails: editingCase.findingDetails,
        subItems: editingCase.subItems,
      });
      setEditorDraft(quizToOxDraft(generated));
    } catch (err) {
      setEditorError(
        err instanceof Error ? err.message : 'AI OX 초안을 생성하지 못했습니다.'
      );
    } finally {
      setEditorGenerating(false);
    }
  };

  const handleSaveEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCase || editorSaving) return;

    const question = editorDraft.question.trim();
    const explanation = editorDraft.explanation.trim();
    if (!question) {
      setEditorError('질문 내용을 입력해 주세요.');
      return;
    }
    if (!explanation) {
      setEditorError('정답 해설을 입력해 주세요.');
      return;
    }

    const payload: AuditCaseQuiz = {
      type: 'ox',
      question: question.slice(0, 500),
      options: ['O (맞다)', 'X (틀리다)'],
      answerIndex: editorDraft.answerIndex,
      explanation: explanation.slice(0, 800),
    };

    setEditorSaving(true);
    setEditorError(null);
    try {
      const savedQuiz = await saveCaseQuiz(editingCase.id, payload);
      onQuizzesUpdated?.([{ id: editingCase.id, quiz: savedQuiz }]);
      setNotice({
        tone: 'success',
        text: `「${editingCase.title}」 사례의 OX 퀴즈를 저장했습니다.`,
      });
      setEditingCase(null);
    } catch (err) {
      setEditorError(
        err instanceof Error ? err.message : '퀴즈 저장 중 오류가 발생했습니다.'
      );
    } finally {
      setEditorSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteCaseQuiz(deleteTarget.id);
      onQuizDeleted?.(deleteTarget.id);
      setNotice({
        tone: 'success',
        text: `「${deleteTarget.title}」 사례에 저장된 퀴즈를 삭제했습니다.`,
      });
      setDeleteTarget(null);
    } catch (err) {
      setNotice({
        tone: 'error',
        text:
          err instanceof Error ? err.message : '퀴즈 삭제 중 오류가 발생했습니다.',
      });
    } finally {
      setDeleting(false);
    }
  };

  const batchProgressRatio =
    batchTotal > 0 ? Math.min(1, batchDone / batchTotal) : 0;

  return (
    <div className="space-y-5">
      {/* Status Summary Strip */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="px-5 py-4">
            <div className="text-xs text-slate-500">전체 감사사례</div>
            <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
              {cases.length}
              <span className="text-xs font-medium text-slate-500 ml-1">건</span>
            </div>
          </div>
          <div className="px-5 py-4">
            <div className="text-xs text-slate-500">OX 퀴즈 저장 완료</div>
            <div className="mt-1 text-2xl font-bold text-[#006B3F] tabular-nums">
              {savedOxCount}
              <span className="text-xs font-medium text-slate-500 ml-1">
                건 (게시 중 {publishedSavedOxCount}건)
              </span>
            </div>
          </div>
          <div className="px-5 py-4">
            <div className="text-xs text-slate-500">OX 퀴즈 미생성 사례</div>
            <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
              {missingCount}
              <span className="text-xs font-medium text-slate-500 ml-1">건</span>
            </div>
          </div>
        </div>
      </div>

      {/* Inline Feedback Notice */}
      {notice && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex items-start justify-between gap-3 ${
            notice.tone === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : notice.tone === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-950'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-start gap-2">
            {notice.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#006B3F]" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span className="leading-relaxed">{notice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-current opacity-70 hover:opacity-100 shrink-0 cursor-pointer"
            aria-label="알림 닫기"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Batch Pre-Generation Controls (OX-only) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-blue-900" />
            <span>AI OX 퀴즈 일괄 사전 생성</span>
          </h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            관리자가 O(맞다) / X(틀리다) 진위 판별 퀴즈를 미리 생성해 Firestore 사례 문서에 함께
            저장합니다. 일반 사용자는 저장된 퀴즈만 풀므로 추가 AI 호출이나 Firestore 읽기 비용이
            발생하지 않습니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <label className="inline-flex items-center gap-2 text-xs text-slate-700">
            <span className="font-medium shrink-0">생성 건수</span>
            <select
              value={batchLimit}
              disabled={isBatchRunning}
              onChange={(e) =>
                setBatchLimit(e.target.value as '5' | '10' | '20' | 'all')
              }
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-900 disabled:opacity-50 tabular-nums"
            >
              <option value="5">미생성 5건</option>
              <option value="10">미생성 10건</option>
              <option value="20">미생성 20건</option>
              <option value="all">
                미생성 전체 ({missingCandidates.length}건)
              </option>
            </select>
          </label>

          {!isBatchRunning ? (
            <button
              type="button"
              disabled={targetCountForBatch === 0}
              onClick={() => void handleStartBatch()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {categoryFilter === '전체'
                  ? `미생성 ${targetCountForBatch}건 OX 퀴즈 생성·저장`
                  : `${categoryFilter} 미생성 ${targetCountForBatch}건 OX 생성·저장`}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                cancelRef.current.current = true;
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-rose-800 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>생성 중단</span>
            </button>
          )}
        </div>

        {isBatchRunning && (
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between text-xs text-slate-600 tabular-nums">
              <span className="inline-flex items-center gap-1.5 font-medium text-blue-900">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>
                  AI OX 퀴즈 생성 및 자동 저장 중... ({batchDone} / {batchTotal}건 처리)
                </span>
              </span>
              <span>저장 완료 {batchSavedCount}건</span>
            </div>
            <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
              <motion.div
                className="h-full w-full bg-blue-900 origin-left"
                initial={false}
                animate={{ scaleX: Math.max(0.04, batchProgressRatio) }}
                transition={
                  prefersReducedMotion ? { duration: 0 } : { duration: 0.3 }
                }
              />
            </div>
          </div>
        )}
      </section>

      {/* Filter Toolbar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center gap-3">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => {
              setSearchText(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="사례 제목, 원본파일명, 일련번호 또는 저장된 OX 퀴즈 질문 검색"
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-900"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {(
            [
              { key: 'all', label: `전체 (${cases.length})` },
              { key: 'saved', label: `OX 저장됨 (${savedOxCount})` },
              { key: 'missing', label: `미생성 (${missingCount})` },
            ] as const
          ).map((st) => (
            <button
              key={st.key}
              type="button"
              onClick={() => {
                setStatusFilter(st.key);
                setCurrentPage(1);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                statusFilter === st.key
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {st.label}
            </button>
          ))}

          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setCurrentPage(1);
            }}
            className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-900"
          >
            <option value="전체">전체 분야</option>
            {AUDIT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Case List with Saved OX Quiz Preview */}
      <section className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
        {pageItems.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            조건에 맞는 감사사례가 없습니다.
          </div>
        ) : (
          pageItems.map((record) => {
            const isRowBusy = Boolean(generatingRowIds[record.id]);
            const quiz = record.quiz;
            const isOxSaved = quiz?.type === 'ox';
            const displayFileName = (record.fileName || '').replace(/\.hwpx$/i, '').trim();

            return (
              <div
                key={record.id}
                className="px-5 py-4 flex flex-col lg:flex-row lg:items-start justify-between gap-4 hover:bg-slate-50/50 transition-colors"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                    <span className="tabular-nums font-medium text-slate-700">
                      {record.auditYear}년
                    </span>
                    {displayFileName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span
                          className="font-medium text-slate-700 truncate max-w-[260px] sm:max-w-[380px]"
                          title={record.fileName}
                        >
                          {displayFileName}
                        </span>
                      </>
                    )}
                    {record.caseNumber && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-slate-600">
                          {record.caseNumber}
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-blue-900">{record.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {record.status === 'published'
                        ? '게시됨'
                        : record.status === 'draft'
                        ? '임시저장'
                        : '보관됨'}
                    </span>
                    <span aria-hidden="true">·</span>
                    {isOxSaved ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-[#006B3F]">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>OX 저장됨</span>
                      </span>
                    ) : quiz ? (
                      <span className="font-medium text-amber-700">
                        이전 유형(OX 전환 필요)
                      </span>
                    ) : (
                      <span className="text-slate-400">퀴즈 미생성</span>
                    )}
                  </div>

                  <h3 className="text-sm font-semibold text-slate-900 break-keep">
                    {record.title}
                  </h3>

                  {isOxSaved && quiz ? (
                    <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 space-y-1 text-xs">
                      <p className="text-slate-800 leading-relaxed break-keep">
                        <span className="font-semibold text-blue-900 mr-1.5">Q.</span>
                        {quiz.question}
                      </p>
                      <p className="text-slate-500">
                        정답:{' '}
                        <span className="font-semibold text-[#006B3F]">
                          {quiz.answerIndex === 0 ? 'O (맞다)' : 'X (틀리다)'}
                        </span>
                      </p>
                    </div>
                  ) : quiz ? (
                    <p className="text-xs text-amber-700">
                      이전 객관식 문항이 저장되어 있어 사용자 화면에 노출되지 않습니다. ‘AI
                      재생성’ 또는 ‘수정’으로 OX 문항으로 전환해 주세요.
                    </p>
                  ) : (
                    <p className="text-xs text-slate-400">
                      저장된 OX 퀴즈가 없습니다. AI 생성 또는 직접 작성으로 등록할 수 있습니다.
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={isRowBusy || isBatchRunning}
                    onClick={() => void handleGenerateSingleRow(record)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-900 bg-blue-50/70 border border-blue-200 rounded-lg hover:bg-blue-100/80 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
                  >
                    {isRowBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>{quiz ? 'AI 재생성' : 'AI 생성'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isRowBusy || isBatchRunning}
                    onClick={() => openEditor(record)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
                  >
                    {quiz ? (
                      <Edit3 className="w-3.5 h-3.5" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    <span>{quiz ? '수정' : '직접 작성'}</span>
                  </button>

                  {quiz && (
                    <button
                      type="button"
                      disabled={isRowBusy || isBatchRunning}
                      onClick={() => setDeleteTarget(record)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 bg-white border border-rose-200 rounded-lg hover:bg-rose-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>삭제</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </section>

      {/* Pagination */}
      {totalPages > 1 && (
        <nav className="flex items-center justify-between text-xs text-slate-600 tabular-nums">
          <span>
            전체 {filteredCases.length}건 중 {(safePage - 1) * ITEMS_PER_PAGE + 1}~
            {Math.min(safePage * ITEMS_PER_PAGE, filteredCases.length)}건
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>이전</span>
            </button>
            <span className="px-2 font-medium text-slate-800">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              <span>다음</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </nav>
      )}

      {/* Manual Author / Edit OX Quiz Modal */}
      {editingCase && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleSaveEditor(e)}
            className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[90vh] flex flex-col shadow-xl"
          >
            <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-200">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900">
                  {editingCase.quiz?.type === 'ox'
                    ? '감사 OX 퀴즈 수정'
                    : '감사 OX 퀴즈 작성'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {editingCase.auditYear}년 · {editingCase.category}
                  {editingCase.fileName
                    ? ` · ${editingCase.fileName.replace(/\.hwpx$/i, '').trim()}`
                    : ''}{' '}
                  · {editingCase.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingCase(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="닫기"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              {/* Collapsible Case Reference Snippet */}
              <details className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
                <summary className="cursor-pointer font-medium text-slate-700 select-none">
                  참고용 감사사례 본문 요약 펼치기
                </summary>
                <pre className="mt-2 whitespace-pre-wrap font-sans text-slate-600 leading-relaxed max-h-40 overflow-y-auto">
                  {buildCaseSnippet(editingCase) || '표시할 본문이 없습니다.'}
                </pre>
              </details>

              {editorError && (
                <div className="rounded-lg bg-red-50 border border-red-200 text-red-900 px-3.5 py-2.5 text-xs">
                  {editorError}
                </div>
              )}

              {/* Header row with AI Draft Helper */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600">
                  출제 유형: OX 진위 판별 (O 맞다 / X 틀리다)
                </span>
                <button
                  type="button"
                  disabled={editorGenerating || editorSaving}
                  onClick={() => void handleFillAiDraftInModal()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {editorGenerating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>AI OX 초안 채우기 (검토 후 저장)</span>
                </button>
              </div>

              {/* Question */}
              <label className="block space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">질문 (필수)</span>
                  <span className="text-slate-400 tabular-nums">
                    {editorDraft.question.length} / 500
                  </span>
                </div>
                <textarea
                  rows={3}
                  maxLength={500}
                  required
                  value={editorDraft.question}
                  onChange={(e) =>
                    setEditorDraft((prev) => ({ ...prev, question: e.target.value }))
                  }
                  placeholder="예: 동일 목적의 3,000만 원 물품 구매를 수의계약으로 진행하기 위해 2건으로 나누어 발주할 수 있다."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-900"
                />
              </label>

              {/* OX Answer */}
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">정답 선택</span>
                <div className="grid grid-cols-2 gap-3">
                  {(
                    [
                      { idx: 0, label: 'O (맞다)' },
                      { idx: 1, label: 'X (틀리다)' },
                    ] as const
                  ).map((opt) => (
                    <label
                      key={opt.idx}
                      className={`flex items-center gap-2.5 px-4 py-3 rounded-lg border cursor-pointer text-sm font-medium transition-colors ${
                        editorDraft.answerIndex === opt.idx
                          ? 'border-[#006B3F] bg-emerald-50/70 text-slate-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="oxAnswer"
                        checked={editorDraft.answerIndex === opt.idx}
                        onChange={() =>
                          setEditorDraft((prev) => ({
                            ...prev,
                            answerIndex: opt.idx,
                          }))
                        }
                        className="accent-[#006B3F]"
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Explanation */}
              <label className="block space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">
                    정답 해설 (필수 · 법령 및 판단기준 포함 권장)
                  </span>
                  <span className="text-slate-400 tabular-nums">
                    {editorDraft.explanation.length} / 800
                  </span>
                </div>
                <textarea
                  rows={4}
                  maxLength={800}
                  required
                  value={editorDraft.explanation}
                  onChange={(e) =>
                    setEditorDraft((prev) => ({
                      ...prev,
                      explanation: e.target.value,
                    }))
                  }
                  placeholder="정답 이유와 근거 법령·판단기준을 2~3문장으로 간결하게 작성해 주세요."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-900"
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-slate-200 bg-slate-50 rounded-b-xl">
              <button
                type="button"
                disabled={editorSaving}
                onClick={() => setEditingCase(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                취소
              </button>
              <button
                type="submit"
                disabled={editorSaving || editorGenerating}
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-900 rounded-lg hover:bg-blue-800 cursor-pointer disabled:opacity-50"
              >
                {editorSaving ? '저장 중...' : 'OX 퀴즈 저장'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        isOpen={deleteTarget !== null}
        title="저장된 퀴즈를 삭제할까요?"
        description={
          deleteTarget
            ? `「${deleteTarget.title}」 사례에 연결된 퀴즈만 삭제되며 감사사례 본문은 그대로 유지됩니다.`
            : ''
        }
        confirmLabel="퀴즈 삭제"
        isDanger
        isBusy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
};

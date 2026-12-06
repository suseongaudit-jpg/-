import React, { useState } from 'react';
import { Edit3, FileText, Trash2, Upload, X } from 'lucide-react';
import type { AuditCaseRecord, AuditFileRecord, FileStatus } from '../types/audit';
import { deleteAuditFileAndCases, updateAuditFileMeta } from '../lib/auditService';

export interface AdminConfirmRequest {
  title: string;
  description: string;
  onConfirm: () => Promise<void>;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTimestamp(ts: { toDate?: () => Date } | null): string {
  if (!ts || typeof ts.toDate !== 'function') return '-';
  const d = ts.toDate();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

interface AdminFilesTabProps {
  files: AuditFileRecord[];
  casesCountByFile: Map<string, AuditCaseRecord[]>;
  onNavigateUpload: () => void;
  onSelectFileCases: (fileId: string) => void;
  onRequestConfirm: (request: AdminConfirmRequest) => void;
  onStatusBanner: (message: string) => void;
  onFileUpdated: (updated: AuditFileRecord) => void;
  onFileDeleted: (fileId: string, deletedCaseIds: string[]) => void;
}

export const AdminFilesTab: React.FC<AdminFilesTabProps> = ({
  files,
  casesCountByFile,
  onNavigateUpload,
  onSelectFileCases,
  onRequestConfirm,
  onStatusBanner,
  onFileUpdated,
  onFileDeleted,
}) => {
  const [editingFile, setEditingFile] = useState<AuditFileRecord | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const handleSaveEditedFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFile) return;
    setIsSaving(true);
    try {
      await updateAuditFileMeta(editingFile.id, {
        documentTitle: editingFile.documentTitle,
        auditYear: editingFile.auditYear,
        status: editingFile.status,
      });
      onFileUpdated(editingFile);
      setEditingFile(null);
      onStatusBanner('HWPX 파일 메타데이터가 수정되었습니다.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <h2 className="text-base font-semibold text-slate-900">
            업로드된 HWPX 감사결과 파일 목록
          </h2>
          <button
            type="button"
            onClick={onNavigateUpload}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-900 rounded-lg hover:bg-blue-800 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>새 HWPX 업로드</span>
          </button>
        </div>

        {files.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <FileText className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm text-slate-600">
              아직 등록된 HWPX 파일이 없습니다. 파일을 업로드해 감사사례를 구축해 보세요.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">문서 제목 / 원본 파일명</th>
                  <th className="py-3 px-4 text-right">연도</th>
                  <th className="py-3 px-4 text-right">사례 수</th>
                  <th className="py-3 px-4 text-right">등록일</th>
                  <th className="py-3 px-4 text-right">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {files.map((file) => {
                  const linkedCases = casesCountByFile.get(file.id) || [];
                  return (
                    <tr key={file.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4 max-w-lg">
                        <div className="font-medium text-slate-900 truncate">
                          {file.documentTitle}
                        </div>
                        <div className="text-xs font-mono text-slate-500 mt-0.5 truncate">
                          {file.fileName} · {formatBytes(file.fileSize)}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right tabular-nums text-slate-700">
                        {file.auditYear}
                      </td>
                      <td className="py-3.5 px-4 text-right tabular-nums font-medium text-blue-900">
                        <button
                          type="button"
                          onClick={() => onSelectFileCases(file.id)}
                          className="hover:underline"
                        >
                          {linkedCases.length}건
                        </button>
                      </td>
                      <td className="py-3.5 px-4 text-right tabular-nums text-xs text-slate-500">
                        {formatTimestamp(file.createdAt)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setEditingFile(file)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100"
                            title="파일 메타 수정"
                            aria-label="파일 메타 수정"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onRequestConfirm({
                                title: 'HWPX 파일 및 소속 사례 삭제',
                                description: `'${file.fileName}' 파일과 연결된 감사사례 ${linkedCases.length}건이 모두 영구 삭제됩니다. 계속하시겠습니까?`,
                                onConfirm: async () => {
                                  const deletedCaseIds = linkedCases.map((c) => c.id);
                                  await deleteAuditFileAndCases(file.id, deletedCaseIds);
                                  onFileDeleted(file.id, deletedCaseIds);
                                  onStatusBanner(
                                    `파일과 소속 사례 ${linkedCases.length}건이 삭제되었습니다.`
                                  );
                                },
                              })
                            }
                            className="p-1.5 text-slate-500 hover:text-red-700 rounded hover:bg-red-50"
                            title="파일 삭제"
                            aria-label="파일 삭제"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editingFile && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveEditedFile}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">HWPX 파일 정보 수정</h3>
              <button
                type="button"
                onClick={() => setEditingFile(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded"
                aria-label="닫기"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600">문서 제목</span>
                <input
                  type="text"
                  required
                  value={editingFile.documentTitle}
                  onChange={(e) =>
                    setEditingFile({ ...editingFile, documentTitle: e.target.value })
                  }
                  className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-600">감사연도</span>
                  <input
                    type="number"
                    min={2000}
                    max={2100}
                    value={editingFile.auditYear}
                    onChange={(e) =>
                      setEditingFile({
                        ...editingFile,
                        auditYear: Number(e.target.value) || 2025,
                      })
                    }
                    className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md tabular-nums"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-600">파일 상태</span>
                  <select
                    value={editingFile.status}
                    onChange={(e) =>
                      setEditingFile({
                        ...editingFile,
                        status: e.target.value as FileStatus,
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="active">활성</option>
                    <option value="archived">보관됨</option>
                  </select>
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-slate-200 bg-slate-50 rounded-b-xl">
              <button
                type="button"
                onClick={() => setEditingFile(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                취소
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-4 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg hover:bg-blue-800 disabled:opacity-50"
              >
                {isSaving ? '저장 중...' : '저장'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
};

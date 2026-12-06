import React, { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { BOOTSTRAP_ADMIN_EMAIL, type AdminUserRecord } from '../types/audit';
import { addDelegatedAdmin, removeDelegatedAdmin } from '../lib/auditService';
import type { AdminConfirmRequest } from './AdminFilesTab';

interface AdminDelegationTabProps {
  currentUserUid: string;
  admins: AdminUserRecord[];
  onRequestConfirm: (request: AdminConfirmRequest) => void;
  onStatusBanner: (message: string) => void;
  onAdminUpserted: (uid: string, label: string, grantedBy: string) => void;
  onAdminRemoved: (uid: string) => void;
}

export const AdminDelegationTab: React.FC<AdminDelegationTabProps> = ({
  currentUserUid,
  admins,
  onRequestConfirm,
  onStatusBanner,
  onAdminUpserted,
  onAdminRemoved,
}) => {
  const [newAdminUid, setNewAdminUid] = useState('');
  const [newAdminLabel, setNewAdminLabel] = useState('');
  const [adminActionError, setAdminActionError] = useState<string | null>(null);

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminActionError(null);
    const trimmedUid = newAdminUid.trim();
    const cleanLabel = (newAdminLabel || '담당 관리자').trim().slice(0, 120) || '담당 관리자';
    try {
      const outcome = await addDelegatedAdmin({
        targetUid: trimmedUid,
        label: cleanLabel,
        grantedByUid: currentUserUid,
      });
      onAdminUpserted(trimmedUid, cleanLabel, currentUserUid);
      setNewAdminUid('');
      setNewAdminLabel('');
      onStatusBanner(
        outcome === 'updated'
          ? '이미 등록된 보조 관리자의 담당자 정보가 수정되었습니다.'
          : '관리자 권한이 추가되었습니다.'
      );
    } catch (err) {
      setAdminActionError(
        err instanceof Error ? err.message : '관리자 추가 중 오류가 발생했습니다.'
      );
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form
        onSubmit={handleAddAdmin}
        className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
      >
        <div className="flex items-center gap-2 font-semibold text-slate-900">
          <UserPlus className="w-4 h-4 text-blue-900" />
          <h2>보조 관리자 추가</h2>
        </div>
        <p className="text-xs text-slate-600 leading-relaxed">
          관리자 화면에 로그인한 사용자의 Firebase UID를 등록하면 HWPX 파일 업로드 및 사례 관리 권한을 부여할 수 있습니다.
        </p>
        {adminActionError && (
          <div className="p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg">
            {adminActionError}
          </div>
        )}
        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700">대상 사용자 UID</span>
          <input
            type="text"
            required
            value={newAdminUid}
            onChange={(e) => setNewAdminUid(e.target.value)}
            placeholder="예: a1B2c3D4e5F6..."
            className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700">담당자 이름 / 부서</span>
          <input
            type="text"
            required
            value={newAdminLabel}
            onChange={(e) => setNewAdminLabel(e.target.value)}
            placeholder="예: 감사실 홍길동 주무관"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </label>
        <button
          type="submit"
          className="w-full px-4 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg hover:bg-blue-800 transition-colors"
        >
          관리자 권한 부여
        </button>
      </form>

      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">등록된 관리자 목록</h2>
        </div>
        <div className="divide-y divide-slate-200 text-sm">
          <div className="px-6 py-4 flex items-center justify-between gap-4 bg-slate-50/70">
            <div>
              <div className="font-semibold text-slate-900">최고 관리자 (기본 계정)</div>
              <div className="text-xs text-slate-500 mt-0.5">{BOOTSTRAP_ADMIN_EMAIL}</div>
            </div>
            <span className="px-2 py-0.5 text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded">
              고정 권한
            </span>
          </div>
          {admins.length === 0 ? (
            <div className="px-6 py-8 text-center text-xs text-slate-500">
              추가 등록된 보조 관리자가 없습니다.
            </div>
          ) : (
            admins.map((adm) => (
              <div
                key={adm.uid}
                className="px-6 py-4 flex items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <div className="font-medium text-slate-900">{adm.label}</div>
                  <div className="text-xs font-mono text-slate-500 truncate mt-0.5">
                    {adm.uid}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onRequestConfirm({
                      title: '관리자 권한 해제',
                      description: `'${adm.label}' 계정의 관리자 권한을 해제하시겠습니까?`,
                      onConfirm: async () => {
                        await removeDelegatedAdmin(adm.uid);
                        onAdminRemoved(adm.uid);
                        onStatusBanner('관리자 권한이 해제되었습니다.');
                      },
                    })
                  }
                  className="px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50 shrink-0"
                >
                  권한 해제
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

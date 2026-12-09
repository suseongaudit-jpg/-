import React, { useEffect } from 'react';
import {
  X,
  Search,
  SlidersHorizontal,
  Sparkles,
  Dices,
  HelpCircle,
} from 'lucide-react';

interface GuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const GuideModal: React.FC<GuideModalProps> = ({ isOpen, onClose }) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="guide-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[85vh] overflow-y-auto">
        <div className="sticky top-0 bg-white flex items-center justify-between px-6 py-4 border-b border-slate-200 z-10">
          <h2 id="guide-modal-title" className="text-lg font-semibold text-slate-900">
            수성구 감사사례 검색 웹앱 이용 안내
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
            aria-label="닫기"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6 text-sm text-slate-700 leading-relaxed">
          <section className="space-y-2">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <Search className="w-4 h-4 text-blue-900" />
              <h3>1. 키워드 통합 검색</h3>
            </div>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-600">
              <li>
                검색창에 키워드를 입력하고 <span className="font-medium text-slate-900">Enter</span> 키를 누르면 사례 제목, 관계법령 및 판단기준, 확인된 문제점, 소제목, 표, 주석, 해시태그(#)까지 한 번에 검색됩니다.
              </li>
              <li>
                공백으로 여러 단어를 함께 입력하면(예:{' '}
                <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">
                  수의계약 용역
                </code>
                ) 입력한 단어가 모두 포함된 사례를 찾아줍니다.
              </li>
              <li>
                <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">
                  2인견적
                </code>
                처럼 붙여 써도{' '}
                <span className="font-medium text-slate-900">‘2인 견적’</span>이 포함된 사례까지 띄어쓰기에 관계없이 검색되며, 일치한 부분은 노란 형광펜으로 강조 표시됩니다.
              </li>
            </ul>
          </section>

          <div className="border-t border-slate-100" />

          <section className="space-y-2">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <SlidersHorizontal className="w-4 h-4 text-blue-900" />
              <h3>2. 분류 필터·정렬 및 빠른 열람</h3>
            </div>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-600">
              <li>
                <span className="font-medium text-slate-800">실시간 분류 건수 반영:</span> 키워드 검색이나 연도·감사 사례별 필터를 적용하면 9개 감사 분류 탭(운영, 채용, 복무, 계약 등)에 해당 검색 결과 건수가 즉시 반영됩니다.
              </li>
              <li>
                <span className="font-medium text-slate-800">다양한 정렬 기준:</span> 기본값인{' '}
                <span className="font-medium text-slate-800">제목순</span>(제목 일치 수 우선 → 감사연도 최신순 → 가나다순) 외에{' '}
                <span className="font-medium text-slate-800">관련도·일련번호순</span>,{' '}
                <span className="font-medium text-slate-800">감사연도순</span>으로 정렬할 수 있으며, 즐겨찾기 메뉴에서는{' '}
                <span className="font-medium text-slate-800">최근 저장순</span> 정렬도 지원합니다.
              </li>
              <li>
                <span className="font-medium text-slate-800">화면 보기 편의 기능:</span>{' '}
                <span className="font-medium text-slate-800">제목만 보기 / 모두 펼치기</span>로 목록을 빠르게 훑어볼 수 있으며, 검색창 우측 상단의{' '}
                <span className="font-medium text-slate-800">초기화</span> 버튼으로 모든 검색 조건을 한 번에 되돌릴 수 있습니다. (페이지당 10건 표시)
              </li>
            </ul>
          </section>

          <div className="border-t border-slate-100" />

          <section className="space-y-2">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <Sparkles className="w-4 h-4 text-blue-900" />
              <h3>3. AI 핵심요약 및 즐겨찾기 활용</h3>
            </div>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-600">
              <li>
                <span className="font-medium text-slate-800">AI 핵심요약:</span> 각 감사사례 카드 상단의{' '}
                <span className="font-medium text-slate-800">AI 핵심요약</span> 버튼을 누르면 법령상 기준과 핵심 문제점을 1~2문장으로 간결하게 요약해 줍니다.
              </li>
              <li>
                <span className="font-medium text-slate-800">즐겨찾기 및 Google 동기화:</span> 자주 참고하는 사례는 카드의{' '}
                <span className="font-medium text-slate-800">즐겨찾기</span> 버튼으로 저장해 상단{' '}
                <span className="font-medium text-slate-800">즐겨찾기</span> 메뉴에서 따로 모아볼 수 있습니다. Google 로그인 시 브라우저에 임시 저장된 즐겨찾기도 계정에 합쳐져 다른 PC·기기에서 자동 동기화됩니다.
              </li>
              <li>
                <span className="font-medium text-slate-800">키워드 태그 바로 검색:</span> 카드 하단의{' '}
                <code className="font-mono text-xs bg-slate-100 px-1 rounded">#키워드</code> 태그를 클릭하면 해당 주제로 바로 재검색할 수 있습니다.
              </li>
            </ul>
          </section>

          <div className="border-t border-slate-100" />

          <section className="space-y-2">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <Dices className="w-4 h-4 text-blue-900" />
              <h3>4. 오늘의 감사 1분 카드 및 랜덤 뽑기</h3>
            </div>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-600">
              <li>
                <span className="font-medium text-slate-800">매일 1건 자동 추천:</span> 검색 조건이 비어 있는 첫 화면에서 매일 자동으로 선정되는{' '}
                <span className="font-medium text-slate-800">오늘의 감사 1분 카드</span>로 핵심 지적사항을 부담 없이 확인할 수 있습니다.
              </li>
              <li>
                <span className="font-medium text-slate-800">랜덤 감사사례 뽑기:</span>{' '}
                <span className="font-medium text-slate-800">다른 사례 뽑기</span> 버튼을 누르면 등록된 사례 중 새로운 사례를 무작위로 추천하며,{' '}
                <span className="font-medium text-slate-800">오늘 사례로</span> 버튼으로 돌아오거나 당일 살펴본 사례 건수를 함께 확인할 수 있습니다.
              </li>
              <li>
                <span className="font-medium text-slate-800">원문·분야·즐겨찾기 연동:</span> 카드에서 바로{' '}
                <span className="font-medium text-slate-800">사례 원문 보기</span>로 전체 내용을 열람하거나, 분야·해시태그(#) 클릭 및 즐겨찾기 추가를 할 수 있습니다.
              </li>
            </ul>
          </section>

          <div className="border-t border-slate-100" />

          <section className="space-y-2">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <HelpCircle className="w-4 h-4 text-blue-900" />
              <h3>5. 감사 퀴즈 (OX 미니 퀴즈)</h3>
            </div>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-600">
              <li>
                <span className="font-medium text-slate-800">O/X 판별 학습:</span> 상단{' '}
                <span className="font-medium text-slate-800">감사 퀴즈</span> 메뉴에서 저장된 감사사례 OX 퀴즈를{' '}
                <span className="font-medium text-slate-800">O (맞다) / X (틀리다)</span> 방식으로 풀며 실무 기준을 빠르게 점검할 수 있습니다.
              </li>
              <li>
                <span className="font-medium text-slate-800">랜덤 1문제 및 맞춤 라운드:</span>{' '}
                <span className="font-medium text-slate-800">오늘의 1문제 바로 풀기</span>를 누르면 저장된 사례 OX 퀴즈 중 1문제를 무작위로 바로 풀 수 있으며, 라운드 설정에서 문항 수(1·3·5·10문제)와 분야를 고르면 안 푼 문제부터 우선 출제됩니다. (단축키:{' '}
                <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">O</code>·
                <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">X</code> 또는{' '}
                <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">1</code>·
                <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">2</code> 선택,{' '}
                <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">Enter</code> 다음)
              </li>
              <li>
                <span className="font-medium text-slate-800">즉시 해설 및 기록·배지 동기화:</span> 풀이 직후 해설·원문 사례 확인 및 관련 사례 검색이 가능하며, 연속 정답·최고 연속 기록·누적 정답률·오늘 풀이·학습 배지는 브라우저에 자동 저장되고 Google 로그인 시 다른 PC·기기에서도 자동 동기화됩니다.
              </li>
            </ul>
          </section>
        </div>

        <div className="sticky bottom-0 flex justify-end px-6 py-4 border-t border-slate-200 bg-slate-50 rounded-b-xl">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-900 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer"
          >
            확인
          </button>
        </div>
      </div>
    </div>
  );
};

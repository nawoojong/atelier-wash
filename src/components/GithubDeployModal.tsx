import React from 'react';
import { CheckCircle2, X } from 'lucide-react';

interface GithubDeployModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const GithubDeployModal: React.FC<GithubDeployModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="GitHub Pages 배포 안내"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3.5">
          <span className="text-sm font-semibold text-zinc-900">GitHub Pages 웹 앱 배포 방법</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col gap-4 p-5 text-xs leading-relaxed text-zinc-700">
          <div className="flex items-start gap-2.5 rounded-xl border border-zinc-200 bg-[#F4F5F7] p-3">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#1D4ED8]" />
            <p>
              이 프로젝트는 서버나 API 키가 필요 없는 <strong>100% 순수 프론트엔드</strong> 구조이며,
              GitHub Pages 서브경로 호환 설정과 자동 배포 워크플로가 이미 포함되어 있습니다.
            </p>
          </div>

          <ol className="flex flex-col gap-3 pl-1">
            <li>
              <p className="font-semibold text-zinc-900">1. GitHub 새 저장소(Repository) 생성 및 업로드</p>
              <p className="mt-0.5 text-zinc-600">
                현재 프로젝트 코드를 GitHub 저장소의 <code className="rounded bg-zinc-100 px-1 py-0.5 font-mono">main</code> 브랜치에 푸시하세요.
              </p>
            </li>
            <li>
              <p className="font-semibold text-zinc-900">2. GitHub Pages 소스 설정</p>
              <p className="mt-0.5 text-zinc-600">
                GitHub 저장소 상단의 <strong>Settings → Pages → Build and deployment</strong>에서 Source를{' '}
                <strong>GitHub Actions</strong>로 선택합니다.
              </p>
            </li>
            <li>
              <p className="font-semibold text-zinc-900">3. 자동 빌드 및 웹 앱 접속</p>
              <p className="mt-0.5 text-zinc-600">
                포함된 배포 워크플로가 자동으로 <code className="rounded bg-zinc-100 px-1 py-0.5 font-mono">npm run build</code>를 실행하여{' '}
                <code className="rounded bg-zinc-100 px-1 py-0.5 font-mono">https://아이디.github.io/저장소명/</code> 주소로 즉시 게시합니다.
              </p>
            </li>
          </ol>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-[#111827] px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800"
            >
              확인
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#1D4ED8]/30 bg-[#1D4ED8]/8 px-2.5 py-1.5 text-xs font-medium text-[#1D4ED8] transition-colors hover:bg-[#1D4ED8]/14 whitespace-nowrap shrink-0"
      >
        <Download className="h-3.5 w-3.5" />
        <span>앱 설치</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 whitespace-nowrap shrink-0"
        >
          <Smartphone className="h-3.5 w-3.5" />
          <span>홈 화면 추가</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            aria-label="iOS 앱 설치 안내"
          >
            <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <img
                    src="./apple-touch-icon.png"
                    alt="Atelier Wash 앱 아이콘"
                    className="h-12 w-12 rounded-xl border border-zinc-200 object-cover"
                  />
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-900">
                      홈 화면에 Atelier Wash 추가
                    </h3>
                    <p className="text-[11px] text-zinc-500">오프라인 야외 스케치 앱으로 사용</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="닫기"
                  className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 flex flex-col gap-2 text-xs leading-relaxed text-zinc-700">
                <p>
                  1. Safari 하단 또는 상단의{' '}
                  <span className="inline-flex items-center gap-1 font-semibold text-[#1D4ED8]">
                    <Share className="h-3.5 w-3.5" /> 공유
                  </span>{' '}
                  버튼을 누릅니다.
                </p>
                <p>
                  2. 메뉴를 아래로 내려 <strong>홈 화면에 추가</strong>를 선택하면 앱처럼 바로 실행할 수 있습니다.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-xl bg-[#111827] py-2.5 text-xs font-medium text-white hover:bg-zinc-800"
              >
                확인
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

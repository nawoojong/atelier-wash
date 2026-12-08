import React, { useEffect, useRef, useState } from 'react';
import { Camera, Grid3X3, RefreshCw, Upload, X } from 'lucide-react';

interface CameraModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCaptureCanvas: (canvas: HTMLCanvasElement) => void;
  onSelectFallbackFile: (file: File) => void;
}

export const CameraModal: React.FC<CameraModalProps> = ({
  isOpen,
  onClose,
  onCaptureCanvas,
  onSelectFallbackFile,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fallbackInputRef = useRef<HTMLInputElement | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [showThirds, setShowThirds] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false);

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setIsReady(false);
  };

  useEffect(() => {
    if (!isOpen) {
      stopStream();
      return;
    }

    let cancelled = false;
    setErrorMsg(null);

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setErrorMsg('이 브라우저에서는 실시간 카메라 스트림을 지원하지 않습니다. 아래 버튼으로 기기 카메라를 실행하세요.');
        return;
      }

      try {
        stopStream();
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1600 },
            height: { ideal: 1200 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setIsReady(true);
        }
      } catch {
        if (!cancelled) {
          setErrorMsg(
            '카메라 접근 권한이 거부되었거나 연결된 카메라가 없습니다. 기기 카메라 앱 또는 파일 선택을 이용해 주세요.'
          );
        }
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [isOpen, facingMode]);

  if (!isOpen) return null;

  const handleShutter = () => {
    const video = videoRef.current;
    if (!video || !isReady) return;
    const w = video.videoWidth || 1280;
    const h = video.videoHeight || 960;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    onCaptureCanvas(canvas);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="카메라 촬영"
    >
      <div className="flex w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
          <span className="text-sm font-semibold text-zinc-900">현장 스케치 카메라 촬영</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative flex aspect-[4/3] w-full items-center justify-center bg-zinc-950">
          {errorMsg ? (
            <div className="flex max-w-sm flex-col items-center gap-4 px-6 text-center text-white">
              <Camera className="h-10 w-10 text-zinc-400" />
              <p className="text-xs leading-relaxed text-zinc-300">{errorMsg}</p>
              <button
                type="button"
                onClick={() => fallbackInputRef.current?.click()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#1D4ED8] px-4 py-2.5 text-xs font-medium text-white hover:bg-[#1E40AF]"
              >
                <Upload className="h-4 w-4" />
                <span>기기 카메라 / 사진 선택</span>
              </button>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                className="h-full w-full object-cover"
              />
              {showThirds && (
                <svg
                  className="pointer-events-none absolute inset-0 h-full w-full"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                >
                  <line x1="33.33" y1="0" x2="33.33" y2="100" stroke="rgba(255,255,255,0.45)" strokeWidth="0.4" vectorEffect="non-scaling-stroke" />
                  <line x1="66.67" y1="0" x2="66.67" y2="100" stroke="rgba(255,255,255,0.45)" strokeWidth="0.4" vectorEffect="non-scaling-stroke" />
                  <line x1="0" y1="33.33" x2="100" y2="33.33" stroke="rgba(255,255,255,0.45)" strokeWidth="0.4" vectorEffect="non-scaling-stroke" />
                  <line x1="0" y1="66.67" x2="100" y2="66.67" stroke="rgba(255,255,255,0.45)" strokeWidth="0.4" vectorEffect="non-scaling-stroke" />
                </svg>
              )}
            </>
          )}
        </div>

        <input
          ref={fallbackInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) {
              onSelectFallbackFile(f);
              onClose();
            }
          }}
        />

        <div className="flex items-center justify-between gap-3 border-t border-zinc-200 bg-zinc-50 px-4 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowThirds((v) => !v)}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                showThirds
                  ? 'border-[#1D4ED8] bg-[#1D4ED8]/8 text-[#1D4ED8]'
                  : 'border-zinc-200 bg-white text-zinc-700'
              }`}
            >
              <Grid3X3 className="h-3.5 w-3.5" />
              <span>삼분할 선</span>
            </button>
            <button
              type="button"
              onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>카메라 전환</span>
            </button>
          </div>

          <button
            type="button"
            disabled={!isReady}
            onClick={handleShutter}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#1D4ED8] px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-40"
          >
            <Camera className="h-4 w-4" />
            <span>촬영 및 변환</span>
          </button>
        </div>
      </div>
    </div>
  );
};

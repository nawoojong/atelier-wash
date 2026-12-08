import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  Crosshair,
  Grid3X3,
  ImagePlus,
  Layers,
  MoveHorizontal,
  Pipette,
} from 'lucide-react';
import { SAMPLE_SCENES } from '../data/pigments';
import {
  GridOverlayMode,
  SampleScene,
  SizeMetrics,
  StudioViewMode,
  WatercolorSettings,
} from '../types/studio';
import { PipelineOutputs } from '../utils/watercolorEngine';
import { PWAInstallButton } from './PWAInstallButton';

interface CanvasViewportProps {
  sourceImageData: ImageData | null;
  outputs: PipelineOutputs | null;
  isProcessing: boolean;
  isHighResReady: boolean;
  viewMode: StudioViewMode;
  onChangeViewMode: (mode: StudioViewMode) => void;
  activeStepIndex: number;
  onChangeStepIndex: (idx: number) => void;
  gridMode: GridOverlayMode;
  onChangeGridMode: (mode: GridOverlayMode) => void;
  cmGridStepCm: 1 | 2 | 5;
  onChangeCmGridStep: (step: 1 | 2 | 5) => void;
  gridDark: boolean;
  onToggleGridColor: () => void;
  settings: WatercolorSettings;
  sizeMetrics: SizeMetrics | null;
  activePigmentCount: number;
  eyedropperPoint: { x: number; y: number } | null;
  onPickColor: (normX: number, normY: number, rgb: [number, number, number]) => void;
  onOpenCamera: () => void;
  onUploadFile: (file: File) => void;
  onSelectSample: (scene: SampleScene) => void;
  activeSampleId: string | null;
}

const VIEW_TABS: Array<{ id: StudioViewMode; label: string }> = [
  { id: 'watercolor', label: '수채화 변환' },
  { id: 'compare', label: '원본 비교' },
  { id: 'value', label: '명암 밸류' },
  { id: 'sketch', label: '밑그림 선화' },
  { id: 'steps', label: '채색 순서' },
];

const GRID_OPTIONS: Array<{ id: GridOverlayMode; label: string }> = [
  { id: 'none', label: '격자 없음' },
  { id: 'thirds', label: '삼분할 구도' },
  { id: 'golden', label: '황금비 구도' },
  { id: 'grid3', label: '3×3 등분' },
  { id: 'grid4', label: '4×4 등분' },
  { id: 'cm', label: '실측 cm 격자' },
];

export const CanvasViewport: React.FC<CanvasViewportProps> = ({
  sourceImageData,
  outputs,
  isProcessing,
  isHighResReady,
  viewMode,
  onChangeViewMode,
  activeStepIndex,
  onChangeStepIndex,
  gridMode,
  onChangeGridMode,
  cmGridStepCm,
  onChangeCmGridStep,
  gridDark,
  onToggleGridColor,
  settings,
  sizeMetrics,
  activePigmentCount,
  eyedropperPoint,
  onPickColor,
  onOpenCamera,
  onUploadFile,
  onSelectSample,
  activeSampleId,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [compareSplit, setCompareSplit] = useState<number>(50);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const [isSampleMenuOpen, setIsSampleMenuOpen] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  const activeFrame = outputs?.adjustedSourceData ?? sourceImageData;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !activeFrame) return;

    const { width, height } = activeFrame;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!outputs) {
      ctx.putImageData(activeFrame, 0, 0);
      return;
    }

    if (viewMode === 'watercolor') {
      ctx.putImageData(outputs.watercolorData, 0, 0);
    } else if (viewMode === 'value') {
      ctx.putImageData(outputs.valueData, 0, 0);
    } else if (viewMode === 'sketch') {
      ctx.putImageData(outputs.sketchData, 0, 0);
    } else if (viewMode === 'steps') {
      const mask = outputs.stepMasks[activeStepIndex] ?? outputs.watercolorData;
      ctx.putImageData(mask, 0, 0);
    } else if (viewMode === 'compare') {
      const splitX = Math.round((compareSplit / 100) * width);
      ctx.putImageData(outputs.watercolorData, 0, 0);

      const tempCanvas = document.createElement('canvas');
      tempCanvas.width = width;
      tempCanvas.height = height;
      const tctx = tempCanvas.getContext('2d');
      if (tctx) {
        tctx.putImageData(outputs.adjustedSourceData, 0, 0);
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, splitX, height);
        ctx.clip();
        ctx.drawImage(tempCanvas, 0, 0);
        ctx.restore();
      }
    }
  }, [activeFrame, outputs, viewMode, activeStepIndex, compareSplit]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

    if (viewMode === 'compare') {
      setIsDraggingSplit(true);
      setCompareSplit(Math.round(normX * 100));
      return;
    }

    const targetData =
      viewMode === 'steps' && outputs
        ? outputs.stepMasks[activeStepIndex]
        : outputs?.watercolorData ?? activeFrame;

    if (!targetData) return;
    const px = Math.min(targetData.width - 1, Math.floor(normX * targetData.width));
    const py = Math.min(targetData.height - 1, Math.floor(normY * targetData.height));
    const idx = (py * targetData.width + px) * 4;
    onPickColor(normX, normY, [
      targetData.data[idx],
      targetData.data[idx + 1],
      targetData.data[idx + 2],
    ]);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDraggingSplit || viewMode !== 'compare') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setCompareSplit(Math.round(normX * 100));
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      onUploadFile(file);
    }
  };

  const renderGridSvg = () => {
    if (gridMode === 'none') return null;
    const strokeColor = gridDark ? 'rgba(17, 24, 39, 0.55)' : 'rgba(255, 255, 255, 0.72)';
    const subStroke = gridDark ? 'rgba(17, 24, 39, 0.28)' : 'rgba(255, 255, 255, 0.4)';

    if (gridMode === 'thirds') {
      return (
        <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
          <line x1="33.33" y1="0" x2="33.33" y2="100" stroke={strokeColor} strokeWidth="0.4" vectorEffect="non-scaling-stroke" />
          <line x1="66.67" y1="0" x2="66.67" y2="100" stroke={strokeColor} strokeWidth="0.4" vectorEffect="non-scaling-stroke" />
          <line x1="0" y1="33.33" x2="100" y2="33.33" stroke={strokeColor} strokeWidth="0.4" vectorEffect="non-scaling-stroke" />
          <line x1="0" y1="66.67" x2="100" y2="66.67" stroke={strokeColor} strokeWidth="0.4" vectorEffect="non-scaling-stroke" />
        </svg>
      );
    }

    if (gridMode === 'golden') {
      return (
        <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
          <line x1="38.2" y1="0" x2="38.2" y2="100" stroke={strokeColor} strokeWidth="0.4" vectorEffect="non-scaling-stroke" />
          <line x1="61.8" y1="0" x2="61.8" y2="100" stroke={strokeColor} strokeWidth="0.4" vectorEffect="non-scaling-stroke" />
          <line x1="0" y1="38.2" x2="100" y2="38.2" stroke={strokeColor} strokeWidth="0.4" vectorEffect="non-scaling-stroke" />
          <line x1="0" y1="61.8" x2="100" y2="61.8" stroke={strokeColor} strokeWidth="0.4" vectorEffect="non-scaling-stroke" />
          <line x1="0" y1="0" x2="100" y2="100" stroke={subStroke} strokeWidth="0.3" strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
          <line x1="100" y1="0" x2="0" y2="100" stroke={subStroke} strokeWidth="0.3" strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
        </svg>
      );
    }

    if (gridMode === 'grid3' || gridMode === 'grid4') {
      const divs = gridMode === 'grid3' ? 3 : 4;
      const lines = [];
      for (let i = 1; i < divs; i++) {
        const pos = (i / divs) * 100;
        lines.push(
          <line key={`v-${i}`} x1={pos} y1="0" x2={pos} y2="100" stroke={strokeColor} strokeWidth="0.4" vectorEffect="non-scaling-stroke" />,
          <line key={`h-${i}`} x1="0" y1={pos} x2="100" y2={pos} stroke={strokeColor} strokeWidth="0.4" vectorEffect="non-scaling-stroke" />
        );
      }
      return (
        <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
          {lines}
        </svg>
      );
    }

    const wCm = Math.max(5, settings.paperWidthCm);
    const hCm = Math.max(5, settings.paperHeightCm);
    const stepCm = cmGridStepCm;
    const lines = [];

    for (let x = stepCm; x < wCm; x += stepCm) {
      const pct = (x / wCm) * 100;
      lines.push(
        <line key={`cmx-${x}`} x1={pct} y1="0" x2={pct} y2="100" stroke={strokeColor} strokeWidth="0.35" vectorEffect="non-scaling-stroke" />
      );
    }
    for (let y = stepCm; y < hCm; y += stepCm) {
      const pct = (y / hCm) * 100;
      lines.push(
        <line key={`cmy-${y}`} x1="0" y1={pct} x2="100" y2={pct} stroke={strokeColor} strokeWidth="0.35" vectorEffect="non-scaling-stroke" />
      );
    }

    return (
      <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
        {lines}
      </svg>
    );
  };

  return (
    <section className="flex flex-col gap-3">
      {/* Top Studio Bar: Photo Inputs + Grid Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenCamera}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1E40AF] whitespace-nowrap shrink-0"
          >
            <Camera className="h-3.5 w-3.5" />
            <span>카메라 촬영</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 whitespace-nowrap shrink-0"
          >
            <ImagePlus className="h-3.5 w-3.5" />
            <span>사진 불러오기</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onUploadFile(file);
              e.target.value = '';
            }}
          />

          <div className="relative">
            <button
              type="button"
              onClick={() => setIsSampleMenuOpen((v) => !v)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 whitespace-nowrap shrink-0"
            >
              <span>샘플 사진</span>
              <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
            </button>

            {isSampleMenuOpen && (
              <div className="absolute left-0 top-full z-30 mt-1.5 w-72 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-lg">
                {SAMPLE_SCENES.map((scene) => (
                  <button
                    key={scene.id}
                    type="button"
                    onClick={() => {
                      onSelectSample(scene);
                      setIsSampleMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-lg p-2 text-left transition-colors ${
                      activeSampleId === scene.id
                        ? 'bg-[#1D4ED8]/8 text-[#1D4ED8]'
                        : 'hover:bg-zinc-50 text-zinc-800'
                    }`}
                  >
                    <img
                      src={scene.src}
                      alt={scene.titleKo}
                      referrerPolicy="no-referrer"
                      className="h-11 w-14 rounded-md object-cover shrink-0 border border-zinc-200"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold">{scene.titleKo}</p>
                      <p className="truncate text-[11px] text-zinc-500">{scene.categoryKo}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Grid & CM Interval Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5">
            <Grid3X3 className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
            <select
              aria-label="구도 격자 선택"
              value={gridMode}
              onChange={(e) => onChangeGridMode(e.target.value as GridOverlayMode)}
              className="bg-transparent text-xs font-medium text-zinc-700 outline-none cursor-pointer"
            >
              {GRID_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {gridMode === 'cm' && (
            <div className="flex items-center rounded-lg border border-zinc-200 bg-zinc-50 p-0.5">
              {([1, 2, 5] as const).map((step) => (
                <button
                  key={step}
                  type="button"
                  onClick={() => onChangeCmGridStep(step)}
                  className={`rounded-md px-2 py-1 font-mono text-[11px] font-medium tabular-nums transition-colors ${
                    cmGridStepCm === step
                      ? 'bg-white text-[#1D4ED8] shadow-xs'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {step}cm
                </button>
              ))}
            </div>
          )}

          {gridMode !== 'none' && (
            <button
              type="button"
              onClick={onToggleGridColor}
              title="격자 선 색상 전환"
              className="min-h-[34px] rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 whitespace-nowrap shrink-0"
            >
              {gridDark ? '어두운 선' : '밝은 선'}
            </button>
          )}

          <PWAInstallButton />
        </div>
      </div>

      {/* View Mode Segmented Switcher */}
      <div className="flex items-center justify-between gap-2 overflow-x-auto rounded-xl bg-zinc-100 p-1">
        <div className="flex items-center gap-1">
          {VIEW_TABS.map((tab) => {
            const active = viewMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeViewMode(tab.id)}
                className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-[#111827] shadow-sm'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="hidden sm:flex items-center gap-1.5 pr-2 text-xs text-zinc-500 whitespace-nowrap shrink-0">
          {viewMode === 'compare' ? (
            <>
              <MoveHorizontal className="h-3.5 w-3.5" />
              <span>좌우로 드래그해 비교</span>
            </>
          ) : (
            <>
              <Pipette className="h-3.5 w-3.5" />
              <span>캔버스를 클릭해 조색 확인</span>
            </>
          )}
        </div>
      </div>

      {/* Main Artwork Frame */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
        className={`relative flex min-h-[300px] sm:min-h-[460px] items-center justify-center overflow-hidden rounded-2xl border bg-[#F4F5F7] p-3 sm:p-6 transition-colors ${
          isDragOver ? 'border-[#1D4ED8] bg-[#1D4ED8]/5' : 'border-zinc-200'
        }`}
      >
        {activeFrame ? (
          <div className="relative inline-block max-w-full leading-none shadow-sm">
            <canvas
              ref={canvasRef}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={() => setIsDraggingSplit(false)}
              onPointerLeave={() => setIsDraggingSplit(false)}
              style={{
                aspectRatio: `${activeFrame.width} / ${activeFrame.height}`,
              }}
              className={`block h-auto w-auto max-h-[62vh] max-w-full rounded-sm border border-zinc-300/80 bg-white select-none ${
                viewMode === 'compare' ? 'cursor-ew-resize' : 'cursor-crosshair'
              }`}
            />

            {renderGridSvg()}

            {viewMode === 'compare' && (
              <div
                className="pointer-events-none absolute top-0 bottom-0 z-10 w-0.5 bg-white shadow-[0_0_6px_rgba(0,0,0,0.45)]"
                style={{ left: `${compareSplit}%` }}
              >
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-800 shadow-md">
                  <MoveHorizontal className="h-4 w-4" />
                </div>
                <span className="absolute top-2 right-2 rounded bg-black/65 px-2 py-0.5 text-[11px] font-medium text-white whitespace-nowrap">
                  원본
                </span>
                <span className="absolute top-2 left-2 rounded bg-[#1D4ED8]/85 px-2 py-0.5 text-[11px] font-medium text-white whitespace-nowrap">
                  수채화
                </span>
              </div>
            )}

            {eyedropperPoint && viewMode !== 'compare' && (
              <div
                className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2"
                style={{
                  left: `${eyedropperPoint.x * 100}%`,
                  top: `${eyedropperPoint.y * 100}%`,
                }}
              >
                <Crosshair className="h-6 w-6 text-[#1D4ED8] drop-shadow-[0_1px_2px_rgba(255,255,255,0.95)]" />
              </div>
            )}

            {gridMode === 'cm' && (
              <div className="pointer-events-none absolute bottom-2 right-2 rounded bg-black/70 px-2 py-0.5 font-mono text-[11px] text-white tabular-nums">
                {settings.paperWidthCm.toFixed(1)} × {settings.paperHeightCm.toFixed(1)} cm ({cmGridStepCm}cm 간격)
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
            <Layers className="h-8 w-8 text-zinc-400" />
            <p className="text-sm font-medium text-zinc-700">
              사진을 찍거나 끌어다 놓으면 수채화 작업대가 시작됩니다.
            </p>
          </div>
        )}

        {isProcessing && (
          <div className="pointer-events-none absolute top-3 right-3 rounded-lg border border-zinc-200 bg-white/95 px-3 py-1.5 text-xs font-medium text-zinc-700 shadow-sm">
            {isHighResReady ? '고해상도 렌더링 중...' : '수채화 변환 중...'}
          </div>
        )}
      </div>

      {viewMode === 'steps' && outputs && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {outputs.washSteps.map((step, idx) => {
            const active = activeStepIndex === idx;
            return (
              <button
                key={step.stepNumber}
                type="button"
                onClick={() => onChangeStepIndex(idx)}
                className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition-colors ${
                  active
                    ? 'border-[#1D4ED8] bg-[#1D4ED8]/5 text-[#111827]'
                    : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
                }`}
              >
                <span className={`text-xs font-semibold ${active ? 'text-[#1D4ED8]' : 'text-zinc-900'}`}>
                  {step.stepNumber}단계 · 면적 {step.coveragePercent}%
                </span>
                <span className="mt-0.5 text-[11px] text-zinc-500 line-clamp-1">
                  {step.paperConditionKo}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Unboxed Metadata Bar below canvas */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 text-xs text-zinc-500 tabular-nums">
        <div className="flex flex-wrap items-center gap-2">
          <span>
            화지 {settings.paperWidthCm.toFixed(1)} × {settings.paperHeightCm.toFixed(1)} cm
          </span>
          <span aria-hidden="true">·</span>
          <span>주력 붓 {settings.brushTipMm}mm</span>
          <span aria-hidden="true">·</span>
          <span>활성 물감 {activePigmentCount}색</span>
          {sizeMetrics && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-zinc-700 font-medium">{sizeMetrics.simplificationLabelKo}</span>
            </>
          )}
        </div>
        <span className="text-[11px] text-zinc-400">
          {activeFrame ? `${activeFrame.width}×${activeFrame.height}px` : ''} · 로컬 Web Worker 연산
        </span>
      </div>
    </section>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import {
  Eye,
  Grid3X3,
  Hand,
  ImagePlus,
  Info,
  Layers,
  MoveHorizontal,
  Pipette,
  RotateCcw,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { PAPER_SIZE_PRESETS } from '../data/pigments';
import {
  CanvasViewMode,
  GridOverlayMode,
  PinnedColorSample,
} from '../types/studio';
import { HydratedAnalysisOutputs } from '../workers/analysis.worker';
import { PWAInstallButton } from './PWAInstallButton';

interface CanvasViewportProps {
  sourceImageData: ImageData | null;
  outputs: HydratedAnalysisOutputs | null;
  isProcessing: boolean;
  viewMode: CanvasViewMode;
  onChangeViewMode: (mode: CanvasViewMode) => void;
  notanColorMode: 'grayscale' | 'color';
  onChangeNotanColorMode: (mode: 'grayscale' | 'color') => void;
  activePaletteLabel: string;
  activePigmentCount: number;
  // Compare & Quick Wash Preview
  isHoldingOriginal: boolean;
  onSetHoldingOriginal: (holding: boolean) => void;
  quickWashPreviewEnabled: boolean;
  onToggleQuickWashPreview: () => void;
  // Eyedropper & Pins
  isEyedropperEnabled: boolean;
  onToggleEyedropper: () => void;
  isPickingPaperWhite: boolean;
  pinnedSamples: PinnedColorSample[];
  selectedPinId: string | null;
  onHoverColor: (normX: number, normY: number) => void;
  onHoverLeave: () => void;
  onPinColor: (normX: number, normY: number) => void;
  onSelectPin: (id: string) => void;
  onPickPaperWhite: (normX: number, normY: number) => void;
  // Composition Grid & Paper Dimensions
  gridMode: GridOverlayMode;
  onChangeGridMode: (mode: GridOverlayMode) => void;
  paperPresetId: string;
  paperWidthCm: number;
  paperHeightCm: number;
  onSelectPaperPreset: (id: string) => void;
  cmGridStepCm: 1 | 2 | 5;
  onChangeCmGridStep: (step: 1 | 2 | 5) => void;
  gridDark: boolean;
  onToggleGridColor: () => void;
  // Ingest
  onUploadFile: (file: File) => void;
  compactMobileDock?: boolean;
}

const PRIMARY_TABS: Array<{ id: CanvasViewMode; label: string }> = [
  { id: 'limited', label: '제한 팔레트' },
  { id: 'original', label: '원본' },
  { id: 'compare', label: '원본 비교' },
  { id: 'gamut', label: '색역 경고' },
  { id: 'grayscale', label: '연속 흑백' },
  { id: 'notan3', label: '3단 계조' },
  { id: 'notan5', label: '5단 계조' },
];

const WASH_STAGE_TABS: Array<{ id: CanvasViewMode; label: string }> = [
  { id: 'wash1', label: '1. 여백(루비리스)' },
  { id: 'wash2', label: '2. 1차 초벌(Tea)' },
  { id: 'wash3', label: '3. 2차 중벌(Milk)' },
  { id: 'wash4', label: '4. 3차 암부(Cream)' },
];

const GRID_OPTIONS: Array<{ id: GridOverlayMode; label: string }> = [
  { id: 'none', label: '격자 없음' },
  { id: 'thirds', label: '삼분할 구도' },
  { id: 'golden', label: '황금비 구도' },
  { id: 'grid3', label: '3×3 등분' },
  { id: 'grid4', label: '4×4 등분' },
  { id: 'cm', label: '실측 cm 격자' },
];

const VIEW_MODE_LABELS: Record<CanvasViewMode, string> = {
  limited: '제한 팔레트 시뮬레이션',
  original: '원본 이미지',
  compare: '원본 ↔ 제한 팔레트 비교',
  gamut: '색역 외 경고 히트맵',
  grayscale: '연속 흑백 (Oklab L)',
  notan3: '3단계 계조 맵',
  notan5: '5단계 계조 맵',
  wash1: '1단계 · 종이 여백(루비리스)',
  wash2: '2단계 · 1차 초벌 워시(Tea)',
  wash3: '3단계 · 2차 중벌(Milk)',
  wash4: '4단계 · 3차 암부 악센트(Cream)',
};

export const CanvasViewport: React.FC<CanvasViewportProps> = ({
  sourceImageData,
  outputs,
  isProcessing,
  viewMode,
  onChangeViewMode,
  notanColorMode,
  onChangeNotanColorMode,
  activePaletteLabel,
  activePigmentCount,
  isHoldingOriginal,
  onSetHoldingOriginal,
  quickWashPreviewEnabled,
  onToggleQuickWashPreview,
  isEyedropperEnabled,
  onToggleEyedropper,
  isPickingPaperWhite,
  pinnedSamples,
  selectedPinId,
  onHoverColor,
  onHoverLeave,
  onPinColor,
  onSelectPin,
  onPickPaperWhite,
  gridMode,
  onChangeGridMode,
  paperPresetId,
  paperWidthCm,
  paperHeightCm,
  onSelectPaperPreset,
  cmGridStepCm,
  onChangeCmGridStep,
  gridDark,
  onToggleGridColor,
  onUploadFile,
  compactMobileDock = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const hoverRafRef = useRef<number | null>(null);

  const [compareSplit, setCompareSplit] = useState<number>(50);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanToolActive, setIsPanToolActive] = useState(false);
  const [isDraggingPan, setIsDraggingPan] = useState(false);
  const panStartRef = useRef<{ clientX: number; clientY: number; origX: number; origY: number } | null>(
    null
  );

  const activeFrame = outputs?.workingSourceData ?? sourceImageData;

  useEffect(() => {
    if (zoom <= 1) {
      setPan({ x: 0, y: 0 });
      setIsPanToolActive(false);
    }
  }, [zoom]);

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

    if (!outputs || isHoldingOriginal || viewMode === 'original') {
      ctx.putImageData(sourceImageData ?? activeFrame, 0, 0);
      return;
    }

    if (viewMode === 'limited') {
      ctx.putImageData(outputs.limitedPaletteData, 0, 0);
    } else if (viewMode === 'gamut') {
      ctx.putImageData(outputs.gamutWarningData, 0, 0);
    } else if (viewMode === 'grayscale') {
      ctx.putImageData(outputs.grayscaleData, 0, 0);
    } else if (viewMode === 'notan3') {
      ctx.putImageData(
        notanColorMode === 'color' ? outputs.notan3ColorData : outputs.notan3Data,
        0,
        0
      );
    } else if (viewMode === 'notan5') {
      ctx.putImageData(
        notanColorMode === 'color' ? outputs.notan5ColorData : outputs.notan5Data,
        0,
        0
      );
    } else if (viewMode === 'wash1') {
      ctx.putImageData(outputs.wash1Data, 0, 0);
    } else if (viewMode === 'wash2') {
      ctx.putImageData(outputs.wash2Data, 0, 0);
    } else if (viewMode === 'wash3') {
      ctx.putImageData(outputs.wash3Data, 0, 0);
    } else if (viewMode === 'wash4') {
      ctx.putImageData(outputs.wash4Data, 0, 0);
    } else if (viewMode === 'compare') {
      const splitX = Math.round((compareSplit / 100) * width);
      ctx.putImageData(outputs.limitedPaletteData, 0, 0);

      const tempCanvas = document.createElement('canvas');
      tempCanvas.width = width;
      tempCanvas.height = height;
      const tctx = tempCanvas.getContext('2d');
      if (tctx) {
        tctx.putImageData(outputs.workingSourceData, 0, 0);
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, splitX, height);
        ctx.clip();
        ctx.drawImage(tempCanvas, 0, 0);
        ctx.restore();
      }
    }
  }, [
    activeFrame,
    sourceImageData,
    outputs,
    viewMode,
    notanColorMode,
    compareSplit,
    isHoldingOriginal,
  ]);

  const getNormCoordsFromPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return { normX, normY };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const coords = getNormCoordsFromPointer(e);
    if (!coords) return;

    if (viewMode === 'compare') {
      setIsDraggingSplit(true);
      setCompareSplit(Math.round(coords.normX * 100));
      return;
    }

    if (isPanToolActive && zoom > 1) {
      setIsDraggingPan(true);
      panStartRef.current = {
        clientX: e.clientX,
        clientY: e.clientY,
        origX: pan.x,
        origY: pan.y,
      };
      return;
    }

    if (isPickingPaperWhite) {
      onPickPaperWhite(coords.normX, coords.normY);
      return;
    }

    if (isEyedropperEnabled) {
      onPinColor(coords.normX, coords.normY);
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isDraggingPan && panStartRef.current) {
      const dx = e.clientX - panStartRef.current.clientX;
      const dy = e.clientY - panStartRef.current.clientY;
      setPan({
        x: Math.max(-360, Math.min(360, panStartRef.current.origX + dx)),
        y: Math.max(-360, Math.min(360, panStartRef.current.origY + dy)),
      });
      return;
    }

    const coords = getNormCoordsFromPointer(e);
    if (!coords) return;

    if (isDraggingSplit && viewMode === 'compare') {
      setCompareSplit(Math.round(coords.normX * 100));
      return;
    }

    if (isEyedropperEnabled && !isPickingPaperWhite && !isPanToolActive && viewMode !== 'compare') {
      if (hoverRafRef.current !== null) {
        cancelAnimationFrame(hoverRafRef.current);
      }
      hoverRafRef.current = requestAnimationFrame(() => {
        onHoverColor(coords.normX, coords.normY);
      });
    }
  };

  const handleCanvasPointerLeave = () => {
    setIsDraggingSplit(false);
    setIsDraggingPan(false);
    panStartRef.current = null;
    if (hoverRafRef.current !== null) {
      cancelAnimationFrame(hoverRafRef.current);
      hoverRafRef.current = null;
    }
    onHoverLeave();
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

    const wCm = Math.max(5, paperWidthCm);
    const hCm = Math.max(5, paperHeightCm);
    const lines = [];
    for (let x = cmGridStepCm; x < wCm; x += cmGridStepCm) {
      const pct = (x / wCm) * 100;
      lines.push(
        <line key={`cmx-${x}`} x1={pct} y1="0" x2={pct} y2="100" stroke={strokeColor} strokeWidth="0.35" vectorEffect="non-scaling-stroke" />
      );
    }
    for (let y = cmGridStepCm; y < hCm; y += cmGridStepCm) {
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

  const isOverlayOrStudyView =
    viewMode !== 'limited' && viewMode !== 'original' && viewMode !== 'compare';

  return (
    <section className={`flex flex-col ${compactMobileDock ? 'gap-2' : 'gap-3'}`}>
      {/* Top Studio Action Bar: Clean Image Open + Quick Wash Preview + Grid */}
      {!compactMobileDock && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#1E40AF] whitespace-nowrap shrink-0"
            >
              <ImagePlus className="h-3.5 w-3.5" />
              <span>이미지 열기</span>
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

            <button
              type="button"
              onClick={onToggleQuickWashPreview}
              title="일반 사진을 업로드했을 때 구도와 색면 덩어리를 가볍게 확인하는 스케치 느낌 프리뷰"
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                quickWashPreviewEnabled
                  ? 'border-[#1D4ED8] bg-[#1D4ED8]/8 text-[#1D4ED8]'
                  : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>일반 사진 느낌 프리뷰 {quickWashPreviewEnabled ? 'ON' : 'OFF'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-1">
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
              <div className="flex items-center gap-1">
                <select
                  aria-label="화지 규격 선택"
                  value={paperPresetId}
                  onChange={(e) => onSelectPaperPreset(e.target.value)}
                  className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs text-zinc-700"
                >
                  {PAPER_SIZE_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <div className="flex items-center rounded-lg border border-zinc-200 bg-zinc-50 p-0.5">
                  {([1, 2, 5] as const).map((step) => (
                    <button
                      key={step}
                      type="button"
                      onClick={() => onChangeCmGridStep(step)}
                      className={`rounded-md px-1.5 py-1 font-mono text-[11px] tabular-nums ${
                        cmGridStepCm === step
                          ? 'bg-white text-[#1D4ED8] font-semibold'
                          : 'text-zinc-600'
                      }`}
                    >
                      {step}cm
                    </button>
                  ))}
                </div>
              </div>
            )}

            {gridMode !== 'none' && (
              <button
                type="button"
                onClick={onToggleGridColor}
                className="min-h-[34px] rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 whitespace-nowrap"
              >
                {gridDark ? '어두운 선' : '밝은 선'}
              </button>
            )}

            <PWAInstallButton />
          </div>
        </div>
      )}

      {/* Quick Wash Preview UX Disclaimer (§2.2.2) */}
      {quickWashPreviewEnabled && !compactMobileDock && (
        <div className="flex items-start gap-2.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 text-xs text-zinc-700">
          <Info className="mt-0.5 h-4 w-4 text-[#1D4ED8] shrink-0" />
          <p className="leading-relaxed">
            <strong className="font-semibold text-zinc-900">안내:</strong> 내장 변환은 구도와 색감 덩어리(Mass)를 파악하기 위한{' '}
            <strong className="font-semibold text-zinc-900">단순 스케치 느낌 프리뷰</strong>입니다. 세밀한 생략이 적용된 완성형 수채화 작례가 필요하다면 외부 AI 도구로 변환한 이미지를 업로드해 보세요. 본 스튜디오는 업로드된 수채화 이미지의{' '}
            <strong className="font-semibold text-zinc-900">조색 레시피, 계조, 제한 팔레트 시뮬레이션</strong>에서 진가를 발휘합니다.
          </p>
        </div>
      )}

      {/* View Mode Switcher + Wash Stage Strip + Hold-to-Compare & Zoom */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2 overflow-x-auto rounded-xl bg-zinc-100 p-1">
          <div className="flex items-center gap-1">
            {PRIMARY_TABS.map((tab) => {
              const active = viewMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onChangeViewMode(tab.id)}
                  className={`min-h-[32px] rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'bg-white text-[#111827] shadow-xs' : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 pr-1 shrink-0">
            <button
              type="button"
              onPointerDown={() => onSetHoldingOriginal(true)}
              onPointerUp={() => onSetHoldingOriginal(false)}
              onPointerLeave={() => onSetHoldingOriginal(false)}
              onPointerCancel={() => onSetHoldingOriginal(false)}
              title="길게 누르거나 Space 키를 누르면 원본 이미지를 확인합니다"
              className={`inline-flex min-h-[30px] items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium select-none whitespace-nowrap ${
                isHoldingOriginal
                  ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                  : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              <span>꾹 눌러 원본</span>
            </button>

            {viewMode !== 'compare' && (
              <button
                type="button"
                onClick={onToggleEyedropper}
                className={`inline-flex min-h-[30px] items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                  isEyedropperEnabled
                    ? 'border-[#1D4ED8]/45 bg-[#1D4ED8]/8 text-[#1D4ED8]'
                    : 'border-zinc-200 bg-white text-zinc-500 hover:bg-zinc-50'
                }`}
              >
                <Pipette className="h-3.5 w-3.5" />
                <span>스포이드 {isEyedropperEnabled ? 'ON' : 'OFF'}</span>
              </button>
            )}
          </div>
        </div>

        {/* 4-Stage Wash Sequencer + Quick Notan Color Toggle & Reset Banner */}
        {!compactMobileDock && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
            <div className="flex flex-wrap items-center gap-1">
              {WASH_STAGE_TABS.map((stage) => {
                const active = viewMode === stage.id;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => onChangeViewMode(active ? 'limited' : stage.id)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'border-[#1D4ED8] bg-[#1D4ED8]/8 text-[#1D4ED8] font-semibold'
                        : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
                    }`}
                  >
                    {stage.label}
                  </button>
                );
              })}

              {(viewMode === 'notan3' || viewMode === 'notan5') && (
                <div className="ml-1 flex items-center rounded-lg border border-zinc-200 bg-zinc-100 p-0.5">
                  <button
                    type="button"
                    onClick={() => onChangeNotanColorMode('grayscale')}
                    className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                      notanColorMode === 'grayscale'
                        ? 'bg-white text-zinc-900 shadow-xs'
                        : 'text-zinc-600'
                    }`}
                  >
                    흑백
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeNotanColorMode('color')}
                    className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                      notanColorMode === 'color'
                        ? 'bg-white text-[#1D4ED8] font-semibold shadow-xs'
                        : 'text-zinc-600'
                    }`}
                  >
                    컬러
                  </button>
                </div>
              )}
            </div>

            {/* Zoom & Pan toolbar */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                disabled={zoom <= 1}
                aria-label="축소"
                className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-700 disabled:opacity-40 hover:bg-zinc-50"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="w-11 text-center font-mono text-[11px] font-medium text-zinc-700 tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
                disabled={zoom >= 3}
                aria-label="확대"
                className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-700 disabled:opacity-40 hover:bg-zinc-50"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>

              {zoom > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => setIsPanToolActive((p) => !p)}
                    title="확대 화면 이동"
                    className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium ${
                      isPanToolActive
                        ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                        : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                    }`}
                  >
                    <Hand className="h-3 w-3" />
                    <span>이동</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom(1)}
                    title="원래 크기로"
                    className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Clear Return-to-Base Bar whenever user is inside a Value/Wash/Gamut overlay */}
        {isOverlayOrStudyView && !compactMobileDock && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1D4ED8]/25 bg-[#1D4ED8]/[0.04] px-3 py-1.5 text-xs">
            <span className="font-medium text-zinc-800">
              현재 보기: <strong className="text-[#1D4ED8]">{VIEW_MODE_LABELS[viewMode]}</strong>
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onChangeViewMode('original')}
                className="rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
              >
                원본으로 보기
              </button>
              <button
                type="button"
                onClick={() => onChangeViewMode('limited')}
                className="inline-flex items-center gap-1 rounded-md bg-[#1D4ED8] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1E40AF]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>보기 초기화 (제한 팔레트)</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Main Canvas Viewport */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
        className={`relative flex items-center justify-center overflow-hidden rounded-2xl border bg-[#F4F5F7] transition-colors ${
          compactMobileDock
            ? 'min-h-[180px] p-2'
            : 'min-h-[300px] sm:min-h-[460px] p-3 sm:p-5'
        } ${isDragOver ? 'border-[#1D4ED8] bg-[#1D4ED8]/5' : 'border-zinc-200'}`}
      >
        {activeFrame ? (
          <div
            className="relative inline-block max-w-full leading-none shadow-sm transition-transform duration-75"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: 'center center',
            }}
          >
            <canvas
              ref={canvasRef}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={() => {
                setIsDraggingSplit(false);
                setIsDraggingPan(false);
                panStartRef.current = null;
              }}
              onPointerLeave={handleCanvasPointerLeave}
              style={{
                aspectRatio: `${activeFrame.width} / ${activeFrame.height}`,
              }}
              className={`block h-auto w-auto max-w-full rounded-sm border border-zinc-300/80 bg-white select-none ${
                compactMobileDock ? 'max-h-[30dvh]' : 'max-h-[60vh]'
              } ${
                viewMode === 'compare'
                  ? 'cursor-ew-resize'
                  : isPanToolActive && zoom > 1
                  ? 'cursor-grab active:cursor-grabbing'
                  : isPickingPaperWhite || isEyedropperEnabled
                  ? 'cursor-crosshair'
                  : 'cursor-default'
              }`}
            />

            {renderGridSvg()}

            {isHoldingOriginal && (
              <div className="pointer-events-none absolute top-2 left-2 rounded-md bg-black/75 px-2.5 py-1 text-[11px] font-medium text-white">
                원본 이미지 비교 중
              </div>
            )}

            {isPickingPaperWhite && !isHoldingOriginal && (
              <div className="pointer-events-none absolute top-2 left-2 rounded-md bg-[#1D4ED8] px-2.5 py-1 text-[11px] font-semibold text-white">
                종이 여백 기준점(W_paper)이 될 밝은 여백을 클릭하세요
              </div>
            )}

            {viewMode === 'compare' && !isHoldingOriginal && (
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
                <span className="absolute top-2 left-2 rounded bg-[#1D4ED8]/90 px-2 py-0.5 text-[11px] font-medium text-white whitespace-nowrap">
                  {activePaletteLabel}
                </span>
              </div>
            )}

            {viewMode !== 'compare' &&
              !isHoldingOriginal &&
              pinnedSamples.map((pin) => {
                const isSelected = selectedPinId === pin.id;
                return (
                  <button
                    key={pin.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectPin(pin.id);
                    }}
                    title={`핀 #${pin.index}: ${pin.recipe.targetHex}`}
                    style={{
                      left: `${pin.normX * 100}%`,
                      top: `${pin.normY * 100}%`,
                      backgroundColor: pin.recipe.targetHex,
                    }}
                    className={`absolute z-10 -translate-x-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-full border-2 font-mono text-[11px] font-bold text-white shadow-md transition-transform ${
                      isSelected
                        ? 'scale-115 border-[#1D4ED8] ring-2 ring-white'
                        : 'border-white hover:scale-110'
                    }`}
                  >
                    <span style={{ textShadow: '0 1px 2px rgba(0,0,0,0.75)' }}>{pin.index}</span>
                  </button>
                );
              })}

            {gridMode === 'cm' && (
              <div className="pointer-events-none absolute bottom-2 right-2 rounded bg-black/70 px-2 py-0.5 font-mono text-[11px] text-white tabular-nums">
                {paperWidthCm.toFixed(1)} × {paperHeightCm.toFixed(1)} cm ({cmGridStepCm}cm)
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
            <Layers className="h-8 w-8 text-zinc-400" />
            <p className="text-sm font-medium text-zinc-700">
              이미지를 열거나 끌어다 놓으면 팔레트 시뮬레이션과 조색 분석이 시작됩니다.
            </p>
          </div>
        )}

        {isProcessing && (
          <div className="pointer-events-none absolute top-2.5 right-2.5 rounded-lg border border-zinc-200 bg-white/95 px-2.5 py-1 text-[11px] font-medium text-zinc-700 shadow-sm">
            팔레트 색역 LUT 계산 중...
          </div>
        )}
      </div>

      {/* Unboxed Metadata Bar */}
      {!compactMobileDock && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 text-xs text-zinc-500 tabular-nums">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-zinc-700">{activePaletteLabel}</span>
            <span aria-hidden="true">·</span>
            <span>활성 물감 {activePigmentCount}색</span>
            {outputs && (
              <>
                <span aria-hidden="true">·</span>
                <span>색역 일치 {outputs.gamutSummary.inGamutPercent}%</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>고정 핀 {pinnedSamples.length}/5</span>
          </div>
          <span className="font-mono text-[11px] text-zinc-400">
            {activeFrame ? `${activeFrame.width}×${activeFrame.height}px` : ''} · 32³ Oklab LUT
          </span>
        </div>
      )}
    </section>
  );
};

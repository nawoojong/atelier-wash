import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Brush, Camera, ChevronDown, Download, ListOrdered, Palette } from 'lucide-react';
import { CanvasViewport } from './components/CanvasViewport';
import { CameraModal } from './components/CameraModal';
import { ExportModal } from './components/ExportModal';
import { GithubDeployModal } from './components/GithubDeployModal';
import { GuideAndStepsPanel } from './components/GuideAndStepsPanel';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PaletteMixingPanel } from './components/PaletteMixingPanel';
import { SizeBrushPanel } from './components/SizeBrushPanel';
import { PALETTE_PRESETS, SAMPLE_SCENES, STANDARD_PIGMENTS } from './data/pigments';
import {
  GridOverlayMode,
  MixingRecipe,
  Pigment,
  SampleScene,
  StudioViewMode,
  WatercolorSettings,
} from './types/studio';
import { buildPaletteGamutModel, hexToRgb, solveMixingRecipe } from './utils/colorScience';
import {
  hydratePipelineOutputs,
  PipelineOutputs,
  resizeRgba,
  runWatercolorPipelineRaw,
} from './utils/watercolorEngine';
import type { WorkerRequest, WorkerResponse } from './workers/watercolor.worker';

const STORAGE_CUSTOM_PIGMENTS = 'atelier_wash_custom_pigments_v1';
const STORAGE_ACTIVE_PIGMENTS = 'atelier_wash_active_pigments_v1';

const DEFAULT_SETTINGS: WatercolorSettings = {
  paperPresetId: 'f4',
  paperWidthCm: 33.3,
  paperHeightCm: 24.2,
  aspectFitMode: 'original',
  cmGridStepCm: 2,
  brushPresetId: 'medium',
  brushTipMm: 6.5,
  preExposure: 0,
  preContrast: 0,
  preWarmth: 0,
  detailOffset: 0,
  brushOffset: 0,
  washTransparency: 28,
  wetEdgeIntensity: 55,
  paperGrain: 45,
  paletteRemapStrength: 88,
  valueSteps: 5,
  sketchSensitivity: 58,
  sketchWeight: 72,
};

type InspectorTab = 'size' | 'palette' | 'guides';

export default function App() {
  const [customPigments, setCustomPigments] = useState<Pigment[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_CUSTOM_PIGMENTS);
      return raw ? (JSON.parse(raw) as Pigment[]) : [];
    } catch {
      return [];
    }
  });

  const [activePresetId, setActivePresetId] = useState<string>('classic-12');
  const [activePigmentIds, setActivePigmentIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_ACTIVE_PIGMENTS);
      if (raw) {
        const parsed = JSON.parse(raw) as string[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // fallback
    }
    return PALETTE_PRESETS[0].pigmentIds;
  });

  const allPigments = useMemo(
    () => [...STANDARD_PIGMENTS, ...customPigments],
    [customPigments]
  );

  const activePigments = useMemo(
    () => allPigments.filter((p) => activePigmentIds.includes(p.id)),
    [allPigments, activePigmentIds]
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CUSTOM_PIGMENTS, JSON.stringify(customPigments));
    } catch {
      // ignore quota errors
    }
  }, [customPigments]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ACTIVE_PIGMENTS, JSON.stringify(activePigmentIds));
    } catch {
      // ignore quota errors
    }
  }, [activePigmentIds]);

  // Studio State
  const [settings, setSettings] = useState<WatercolorSettings>(DEFAULT_SETTINGS);
  const [viewMode, setViewMode] = useState<StudioViewMode>('watercolor');
  const [gridMode, setGridMode] = useState<GridOverlayMode>('thirds');
  const [gridDark, setGridDark] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('size');
  const [isMobileSheetOpen, setIsMobileSheetOpen] = useState(false);
  const [activeStepIndex, setActiveStepIndex] = useState<number>(0);

  // Source Image State (up to 1400px max working buffer)
  const [activeSampleId, setActiveSampleId] = useState<string | null>(SAMPLE_SCENES[0].id);
  const [sourceImageData, setSourceImageData] = useState<ImageData | null>(null);
  const [outputs, setOutputs] = useState<PipelineOutputs | null>(null);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [isHighResReady, setIsHighResReady] = useState<boolean>(false);

  // Eyedropper
  const [eyedropperPoint, setEyedropperPoint] = useState<{ x: number; y: number } | null>(null);
  const [pickedRgb, setPickedRgb] = useState<[number, number, number] | null>(null);

  // Modals
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isGithubOpen, setIsGithubOpen] = useState(false);

  // Palette gamut model on main thread for instant eyedropper recipe feedback
  const gamutModel = useMemo(
    () => buildPaletteGamutModel(activePigments),
    [activePigments]
  );

  const pickedRecipe: MixingRecipe | null = useMemo(() => {
    if (!pickedRgb) return null;
    return solveMixingRecipe(pickedRgb, gamutModel);
  }, [pickedRgb, gamutModel]);

  // Immediate downsampling on mobile/desktop photo ingest (max edge 1400px)
  const ingestDrawableAsSource = useCallback((drawable: HTMLImageElement | HTMLCanvasElement) => {
    const rawW = drawable instanceof HTMLImageElement ? drawable.naturalWidth : drawable.width;
    const rawH = drawable instanceof HTMLImageElement ? drawable.naturalHeight : drawable.height;
    if (!rawW || !rawH) return;

    const MAX_INGEST_DIM = 1400;
    const scale = Math.min(1, MAX_INGEST_DIM / Math.max(rawW, rawH));
    const w = Math.max(120, Math.round(rawW * scale));
    const h = Math.max(120, Math.round(rawH * scale));

    const offscreen = document.createElement('canvas');
    offscreen.width = w;
    offscreen.height = h;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(drawable, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);

    setSourceImageData(imgData);
    setEyedropperPoint(null);
    setPickedRgb(null);
  }, []);

  const loadSampleScene = useCallback(
    (scene: SampleScene) => {
      setActiveSampleId(scene.id);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => ingestDrawableAsSource(img);
      img.src = scene.src;
    },
    [ingestDrawableAsSource]
  );

  useEffect(() => {
    loadSampleScene(SAMPLE_SCENES[0]);
  }, [loadSampleScene]);

  const handleUploadFile = useCallback(
    (file: File) => {
      setActiveSampleId(null);
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        ingestDrawableAsSource(img);
        URL.revokeObjectURL(url);
      };
      img.onerror = () => URL.revokeObjectURL(url);
      img.src = url;
    },
    [ingestDrawableAsSource]
  );

  // Web Worker setup + 2-Stage Progressive Rendering (560px fast proxy -> 1120px HQ settle)
  const workerRef = useRef<Worker | null>(null);
  const jobIdRef = useRef(0);
  const hqJobIdRef = useRef(0);

  useEffect(() => {
    if (typeof Worker === 'undefined') return;
    try {
      const worker = new Worker(new URL('./workers/watercolor.worker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
        const { jobId, result } = e.data;
        if (jobId < jobIdRef.current) return;
        const hydrated = hydratePipelineOutputs(result);
        setOutputs(hydrated);
        if (jobId === hqJobIdRef.current) {
          setIsProcessing(false);
          setIsHighResReady(true);
        } else {
          setIsHighResReady(false);
        }
      };
      workerRef.current = worker;
      return () => {
        worker.terminate();
        workerRef.current = null;
      };
    } catch {
      workerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!sourceImageData) return;

    const dispatchRender = (targetMaxDim: number, isHq: boolean) => {
      const nextJob = ++jobIdRef.current;
      if (isHq) {
        hqJobIdRef.current = nextJob;
      }

      if (workerRef.current) {
        const copyBuffer = sourceImageData.data.slice().buffer;
        const msg: WorkerRequest = {
          jobId: nextJob,
          sourceBuffer: copyBuffer,
          width: sourceImageData.width,
          height: sourceImageData.height,
          targetMaxDim,
          settings,
          activePigments,
        };
        workerRef.current.postMessage(msg, { transfer: [copyBuffer] });
      } else {
        // Fallback if Web Worker unavailable
        const resized = resizeRgba(
          sourceImageData.data,
          sourceImageData.width,
          sourceImageData.height,
          targetMaxDim
        );
        const raw = runWatercolorPipelineRaw(
          resized.data,
          resized.width,
          resized.height,
          settings,
          gamutModel
        );
        if (nextJob >= jobIdRef.current) {
          setOutputs(hydratePipelineOutputs(raw));
          if (isHq) {
            setIsProcessing(false);
            setIsHighResReady(true);
          }
        }
      }
    };

    setIsProcessing(true);
    setIsHighResReady(false);

    // Stage 1: Fast interactive proxy (560px)
    const proxyTimer = window.setTimeout(() => {
      dispatchRender(560, false);
    }, 16);

    // Stage 2: Full high-resolution working pass (1120px) after settle
    const hqTimer = window.setTimeout(() => {
      dispatchRender(1120, true);
    }, 240);

    return () => {
      window.clearTimeout(proxyTimer);
      window.clearTimeout(hqTimer);
    };
  }, [sourceImageData, settings, activePigments, gamutModel]);

  const handleUpdateSettings = (patch: Partial<WatercolorSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  };

  const handleSelectPreset = (presetId: string) => {
    const preset = PALETTE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setActivePresetId(presetId);
    setActivePigmentIds(preset.pigmentIds);
  };

  const handleTogglePigment = (pigmentId: string) => {
    setActivePresetId('custom');
    setActivePigmentIds((prev) => {
      if (prev.includes(pigmentId)) {
        if (prev.length <= 1) return prev;
        return prev.filter((id) => id !== pigmentId);
      }
      return [...prev, pigmentId];
    });
  };

  const handleAddCustomPigment = (nameKo: string, hex: string) => {
    const newPigment: Pigment = {
      id: `custom-${Date.now()}`,
      code: 'CUSTOM',
      nameKo,
      nameEn: nameKo,
      hex: hex.toUpperCase(),
      rgb: hexToRgb(hex),
      opacity: 'semi-transparent',
      granulating: false,
      temperature: 'neutral',
      isCustom: true,
    };
    setCustomPigments((prev) => [...prev, newPigment]);
    setActivePigmentIds((prev) => [...prev, newPigment.id]);
    setActivePresetId('custom');
  };

  const handleRemoveCustomPigment = (pigmentId: string) => {
    setCustomPigments((prev) => prev.filter((p) => p.id !== pigmentId));
    setActivePigmentIds((prev) => {
      const next = prev.filter((id) => id !== pigmentId);
      return next.length > 0 ? next : [STANDARD_PIGMENTS[0].id];
    });
  };

  const openMobileTab = (tab: InspectorTab) => {
    if (isMobileSheetOpen && inspectorTab === tab) {
      setIsMobileSheetOpen(false);
    } else {
      setInspectorTab(tab);
      setIsMobileSheetOpen(true);
    }
  };

  const renderInspectorContent = () => (
    <>
      {inspectorTab === 'size' && (
        <SizeBrushPanel
          settings={settings}
          sizeMetrics={outputs?.sizeMetrics ?? null}
          onUpdate={handleUpdateSettings}
        />
      )}

      {inspectorTab === 'palette' && (
        <PaletteMixingPanel
          allPigments={allPigments}
          activePigmentIds={activePigmentIds}
          activePresetId={activePresetId}
          remapStrength={settings.paletteRemapStrength}
          onChangeRemapStrength={(val) =>
            handleUpdateSettings({ paletteRemapStrength: val })
          }
          onSelectPreset={handleSelectPreset}
          onTogglePigment={handleTogglePigment}
          onAddCustomPigment={handleAddCustomPigment}
          onRemoveCustomPigment={handleRemoveCustomPigment}
          onSelectAllPigments={() => {
            setActivePresetId('all');
            setActivePigmentIds(allPigments.map((p) => p.id));
          }}
          pickedRecipe={pickedRecipe}
          dominantSwatches={outputs?.dominantSwatches ?? []}
        />
      )}

      {inspectorTab === 'guides' && (
        <GuideAndStepsPanel
          settings={settings}
          onUpdate={handleUpdateSettings}
          washSteps={outputs?.washSteps ?? []}
          activeStepIndex={activeStepIndex}
          onSelectStep={setActiveStepIndex}
          onSwitchViewMode={(mode) => {
            setViewMode(mode);
            setIsMobileSheetOpen(false);
          }}
        />
      )}
    </>
  );

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#111827] pb-20 lg:pb-8">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-4 py-3 sm:px-6">
          <a
            href="#studio"
            onClick={(e) => {
              e.preventDefault();
              setViewMode('watercolor');
            }}
            className="font-display text-lg font-bold tracking-tight text-[#111827] whitespace-nowrap shrink-0"
          >
            Atelier Wash
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-600">
            <button
              type="button"
              onClick={() => {
                setViewMode('watercolor');
                setInspectorTab('size');
              }}
              className="hover:text-[#111827] transition-colors whitespace-nowrap shrink-0"
            >
              화지 · 붓터치
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('watercolor');
                setInspectorTab('palette');
              }}
              className="hover:text-[#111827] transition-colors whitespace-nowrap shrink-0"
            >
              팔레트 · 조색
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('steps');
                setInspectorTab('guides');
              }}
              className="hover:text-[#111827] transition-colors whitespace-nowrap shrink-0"
            >
              채색 순서
            </button>
            <button
              type="button"
              onClick={() => setIsGithubOpen(true)}
              className="hover:text-[#111827] transition-colors whitespace-nowrap shrink-0"
            >
              GitHub 배포
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setIsExportOpen(true)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#111827] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-zinc-800 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>레퍼런스 저장</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Studio Workspace */}
      <main id="studio" className="mx-auto max-w-[1440px] px-4 py-4 sm:px-6 sm:py-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* Left / Center Primary Canvas Stage */}
          <div className="lg:col-span-7 xl:col-span-8">
            <CanvasViewport
              sourceImageData={sourceImageData}
              outputs={outputs}
              isProcessing={isProcessing}
              isHighResReady={isHighResReady}
              viewMode={viewMode}
              onChangeViewMode={setViewMode}
              activeStepIndex={activeStepIndex}
              onChangeStepIndex={setActiveStepIndex}
              gridMode={gridMode}
              onChangeGridMode={setGridMode}
              cmGridStepCm={settings.cmGridStepCm}
              onChangeCmGridStep={(step) => handleUpdateSettings({ cmGridStepCm: step })}
              gridDark={gridDark}
              onToggleGridColor={() => setGridDark((d) => !d)}
              settings={settings}
              sizeMetrics={outputs?.sizeMetrics ?? null}
              activePigmentCount={activePigments.length}
              eyedropperPoint={eyedropperPoint}
              onPickColor={(normX, normY, rgb) => {
                setEyedropperPoint({ x: normX, y: normY });
                setPickedRgb(rgb);
                setInspectorTab('palette');
                if (window.innerWidth < 1024) {
                  setIsMobileSheetOpen(true);
                }
              }}
              onOpenCamera={() => setIsCameraOpen(true)}
              onUploadFile={handleUploadFile}
              onSelectSample={loadSampleScene}
              activeSampleId={activeSampleId}
            />
          </div>

          {/* Desktop Side Studio Inspector */}
          <aside className="hidden lg:block lg:col-span-5 xl:col-span-4 rounded-2xl border border-zinc-200 bg-white">
            <div className="grid grid-cols-3 gap-1 border-b border-zinc-200 p-1.5 bg-zinc-50 rounded-t-2xl">
              <button
                type="button"
                onClick={() => setInspectorTab('size')}
                className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  inspectorTab === 'size'
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <Brush className="h-3.5 w-3.5 shrink-0" />
                <span>크기 · 붓터치</span>
              </button>

              <button
                type="button"
                onClick={() => setInspectorTab('palette')}
                className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  inspectorTab === 'palette'
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <Palette className="h-3.5 w-3.5 shrink-0" />
                <span>팔레트 · 조색</span>
              </button>

              <button
                type="button"
                onClick={() => setInspectorTab('guides')}
                className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  inspectorTab === 'guides'
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <ListOrdered className="h-3.5 w-3.5 shrink-0" />
                <span>명암 · 순서</span>
              </button>
            </div>

            <div className="p-5 max-h-[calc(100vh-145px)] overflow-y-auto">
              {renderInspectorContent()}
            </div>
          </aside>
        </div>
      </main>

      {/* Mobile Collapsible Bottom Sheet Drawer */}
      {isMobileSheetOpen && (
        <div className="fixed inset-0 z-40 flex flex-col justify-end lg:hidden">
          <button
            type="button"
            aria-label="도구 패널 닫기"
            onClick={() => setIsMobileSheetOpen(false)}
            className="flex-1 bg-black/40 backdrop-blur-[1px]"
          />
          <div className="relative flex max-h-[74vh] flex-col rounded-t-3xl border-t border-zinc-200 bg-white pb-16 shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3">
              <div className="flex items-center gap-2">
                <span className="h-1.5 w-8 rounded-full bg-zinc-300" />
                <span className="text-xs font-semibold text-zinc-900">
                  {inspectorTab === 'size'
                    ? '화지 크기 · 붓터치 · 보정'
                    : inspectorTab === 'palette'
                    ? '내 팔레트 · 조색 가이드'
                    : '명암 밸류 · 밑그림 · 채색 순서'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileSheetOpen(false)}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-zinc-600 hover:bg-zinc-100"
              >
                <ChevronDown className="h-4 w-4" />
                <span>접기</span>
              </button>
            </div>
            <div className="overflow-y-auto p-4">{renderInspectorContent()}</div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Thumb-Zone Navigation (Height = 56px <= 15% cap) */}
      <nav
        aria-label="모바일 빠른 작업 메뉴"
        className="fixed bottom-0 left-0 right-0 z-50 grid h-14 grid-cols-4 border-t border-zinc-200 bg-white/95 backdrop-blur-md lg:hidden"
      >
        <button
          type="button"
          onClick={() => {
            setIsMobileSheetOpen(false);
            setIsCameraOpen(true);
          }}
          className="flex flex-col items-center justify-center gap-0.5 text-[#1D4ED8]"
        >
          <Camera className="h-5 w-5" />
          <span className="text-[10px] font-semibold">카메라 촬영</span>
        </button>

        <button
          type="button"
          onClick={() => openMobileTab('size')}
          className={`flex flex-col items-center justify-center gap-0.5 ${
            isMobileSheetOpen && inspectorTab === 'size'
              ? 'text-[#1D4ED8] font-semibold'
              : 'text-zinc-600'
          }`}
        >
          <Brush className="h-5 w-5" />
          <span className="text-[10px]">크기 · 붓</span>
        </button>

        <button
          type="button"
          onClick={() => openMobileTab('palette')}
          className={`flex flex-col items-center justify-center gap-0.5 ${
            isMobileSheetOpen && inspectorTab === 'palette'
              ? 'text-[#1D4ED8] font-semibold'
              : 'text-zinc-600'
          }`}
        >
          <Palette className="h-5 w-5" />
          <span className="text-[10px]">팔레트 · 조색</span>
        </button>

        <button
          type="button"
          onClick={() => openMobileTab('guides')}
          className={`flex flex-col items-center justify-center gap-0.5 ${
            isMobileSheetOpen && inspectorTab === 'guides'
              ? 'text-[#1D4ED8] font-semibold'
              : 'text-zinc-600'
          }`}
        >
          <ListOrdered className="h-5 w-5" />
          <span className="text-[10px]">명암 · 순서</span>
        </button>
      </nav>

      {/* Modals */}
      <CameraModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onCaptureCanvas={(canvas) => {
          setActiveSampleId(null);
          ingestDrawableAsSource(canvas);
        }}
        onSelectFallbackFile={handleUploadFile}
      />

      <ExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        outputs={outputs}
        settings={settings}
        gridMode={gridMode}
      />

      <GithubDeployModal
        isOpen={isGithubOpen}
        onClose={() => setIsGithubOpen(false)}
      />

      <OfflineIndicator />
    </div>
  );
}

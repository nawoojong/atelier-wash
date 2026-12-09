import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  Download,
  FlaskConical,
  Layers,
  Palette,
  SlidersHorizontal,
} from 'lucide-react';
import { CanvasViewport } from './components/CanvasViewport';
import { CameraModal } from './components/CameraModal';
import { ExportModal } from './components/ExportModal';
import { GuideAndStepsPanel } from './components/GuideAndStepsPanel';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PaletteMixingPanel } from './components/PaletteMixingPanel';
import { SizeBrushPanel } from './components/SizeBrushPanel';

const LazyWatercolorQaModal = lazy(() =>
  import('./components/WatercolorQaModal').then((m) => ({ default: m.WatercolorQaModal }))
);
import {
  PALETTE_PRESETS,
  SAMPLE_SCENES,
  STANDARD_PIGMENTS,
  STYLE_PRESETS,
} from './data/pigments';
import {
  GridOverlayMode,
  MixingRecipe,
  ModeShaderConfig,
  Pigment,
  SampleScene,
  StudioViewMode,
  StylePresetId,
  WatercolorSettings,
} from './types/studio';
import { buildPaletteGamutModel, hexToRgb, solveMixingRecipe } from './utils/colorScience';
import {
  applyPreAdjustments,
  computeSizeMetrics,
  fitRgbaToPaperAspect,
  hydratePipelineOutputs,
  PipelineOutputs,
  resizeRgba,
  runWatercolorPipelineRaw,
} from './utils/watercolorEngine';
import {
  recommendStylePresetForImage,
  WebGLWatercolorEngine,
} from './utils/webglWatercolor';
import type { WorkerRequest, WorkerResponse } from './workers/watercolor.worker';

const STORAGE_CUSTOM_PIGMENTS = 'atelier_wash_custom_pigments_v1';
const STORAGE_ACTIVE_PIGMENTS = 'atelier_wash_active_pigments_v1';

const DEFAULT_SETTINGS: WatercolorSettings = {
  stylePresetId: 'standard',
  paperPresetId: 'f4',
  paperWidthCm: 33.3,
  paperHeightCm: 24.2,
  aspectFitMode: 'original',
  cmGridStepCm: 2,
  simplificationPresetId: 'balanced',
  simplificationScale: 2,
  preExposure: 0,
  preContrast: 0,
  preWarmth: 0,
  preShadowLift: 28,
  preHighlightCompress: 24,
  preLocalContrast: 22,
  preAutoWhiteBalance: false,
  detailOffset: 0,
  brushOffset: 0,
  wetnessSpread: 50,
  washTransparency: 24,
  wetEdgeIntensity: 55,
  paperGrain: 45,
  inkLineStrength: 65,
  paletteRemapStrength: 58,
  pigmentLiner: {
    enabled: false,
    nibPreset: '0.3',
    shadowMode: 'contour-with-hatching',
    replaceDarkWashWithHatch: true,
  },
  debugPass: 4,
  valueSteps: 5,
  sketchSensitivity: 55,
  sketchSimplification: 52,
  sketchWeight: 74,
  sketchShadowBoundary: false,
  sketchPencilTexture: true,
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
  const [stepMaskMode, setStepMaskMode] = useState<'cumulative' | 'isolated'>('cumulative');

  // Style exploration & comparison state
  const [previousStyleId, setPreviousStyleId] = useState<StylePresetId | null>(null);
  const [recommendedStyleId, setRecommendedStyleId] = useState<StylePresetId | null>(null);
  const [pinnedStyles, setPinnedStyles] = useState<StylePresetId[]>(['landscape', 'urban']);
  const [isHoldingOriginal, setIsHoldingOriginal] = useState(false);
  const [presetThumbnails, setPresetThumbnails] = useState<Partial<Record<StylePresetId, string>>>({});

  const isDebugQuery = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('debug') === '1';
  }, []);

  const isQaQuery = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('qa') === '1';
  }, []);

  const [isQaOpen, setIsQaOpen] = useState(false);
  const [qaModeOverrides, setQaModeOverrides] = useState<
    Partial<Record<StylePresetId, Partial<ModeShaderConfig>>>
  >({});

  // Source Image State (up to 1400px max working buffer)
  const [activeSampleId, setActiveSampleId] = useState<string | null>(SAMPLE_SCENES[0].id);
  const [sourceImageData, setSourceImageData] = useState<ImageData | null>(null);
  const [sourceVersion, setSourceVersion] = useState<number>(0);
  const [outputs, setOutputs] = useState<PipelineOutputs | null>(null);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [isHighResReady, setIsHighResReady] = useState<boolean>(false);

  // WebGL2 Engine instance (with automatic 2D CPU fallback)
  const webglEngineRef = useRef<WebGLWatercolorEngine | null>(null);
  const [isWebGL2Supported, setIsWebGL2Supported] = useState<boolean>(true);
  const [contextRestoreTick, setContextRestoreTick] = useState<number>(0);

  useEffect(() => {
    try {
      webglEngineRef.current = new WebGLWatercolorEngine({
        onContextRestored: () => {
          setIsWebGL2Supported(true);
          setContextRestoreTick((t) => t + 1);
        },
      });
      setIsWebGL2Supported(true);
    } catch {
      webglEngineRef.current = null;
      setIsWebGL2Supported(false);
    }
    return () => {
      webglEngineRef.current?.dispose();
      webglEngineRef.current = null;
    };
  }, []);

  // Spacebar Hold-to-Compare
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'Space' &&
        !e.repeat &&
        !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement)
      ) {
        e.preventDefault();
        setIsHoldingOriginal(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsHoldingOriginal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Eyedropper (target crosshair only shown while Palette recipe panel is active & eyedropper enabled)
  const [isEyedropperEnabled, setIsEyedropperEnabled] = useState<boolean>(true);
  const [eyedropperPoint, setEyedropperPoint] = useState<{ x: number; y: number } | null>(null);
  const [pickedRgb, setPickedRgb] = useState<[number, number, number] | null>(null);
  const [isLargeScreen, setIsLargeScreen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = () => setIsLargeScreen(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Modals
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);

  // Palette gamut model
  const gamutSignature = useMemo(
    () => activePigments.map((p) => `${p.id}:${p.hex}`).join('|'),
    [activePigments]
  );

  const gamutModel = useMemo(
    () => buildPaletteGamutModel(activePigments),
    [activePigments]
  );

  const pickedRecipe: MixingRecipe | null = useMemo(() => {
    if (!pickedRgb) return null;
    return solveMixingRecipe(pickedRgb, gamutModel);
  }, [pickedRgb, gamutModel]);

  // Immediate downsampling + auto style recommendation on photo ingest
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

    const rec = recommendStylePresetForImage(imgData.data, w, h);
    setRecommendedStyleId(rec);
    setSourceImageData(imgData);
    setSourceVersion((v) => v + 1);
    setEyedropperPoint(null);
    setPickedRgb(null);
  }, []);

  // Render mini thumbnails for all 6 subject modes whenever photo or palette changes
  useEffect(() => {
    if (!sourceImageData || !webglEngineRef.current || webglEngineRef.current.isContextLostState()) {
      setPresetThumbnails({});
      return;
    }

    const tiny = resizeRgba(
      sourceImageData.data,
      sourceImageData.width,
      sourceImageData.height,
      128
    );
    const canvas = document.createElement('canvas');
    canvas.width = tiny.width;
    canvas.height = tiny.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const urls: Partial<Record<StylePresetId, string>> = {};
    try {
      for (const preset of STYLE_PRESETS) {
        const thumbSettings: WatercolorSettings = {
          ...DEFAULT_SETTINGS,
          stylePresetId: preset.id,
          pigmentLiner: {
            ...DEFAULT_SETTINGS.pigmentLiner,
            enabled: preset.id === 'urban',
          },
          debugPass: 4,
        };
        const outBuf = webglEngineRef.current.render(
          tiny.data,
          {
            sourceKey: `thumb-${sourceVersion}`,
            width: tiny.width,
            height: tiny.height,
            brushScaleRatio: 0.72,
            settings: thumbSettings,
            isInteractiveProxy: true,
          },
          gamutModel,
          gamutSignature
        );
        ctx.putImageData(new ImageData(new Uint8ClampedArray(outBuf), tiny.width, tiny.height), 0, 0);
        urls[preset.id] = canvas.toDataURL('image/jpeg', 0.82);
      }
      setPresetThumbnails(urls);
    } catch {
      // ignore thumbnail fallback errors
    }
  }, [sourceImageData, sourceVersion, gamutModel, gamutSignature, contextRestoreTick]);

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

  // Web Worker setup + WebGL2-accelerated 2-Stage Progressive Rendering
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

      // Compute resized + aspect-fitted + pre-adjusted buffer once cleanly
      const resized = resizeRgba(
        sourceImageData.data,
        sourceImageData.width,
        sourceImageData.height,
        targetMaxDim
      );
      const fitted = fitRgbaToPaperAspect(
        resized.data,
        resized.width,
        resized.height,
        settings.paperWidthCm,
        settings.paperHeightCm,
        settings.aspectFitMode
      );
      const adjusted = applyPreAdjustments(
        fitted.data,
        fitted.width,
        fitted.height,
        settings
      );

      let glWatercolor: Uint8ClampedArray | undefined;
      let glSketch: Uint8ClampedArray | undefined;
      let glLinerSheet: Uint8ClampedArray | undefined;
      const engine = webglEngineRef.current;
      if (engine && !engine.isContextLostState()) {
        try {
          const metrics = computeSizeMetrics(settings);
          const srcKey = [
            sourceVersion,
            settings.aspectFitMode,
            settings.paperWidthCm,
            settings.paperHeightCm,
            settings.preExposure,
            settings.preContrast,
            settings.preWarmth,
            settings.preShadowLift,
            settings.preHighlightCompress,
            settings.preLocalContrast,
            settings.preAutoWhiteBalance ? 1 : 0,
          ].join('|');

          const passParams = {
            sourceKey: srcKey,
            width: fitted.width,
            height: fitted.height,
            brushScaleRatio: metrics.brushScaleRatio,
            settings,
            modeOverride: qaModeOverrides[settings.stylePresetId],
            isInteractiveProxy: !isHq,
          };

          glWatercolor = engine.render(
            adjusted,
            passParams,
            gamutModel,
            gamutSignature
          );
          if (settings.pigmentLiner.enabled) {
            glLinerSheet = engine.renderLinerSheet(passParams);
          }
          glSketch = engine.renderSketch(passParams);
        } catch {
          if (!engine.isContextLostState()) {
            webglEngineRef.current = null;
            setIsWebGL2Supported(false);
          }
          glWatercolor = undefined;
          glSketch = undefined;
          glLinerSheet = undefined;
        }
      }

      if (workerRef.current) {
        const adjCopy = adjusted.slice().buffer;
        const wcCopy = glWatercolor ? glWatercolor.slice().buffer : undefined;
        const skCopy = glSketch ? glSketch.slice().buffer : undefined;
        const lsCopy = glLinerSheet ? glLinerSheet.slice().buffer : undefined;
        const transferList: Transferable[] = [adjCopy];
        if (wcCopy) transferList.push(wcCopy);
        if (skCopy) transferList.push(skCopy);
        if (lsCopy) transferList.push(lsCopy);

        const msg: WorkerRequest = {
          jobId: nextJob,
          sourceBuffer: adjCopy,
          width: fitted.width,
          height: fitted.height,
          targetMaxDim,
          settings,
          activePigments,
          precomputedAdjustedBuffer: adjCopy,
          precomputedWatercolorBuffer: wcCopy,
          precomputedSketchBuffer: skCopy,
          precomputedLinerSheetBuffer: lsCopy,
        };
        workerRef.current.postMessage(msg, { transfer: transferList });
      } else {
        const raw = runWatercolorPipelineRaw(
          adjusted,
          fitted.width,
          fitted.height,
          settings,
          gamutModel,
          adjusted,
          glWatercolor,
          glSketch,
          glLinerSheet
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

    const proxyTimer = window.setTimeout(() => {
      dispatchRender(560, false);
    }, 16);

    const hqTimer = window.setTimeout(() => {
      dispatchRender(1120, true);
    }, 250);

    return () => {
      window.clearTimeout(proxyTimer);
      window.clearTimeout(hqTimer);
    };
  }, [
    sourceImageData,
    sourceVersion,
    settings,
    activePigments,
    gamutModel,
    gamutSignature,
    qaModeOverrides,
    contextRestoreTick,
  ]);

  const autoLinerByUrbanRef = useRef<boolean>(false);

  const handleUpdateSettings = (patch: Partial<WatercolorSettings>) => {
    if (patch.pigmentLiner !== undefined) {
      autoLinerByUrbanRef.current = false;
    }
    setSettings((prev) => ({ ...prev, ...patch }));
  };

  const handleSelectStylePreset = (presetId: StylePresetId) => {
    const preset = STYLE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    if (presetId !== settings.stylePresetId) {
      setPreviousStyleId(settings.stylePresetId);
    }
    setSettings((prev) => {
      let nextLiner = prev.pigmentLiner;
      if (presetId === 'urban') {
        if (!prev.pigmentLiner.enabled) {
          autoLinerByUrbanRef.current = true;
          nextLiner = { ...prev.pigmentLiner, enabled: true };
        }
      } else if (autoLinerByUrbanRef.current) {
        autoLinerByUrbanRef.current = false;
        nextLiner = { ...prev.pigmentLiner, enabled: false };
      }

      return {
        ...prev,
        stylePresetId: presetId,
        pigmentLiner: nextLiner,
      };
    });
  };

  const handleSwapPreviousStyle = () => {
    if (!previousStyleId || previousStyleId === settings.stylePresetId) return;
    handleSelectStylePreset(previousStyleId);
  };

  const handleTogglePinStyle = (presetId: StylePresetId) => {
    setPinnedStyles((prev) => {
      if (prev.includes(presetId)) {
        return prev.filter((id) => id !== presetId);
      }
      if (prev.length >= 2) {
        return [prev[1], presetId];
      }
      return [...prev, presetId];
    });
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
          recommendedStyleId={recommendedStyleId}
          isDebugQuery={isDebugQuery}
          onSelectStylePreset={handleSelectStylePreset}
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
          isEyedropperEnabled={isEyedropperEnabled}
          onToggleEyedropper={() => setIsEyedropperEnabled((prev) => !prev)}
          onClearPickedColor={() => {
            setEyedropperPoint(null);
            setPickedRgb(null);
          }}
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
          stepMaskMode={stepMaskMode}
          onChangeStepMaskMode={setStepMaskMode}
          onSwitchViewMode={(mode) => {
            setViewMode(mode);
          }}
        />
      )}
    </>
  );

  const viewportProps = {
    sourceImageData,
    outputs,
    isProcessing,
    isHighResReady,
    isWebGL2Supported,
    viewMode,
    onChangeViewMode: setViewMode,
    activeStepIndex,
    onChangeStepIndex: setActiveStepIndex,
    stepMaskMode,
    onChangeStepMaskMode: setStepMaskMode,
    gridMode,
    onChangeGridMode: setGridMode,
    cmGridStepCm: settings.cmGridStepCm,
    onChangeCmGridStep: (step: 1 | 2 | 5) => handleUpdateSettings({ cmGridStepCm: step }),
    gridDark,
    onToggleGridColor: () => setGridDark((d) => !d),
    settings,
    onUpdateSettings: handleUpdateSettings,
    sizeMetrics: outputs?.sizeMetrics ?? null,
    activePigmentCount: activePigments.length,
    isEyedropperEnabled,
    onToggleEyedropper: () => setIsEyedropperEnabled((prev) => !prev),
    eyedropperPoint:
      isEyedropperEnabled && inspectorTab === 'palette' && (isLargeScreen || isMobileSheetOpen)
        ? eyedropperPoint
        : null,
    onPickColor: (normX: number, normY: number, rgb: [number, number, number]) => {
      if (!isEyedropperEnabled) return;
      setEyedropperPoint({ x: normX, y: normY });
      setPickedRgb(rgb);
      setInspectorTab('palette');
      if (window.innerWidth < 1024) {
        setIsMobileSheetOpen(true);
      }
    },
    onOpenCamera: () => setIsCameraOpen(true),
    onUploadFile: handleUploadFile,
    onSelectSample: loadSampleScene,
    activeSampleId,
    onSelectStylePreset: handleSelectStylePreset,
    previousStyleId,
    onSwapPreviousStyle: handleSwapPreviousStyle,
    recommendedStyleId,
    pinnedStyles,
    onTogglePinStyle: handleTogglePinStyle,
    presetThumbnails,
    isHoldingOriginal,
    onSetHoldingOriginal: setIsHoldingOriginal,
  };

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#111827] pb-20 lg:pb-8">
      {/* Strict 3-Zone Top Bar Contract (Painter-focused only) */}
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
              화풍 · 질감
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
                setViewMode('value');
                setInspectorTab('guides');
              }}
              className="hover:text-[#111827] transition-colors whitespace-nowrap shrink-0"
            >
              명암 · 밑그림
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('steps');
                setInspectorTab('guides');
              }}
              className="hover:text-[#111827] transition-colors whitespace-nowrap shrink-0"
            >
              레이어 가이드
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

      {/* Main Studio Workspace (Desktop & Mobile Default) */}
      <main
        id="studio"
        className={`mx-auto max-w-[1440px] px-4 py-4 sm:px-6 sm:py-6 ${
          isMobileSheetOpen ? 'hidden lg:block' : 'block'
        }`}
      >
        {isQaQuery && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs">
            <div className="flex items-center gap-2 text-blue-950">
              <FlaskConical className="h-4 w-4 text-[#1D4ED8]" />
              <span className="font-semibold">
                개발자 수채화 품질 QA 스튜디오 활성화 (?qa=1)
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsQaOpen(true)}
              className="rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700"
            >
              4분할 비교 · 자동 최적화 열기
            </button>
          </div>
        )}
        {isDebugQuery && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs">
            <span className="font-semibold text-amber-900">
              개발자 파이프라인 검증 (?debug=1)
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {([
                [1, 'Pass 1 · 붓결 색면'],
                [2, 'Pass 2 · 번짐·웻엣지'],
                [3, 'Pass 3 · 선화·팔레트'],
                [4, 'Pass 4 · 최종 출력'],
              ] as const).map(([pass, label]) => (
                <button
                  key={pass}
                  type="button"
                  onClick={() => handleUpdateSettings({ debugPass: pass })}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    settings.debugPass === pass
                      ? 'bg-amber-700 text-white'
                      : 'bg-white text-amber-900 border border-amber-200 hover:bg-amber-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          <div className="lg:col-span-7 xl:col-span-8">
            <CanvasViewport {...viewportProps} />
          </div>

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
                <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                <span>화풍 · 크기</span>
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
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <span>명암 · 레이어</span>
              </button>
            </div>

            <div className="p-5 max-h-[calc(100vh-145px)] overflow-y-auto">
              {renderInspectorContent()}
            </div>
          </aside>
        </div>
      </main>

      {/* Mobile Non-Occluding Split Workspace: Live Canvas Top + Parameter Controls Bottom */}
      {isMobileSheetOpen && (
        <div className="fixed inset-x-0 top-0 bottom-14 z-30 flex flex-col bg-[#FAFAFA] lg:hidden">
          <div className="shrink-0 border-b border-zinc-200 bg-white px-3 pt-2 pb-2">
            <CanvasViewport {...viewportProps} compactMobileDock />
          </div>

          <div className="flex min-h-0 flex-1 flex-col bg-white">
            <div className="flex shrink-0 items-center justify-between border-b border-zinc-200 px-4 py-2 bg-zinc-50">
              <span className="text-xs font-semibold text-zinc-900">
                {inspectorTab === 'size'
                  ? '화풍 스타일 · 묘사 밀도 · 화지'
                  : inspectorTab === 'palette'
                  ? '내 팔레트 · 조색 가이드'
                  : '명암 밸류 · 밑그림 · 레이어'}
              </span>
              <button
                type="button"
                onClick={() => setIsMobileSheetOpen(false)}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
              >
                <ChevronDown className="h-3.5 w-3.5" />
                <span>전체 캔버스 보기</span>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-4 py-3">{renderInspectorContent()}</div>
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
          <SlidersHorizontal className="h-5 w-5" />
          <span className="text-[10px]">화풍 · 크기</span>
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
          <Layers className="h-5 w-5" />
          <span className="text-[10px]">명암 · 레이어</span>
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

      {isQaQuery && (
        <Suspense fallback={null}>
          <LazyWatercolorQaModal
            isOpen={isQaOpen}
            onClose={() => setIsQaOpen(false)}
            studioSourceImageData={sourceImageData}
            studioSettings={settings}
            gamutModel={gamutModel}
            gamutSignature={gamutSignature}
            activeOverrides={qaModeOverrides}
            onApplyModeOverride={(modeId, patch) => {
              setQaModeOverrides((prev) => ({ ...prev, [modeId]: patch }));
            }}
            onResetModeOverride={(modeId) => {
              setQaModeOverrides((prev) => {
                const next = { ...prev };
                delete next[modeId];
                return next;
              });
            }}
          />
        </Suspense>
      )}

      <OfflineIndicator />
    </div>
  );
}

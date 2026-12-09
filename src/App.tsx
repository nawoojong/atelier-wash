import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  Layers,
  Palette,
  Pipette,
} from 'lucide-react';
import { CanvasViewport } from './components/CanvasViewport';
import { ExportModal } from './components/ExportModal';
import { EyedropperRecipeCard } from './components/EyedropperRecipeCard';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PaletteSelectorPanel } from './components/PaletteSelectorPanel';
import { ValueAndWashTabs } from './components/ValueAndWashTabs';
import {
  DEFAULT_STUDIO_IMAGE_SRC,
  PALETTE_PRESETS,
  PAPER_SIZE_PRESETS,
  STANDARD_PIGMENTS,
} from './data/pigments';
import {
  CanvasViewMode,
  EyedropperSampleRadius,
  GridOverlayMode,
  MixingRecipe,
  Pigment,
  PinnedColorSample,
} from './types/studio';
import {
  DEFAULT_PAPER_WHITE_RGB,
  estimatePaperWhiteRgb,
  hexToRgb,
  sampleAreaTextureAware,
  srgbToOklab,
} from './utils/colorScience';
import { solveFastMixingRecipe } from './utils/gamutLutBuilder';
import {
  AnalysisWorkerRequest,
  AnalysisWorkerResponse,
  hydrateAnalysisOutputs,
  HydratedAnalysisOutputs,
  runAnalysisPipelineRaw,
} from './workers/analysis.worker';

const STORAGE_CUSTOM_PIGMENTS = 'atelier_wash_v3_custom_pigments';
const STORAGE_ACTIVE_PIGMENTS = 'atelier_wash_v3_active_pigments';
const STORAGE_ACTIVE_PRESET = 'atelier_wash_v3_active_preset';

type InspectorTab = 'palette' | 'eyedropper' | 'value';

/**
 * Pick 3 harmonious, hue-diverse chromatic pigments for the Random 3-Color Challenge,
 * optionally adding Neutral Tint for ink lines and deep darks.
 */
function pickRandomTriadIds(allPigments: Pigment[], includeBlack: boolean): string[] {
  const chromatic = allPigments.filter((p) => {
    if (p.id === 'buff-titanium' || p.id === 'neutral-tint' || p.id === 'paynes-gray' || p.id === 'sepia') {
      return false;
    }
    const [, a, b] = srgbToOklab(...p.rgb);
    return Math.hypot(a, b) > 0.04;
  });

  if (chromatic.length < 3) {
    return allPigments.slice(0, 3).map((p) => p.id);
  }

  // Group into 3 broad hue sectors (Yellow/Orange, Red/Magenta/Violet, Blue/Green)
  const sectorA: Pigment[] = [];
  const sectorB: Pigment[] = [];
  const sectorC: Pigment[] = [];

  for (const p of chromatic) {
    const [, a, b] = srgbToOklab(...p.rgb);
    let deg = (Math.atan2(b, a) * 180) / Math.PI;
    if (deg < 0) deg += 360;
    if (deg >= 45 && deg < 135) {
      sectorA.push(p); // yellows / ochres / warm greens
    } else if (deg >= 315 || deg < 45) {
      sectorB.push(p); // reds / roses / oranges
    } else {
      sectorC.push(p); // blues / cyans / greens / violets
    }
  }

  const pickOne = (list: Pigment[], fallback: Pigment[]) => {
    const src = list.length > 0 ? list : fallback;
    return src[Math.floor(Math.random() * src.length)];
  };

  const first = pickOne(sectorA, chromatic);
  const second = pickOne(
    sectorB.filter((p) => p.id !== first.id),
    chromatic.filter((p) => p.id !== first.id)
  );
  const third = pickOne(
    sectorC.filter((p) => p.id !== first.id && p.id !== second.id),
    chromatic.filter((p) => p.id !== first.id && p.id !== second.id)
  );

  const ids = [first.id, second.id, third.id];
  if (includeBlack) {
    const blackPigment =
      allPigments.find((p) => p.id === 'neutral-tint') ??
      allPigments.find((p) => p.id === 'paynes-gray');
    if (blackPigment && !ids.includes(blackPigment.id)) {
      ids.push(blackPigment.id);
    }
  }
  return ids;
}

export default function App() {
  const [customPigments, setCustomPigments] = useState<Pigment[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_CUSTOM_PIGMENTS);
      return raw ? (JSON.parse(raw) as Pigment[]) : [];
    } catch {
      return [];
    }
  });

  const [activePresetId, setActivePresetId] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_ACTIVE_PRESET) || PALETTE_PRESETS[0].id;
    } catch {
      return PALETTE_PRESETS[0].id;
    }
  });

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

  const [includeBlackInChallenge, setIncludeBlackInChallenge] = useState<boolean>(false);

  const allPigments = useMemo(
    () => [...STANDARD_PIGMENTS, ...customPigments],
    [customPigments]
  );

  const activePigments = useMemo(
    () => allPigments.filter((p) => activePigmentIds.includes(p.id)),
    [allPigments, activePigmentIds]
  );

  const activePaletteLabel = useMemo(() => {
    if (activePresetId === 'all') return `전체 물감 (${activePigments.length}색)`;
    if (activePresetId === 'random-challenge') {
      return `랜덤 3색 챌린지 (${activePigments.length}색)`;
    }
    const found = PALETTE_PRESETS.find((p) => p.id === activePresetId);
    return found ? found.badgeKo : `커스텀 (${activePigments.length}색)`;
  }, [activePresetId, activePigments.length]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CUSTOM_PIGMENTS, JSON.stringify(customPigments));
      localStorage.setItem(STORAGE_ACTIVE_PIGMENTS, JSON.stringify(activePigmentIds));
      localStorage.setItem(STORAGE_ACTIVE_PRESET, activePresetId);
    } catch {
      // ignore storage errors
    }
  }, [customPigments, activePigmentIds, activePresetId]);

  // View & Analysis State
  const [viewMode, setViewMode] = useState<CanvasViewMode>('limited');
  const [notanColorMode, setNotanColorMode] = useState<'grayscale' | 'color'>('grayscale');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('palette');
  const [isMobileSheetOpen, setIsMobileSheetOpen] = useState(false);

  const [paletteBlendPercent, setPaletteBlendPercent] = useState<number>(100);
  const [quickWashPreviewEnabled, setQuickWashPreviewEnabled] = useState<boolean>(false);
  const [isHoldingOriginal, setIsHoldingOriginal] = useState<boolean>(false);

  // Composition Grid & Paper Size
  const [gridMode, setGridMode] = useState<GridOverlayMode>('thirds');
  const [paperPresetId, setPaperPresetId] = useState<string>('f4');
  const [cmGridStepCm, setCmGridStepCm] = useState<1 | 2 | 5>(2);
  const [gridDark, setGridDark] = useState<boolean>(false);

  const activePaperPreset =
    PAPER_SIZE_PRESETS.find((p) => p.id === paperPresetId) ?? PAPER_SIZE_PRESETS[3];

  // Source Image & Paper White Calibration (W_paper)
  const [sourceImageData, setSourceImageData] = useState<ImageData | null>(null);
  const [autoPaperWhiteRgb, setAutoPaperWhiteRgb] =
    useState<[number, number, number]>(DEFAULT_PAPER_WHITE_RGB);
  const [paperWhiteRgb, setPaperWhiteRgb] =
    useState<[number, number, number]>(DEFAULT_PAPER_WHITE_RGB);
  const [isPickingPaperWhite, setIsPickingPaperWhite] = useState<boolean>(false);

  // Analysis Outputs
  const [outputs, setOutputs] = useState<HydratedAnalysisOutputs | null>(null);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);

  // Eyedropper & 5-Pin System
  const [isEyedropperEnabled, setIsEyedropperEnabled] = useState<boolean>(true);
  const [sampleRadius, setSampleRadius] = useState<EyedropperSampleRadius>(11);
  const [hoveredRecipe, setHoveredRecipe] = useState<MixingRecipe | null>(null);
  const [pinnedSamples, setPinnedSamples] = useState<PinnedColorSample[]>([]);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [inspectedDominantOverride, setInspectedDominantOverride] =
    useState<MixingRecipe | null>(null);

  const [isExportOpen, setIsExportOpen] = useState(false);

  // Spacebar Hold-to-Compare
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'Space' &&
        !e.repeat &&
        !(
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement ||
          e.target instanceof HTMLSelectElement
        )
      ) {
        e.preventDefault();
        setIsHoldingOriginal(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setIsHoldingOriginal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const ingestDrawableAsSource = useCallback((drawable: HTMLImageElement | HTMLCanvasElement) => {
    const rawW = drawable instanceof HTMLImageElement ? drawable.naturalWidth : drawable.width;
    const rawH = drawable instanceof HTMLImageElement ? drawable.naturalHeight : drawable.height;
    if (!rawW || !rawH) return;

    const MAX_DIM = 1400;
    const scale = Math.min(1, MAX_DIM / Math.max(rawW, rawH));
    const w = Math.max(120, Math.round(rawW * scale));
    const h = Math.max(120, Math.round(rawH * scale));

    const offscreen = document.createElement('canvas');
    offscreen.width = w;
    offscreen.height = h;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(drawable, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);

    const estPaper = estimatePaperWhiteRgb(imgData.data, w, h);
    setAutoPaperWhiteRgb(estPaper);
    setPaperWhiteRgb(estPaper);
    setIsPickingPaperWhite(false);
    setSourceImageData(imgData);
    setPinnedSamples([]);
    setSelectedPinId(null);
    setHoveredRecipe(null);
    setInspectedDominantOverride(null);
    setQuickWashPreviewEnabled(false);
  }, []);

  // Load initial clean studio canvas on mount without cluttering UI with a sample menu
  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => ingestDrawableAsSource(img);
    img.src = DEFAULT_STUDIO_IMAGE_SRC;
  }, [ingestDrawableAsSource]);

  const handleUploadFile = useCallback(
    (file: File) => {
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

  // Web Worker setup
  const workerRef = useRef<Worker | null>(null);
  const jobIdRef = useRef<number>(0);

  useEffect(() => {
    if (typeof Worker === 'undefined') return;
    try {
      const worker = new Worker(new URL('./workers/analysis.worker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = (e: MessageEvent<AnalysisWorkerResponse>) => {
        const res = e.data;
        if (res.jobId < jobIdRef.current) return;
        const hydrated = hydrateAnalysisOutputs(res);
        setOutputs(hydrated);
        setIsProcessing(false);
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

    const nextJob = ++jobIdRef.current;
    setIsProcessing(true);

    const timer = window.setTimeout(() => {
      const copyBuf = new Uint8ClampedArray(sourceImageData.data).buffer;
      const req: AnalysisWorkerRequest = {
        jobId: nextJob,
        sourceBuffer: copyBuf,
        width: sourceImageData.width,
        height: sourceImageData.height,
        activePigments,
        allPigments,
        paperWhiteRgb,
        quickWashPreviewEnabled,
        paletteBlendStrength: paletteBlendPercent / 100,
      };

      if (workerRef.current) {
        workerRef.current.postMessage(req, { transfer: [copyBuf] });
      } else {
        const raw = runAnalysisPipelineRaw(req);
        if (nextJob >= jobIdRef.current) {
          setOutputs(hydrateAnalysisOutputs(raw));
          setIsProcessing(false);
        }
      }
    }, 12);

    return () => window.clearTimeout(timer);
  }, [
    sourceImageData,
    activePigments,
    allPigments,
    paperWhiteRgb,
    quickWashPreviewEnabled,
    paletteBlendPercent,
  ]);

  useEffect(() => {
    if (!outputs?.lutModel) return;
    setPinnedSamples((prev) =>
      prev.map((pin) => ({
        ...pin,
        recipe: solveFastMixingRecipe(pin.sampledRgb, outputs.lutModel),
      }))
    );
  }, [outputs?.lutModel]);

  const sampleImageAt = useCallback(
    (normX: number, normY: number): [number, number, number] | null => {
      const target = outputs?.workingSourceData ?? sourceImageData;
      if (!target) return null;
      return sampleAreaTextureAware(
        target.data,
        target.width,
        target.height,
        normX,
        normY,
        sampleRadius
      );
    },
    [outputs?.workingSourceData, sourceImageData, sampleRadius]
  );

  const handleHoverColor = useCallback(
    (normX: number, normY: number) => {
      if (!outputs?.lutModel) return;
      const rgb = sampleImageAt(normX, normY);
      if (!rgb) return;
      setHoveredRecipe(solveFastMixingRecipe(rgb, outputs.lutModel));
    },
    [outputs?.lutModel, sampleImageAt]
  );

  const handlePinColor = useCallback(
    (normX: number, normY: number) => {
      if (!outputs?.lutModel) return;
      const rgb = sampleImageAt(normX, normY);
      if (!rgb) return;
      const recipe = solveFastMixingRecipe(rgb, outputs.lutModel);
      const newPinId = `pin-${Date.now()}`;

      setPinnedSamples((prev) => {
        const trimmed = prev.length >= 5 ? prev.slice(1) : prev;
        return [
          ...trimmed,
          {
            id: newPinId,
            index: trimmed.length + 1,
            normX,
            normY,
            sampledRgb: rgb,
            recipe,
          },
        ].map((p, i) => ({ ...p, index: i + 1 }));
      });
      setSelectedPinId(newPinId);
      setInspectedDominantOverride(null);
      setInspectorTab('eyedropper');
      if (window.innerWidth < 1024) {
        setIsMobileSheetOpen(true);
      }
    },
    [outputs?.lutModel, sampleImageAt]
  );

  const handlePickPaperWhite = useCallback(
    (normX: number, normY: number) => {
      const target = outputs?.workingSourceData ?? sourceImageData;
      if (!target) return;
      const rgb = sampleAreaTextureAware(target.data, target.width, target.height, normX, normY, 7);
      setPaperWhiteRgb(rgb);
      setIsPickingPaperWhite(false);
    },
    [outputs?.workingSourceData, sourceImageData]
  );

  const handleSelectPreset = (presetId: string) => {
    const preset = PALETTE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setActivePresetId(presetId);
    setActivePigmentIds(preset.pigmentIds);
  };

  const handleRollRandomTriad = (includeBlack: boolean) => {
    const rolled = pickRandomTriadIds(allPigments, includeBlack);
    setActivePresetId('random-challenge');
    setActivePigmentIds(rolled);
  };

  const handleToggleIncludeBlackInChallenge = () => {
    const next = !includeBlackInChallenge;
    setIncludeBlackInChallenge(next);
    if (activePresetId === 'random-challenge') {
      const blackId =
        allPigments.find((p) => p.id === 'neutral-tint')?.id ??
        allPigments.find((p) => p.id === 'paynes-gray')?.id;
      if (blackId) {
        setActivePigmentIds((prev) => {
          if (next) return prev.includes(blackId) ? prev : [...prev, blackId];
          const filtered = prev.filter((id) => id !== blackId);
          return filtered.length > 0 ? filtered : prev;
        });
      }
    }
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
      tintStrength: 1.0,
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
      {inspectorTab === 'palette' && (
        <PaletteSelectorPanel
          allPigments={allPigments}
          activePigmentIds={activePigmentIds}
          activePresetId={activePresetId}
          paletteBlendPercent={paletteBlendPercent}
          onChangePaletteBlend={setPaletteBlendPercent}
          showGamutWarning={viewMode === 'gamut'}
          onToggleGamutWarning={() =>
            setViewMode((m) => (m === 'gamut' ? 'limited' : 'gamut'))
          }
          gamutSummary={outputs?.gamutSummary ?? null}
          paperWhiteRgb={paperWhiteRgb}
          isPickingPaperWhite={isPickingPaperWhite}
          onTogglePickPaperWhite={() => setIsPickingPaperWhite((v) => !v)}
          onResetAutoPaperWhite={() => {
            setPaperWhiteRgb(autoPaperWhiteRgb);
            setIsPickingPaperWhite(false);
          }}
          onSelectPreset={handleSelectPreset}
          onRollRandomTriad={handleRollRandomTriad}
          includeBlackInChallenge={includeBlackInChallenge}
          onToggleIncludeBlackInChallenge={handleToggleIncludeBlackInChallenge}
          onTogglePigment={handleTogglePigment}
          onAddCustomPigment={handleAddCustomPigment}
          onRemoveCustomPigment={handleRemoveCustomPigment}
          onSelectAllPigments={() => {
            setActivePresetId('all');
            setActivePigmentIds(allPigments.map((p) => p.id));
          }}
        />
      )}

      {inspectorTab === 'eyedropper' && (
        <EyedropperRecipeCard
          hoveredRecipe={hoveredRecipe}
          pinnedSamples={pinnedSamples}
          selectedPinId={selectedPinId}
          onSelectPin={(id) => {
            setSelectedPinId(id);
            setInspectedDominantOverride(null);
          }}
          onRemovePin={(id) => {
            setPinnedSamples((prev) =>
              prev.filter((p) => p.id !== id).map((p, idx) => ({ ...p, index: idx + 1 }))
            );
            if (selectedPinId === id) setSelectedPinId(null);
          }}
          onClearAllPins={() => {
            setPinnedSamples([]);
            setSelectedPinId(null);
          }}
          sampleRadius={sampleRadius}
          onChangeSampleRadius={setSampleRadius}
          isEyedropperEnabled={isEyedropperEnabled}
          onToggleEyedropper={() => setIsEyedropperEnabled((v) => !v)}
          dominantSwatches={outputs?.dominantSwatches ?? []}
          onInspectDominantSwatch={(recipe) => {
            setInspectedDominantOverride(recipe);
          }}
          inspectedOverride={inspectedDominantOverride}
        />
      )}

      {inspectorTab === 'value' && (
        <ValueAndWashTabs
          viewMode={viewMode}
          onChangeViewMode={setViewMode}
          notanColorMode={notanColorMode}
          onChangeNotanColorMode={setNotanColorMode}
          washStages={outputs?.washStages ?? []}
        />
      )}
    </>
  );

  const viewportProps = {
    sourceImageData,
    outputs,
    isProcessing,
    viewMode,
    onChangeViewMode: setViewMode,
    notanColorMode,
    onChangeNotanColorMode: setNotanColorMode,
    activePaletteLabel,
    activePigmentCount: activePigments.length,
    isHoldingOriginal,
    onSetHoldingOriginal: setIsHoldingOriginal,
    quickWashPreviewEnabled,
    onToggleQuickWashPreview: () => setQuickWashPreviewEnabled((v) => !v),
    isEyedropperEnabled,
    onToggleEyedropper: () => setIsEyedropperEnabled((v) => !v),
    isPickingPaperWhite,
    pinnedSamples,
    selectedPinId,
    onHoverColor: handleHoverColor,
    onHoverLeave: () => setHoveredRecipe(null),
    onPinColor: handlePinColor,
    onSelectPin: (id: string) => {
      setSelectedPinId(id);
      setInspectedDominantOverride(null);
      setInspectorTab('eyedropper');
    },
    onPickPaperWhite: handlePickPaperWhite,
    gridMode,
    onChangeGridMode: setGridMode,
    paperPresetId,
    paperWidthCm: activePaperPreset.widthCm,
    paperHeightCm: activePaperPreset.heightCm,
    onSelectPaperPreset: setPaperPresetId,
    cmGridStepCm,
    onChangeCmGridStep: setCmGridStepCm,
    gridDark,
    onToggleGridColor: () => setGridDark((d) => !d),
    onUploadFile: handleUploadFile,
  };

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#111827] pb-20 lg:pb-8">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-4 py-3 sm:px-6">
          <a
            href="#studio"
            onClick={(e) => {
              e.preventDefault();
              setViewMode('limited');
            }}
            className="font-display text-lg font-bold tracking-tight text-[#111827] whitespace-nowrap shrink-0"
          >
            Atelier Wash
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-600">
            <button
              type="button"
              onClick={() => {
                setViewMode('limited');
                setInspectorTab('palette');
              }}
              className="hover:text-[#111827] transition-colors whitespace-nowrap shrink-0"
            >
              제한 팔레트
            </button>
            <button
              type="button"
              onClick={() => {
                setInspectorTab('eyedropper');
                setIsEyedropperEnabled(true);
              }}
              className="hover:text-[#111827] transition-colors whitespace-nowrap shrink-0"
            >
              조색 스포이드
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('notan3');
                setInspectorTab('value');
              }}
              className="hover:text-[#111827] transition-colors whitespace-nowrap shrink-0"
            >
              계조 분석
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('wash1');
                setInspectorTab('value');
              }}
              className="hover:text-[#111827] transition-colors whitespace-nowrap shrink-0"
            >
              워시 순서
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setIsExportOpen(true)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#111827] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-zinc-800 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>작화 시트 저장</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Studio Workspace */}
      <main
        id="studio"
        className={`mx-auto max-w-[1440px] px-4 py-4 sm:px-6 sm:py-6 ${
          isMobileSheetOpen ? 'hidden lg:block' : 'block'
        }`}
      >
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          <div className="lg:col-span-7 xl:col-span-8">
            <CanvasViewport {...viewportProps} />
          </div>

          <aside className="hidden lg:block lg:col-span-5 xl:col-span-4 rounded-2xl border border-zinc-200 bg-white">
            <div className="grid grid-cols-3 gap-1 border-b border-zinc-200 p-1.5 bg-zinc-50 rounded-t-2xl">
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
                <span>제한 팔레트</span>
              </button>

              <button
                type="button"
                onClick={() => setInspectorTab('eyedropper')}
                className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  inspectorTab === 'eyedropper'
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <Pipette className="h-3.5 w-3.5 shrink-0" />
                <span>조색 스포이드</span>
              </button>

              <button
                type="button"
                onClick={() => setInspectorTab('value')}
                className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  inspectorTab === 'value'
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <span>계조 · 워시</span>
              </button>
            </div>

            <div className="p-5 max-h-[calc(100vh-145px)] overflow-y-auto">
              {renderInspectorContent()}
            </div>
          </aside>
        </div>
      </main>

      {/* Mobile Non-Occluding Split Dock */}
      {isMobileSheetOpen && (
        <div className="fixed inset-x-0 top-0 bottom-14 z-30 flex flex-col bg-[#FAFAFA] lg:hidden">
          <div className="shrink-0 border-b border-zinc-200 bg-white px-3 pt-2 pb-2">
            <CanvasViewport {...viewportProps} compactMobileDock />
          </div>

          <div className="flex min-h-0 flex-1 flex-col bg-white">
            <div className="flex shrink-0 items-center justify-between border-b border-zinc-200 px-4 py-2 bg-zinc-50">
              <span className="text-xs font-semibold text-zinc-900">
                {inspectorTab === 'palette'
                  ? '제한 팔레트 · 종이 여백 보정'
                  : inspectorTab === 'eyedropper'
                  ? '실시간 스포이드 조색 인스펙터'
                  : '명암 계조 · 4단계 워시 순서'}
              </span>
              <button
                type="button"
                onClick={() => setIsMobileSheetOpen(false)}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
              >
                <ChevronDown className="h-3.5 w-3.5" />
                <span>메뉴 숨기기</span>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-4 py-3">{renderInspectorContent()}</div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Nav (Clean 3-Tab Studio Bar without Camera) */}
      <nav
        aria-label="모바일 스튜디오 메뉴"
        className="fixed bottom-0 left-0 right-0 z-50 grid h-14 grid-cols-3 border-t border-zinc-200 bg-white/95 backdrop-blur-md lg:hidden"
      >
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
          <span className="text-[10px]">제한 팔레트</span>
        </button>

        <button
          type="button"
          onClick={() => openMobileTab('eyedropper')}
          className={`flex flex-col items-center justify-center gap-0.5 ${
            isMobileSheetOpen && inspectorTab === 'eyedropper'
              ? 'text-[#1D4ED8] font-semibold'
              : 'text-zinc-600'
          }`}
        >
          <Pipette className="h-5 w-5" />
          <span className="text-[10px]">조색 스포이드</span>
        </button>

        <button
          type="button"
          onClick={() => openMobileTab('value')}
          className={`flex flex-col items-center justify-center gap-0.5 ${
            isMobileSheetOpen && inspectorTab === 'value'
              ? 'text-[#1D4ED8] font-semibold'
              : 'text-zinc-600'
          }`}
        >
          <Layers className="h-5 w-5" />
          <span className="text-[10px]">계조 · 워시</span>
        </button>
      </nav>

      {/* Export Modal */}
      <ExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        outputs={outputs}
        activePigments={activePigments}
        activePaletteLabel={activePaletteLabel}
        pinnedSamples={pinnedSamples}
        paperWidthCm={activePaperPreset.widthCm}
        paperHeightCm={activePaperPreset.heightCm}
        cmGridStepCm={cmGridStepCm}
        gridMode={gridMode}
      />

      <OfflineIndicator />
    </div>
  );
}

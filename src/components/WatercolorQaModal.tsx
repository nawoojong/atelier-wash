import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FlaskConical,
  Play,
  RotateCcw,
  Square,
  Upload,
  X,
} from 'lucide-react';
import modePresetsJson from '../config/mode_presets.json';
import { MODE_SHADER_CONFIGS, PALETTE_PRESETS, SAMPLE_SCENES } from '../data/pigments';
import {
  ModeShaderConfig,
  WatercolorModeId,
  WatercolorSettings,
} from '../types/studio';
import { PaletteGamutModel } from '../utils/colorScience';
import { applyPreAdjustments, resizeRgba } from '../utils/watercolorEngine';
import {
  alignGoldenAndActual,
  buildErrorHeatmapRgba,
  evaluateWatercolorQuality,
  fitCenterCropRgba,
  WatercolorEvalResult,
} from '../utils/watercolorMetrics';
import {
  OPTIMIZABLE_PARAM_SPECS,
  OptimizableParamVector,
  OptimizationProgress,
  OptimizationResult,
  runHybridOptimization,
} from '../utils/watercolorOptimizer';
import { WebGLWatercolorEngine } from '../utils/webglWatercolor';

interface WatercolorQaModalProps {
  isOpen: boolean;
  onClose: () => void;
  studioSourceImageData: ImageData | null;
  studioSettings: WatercolorSettings;
  gamutModel: PaletteGamutModel;
  gamutSignature: string;
  activeOverrides: Partial<Record<WatercolorModeId, Partial<ModeShaderConfig>>>;
  onApplyModeOverride: (modeId: WatercolorModeId, patch: Partial<ModeShaderConfig>) => void;
  onResetModeOverride: (modeId: WatercolorModeId) => void;
}

interface RawImageBuffer {
  label: string;
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

const BUILTIN_URBAN_GOLDENS = [
  {
    id: 'sample_02',
    sampleId: 'botanical-still-life',
    buttonLabel: '어반 골든 #2 (정물)',
    goldenUrl: '/assets/aistudio/sample_02_golden_5b54a018.PNG',
    goldenName: 'sample_02_golden.png',
  },
  {
    id: 'sample_03',
    sampleId: 'coastal-harbor',
    buttonLabel: '어반 골든 #3 (항구)',
    goldenUrl: '/assets/aistudio/sample_03_golden_d3f11d13.PNG',
    goldenName: 'sample_03_golden.png',
  },
] as const;

function drawRgbaToCanvas(
  canvas: HTMLCanvasElement | null,
  rgba: Uint8ClampedArray,
  width: number,
  height: number
) {
  if (!canvas || width <= 0 || height <= 0) return;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
}

function loadImageElementFromUrl(src: string): Promise<RawImageBuffer> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const maxDim = 1024;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(64, Math.round(img.naturalWidth * scale));
      const h = Math.max(64, Math.round(img.naturalHeight * scale));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      if (!ctx) {
        reject(new Error('2D context unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      resolve({ label: src, width: w, height: h, data: imgData.data });
    };
    img.onerror = () => reject(new Error('이미지 로드에 실패했습니다.'));
    img.src = src;
  });
}

function pickOptimizableVector(cfg: ModeShaderConfig, patch?: Partial<ModeShaderConfig>): OptimizableParamVector {
  const merged = patch ? { ...cfg, ...patch } : cfg;
  return {
    smoothRadiusPx: merged.smoothRadiusPx,
    edgeThreshold: merged.edgeThreshold,
    anisotropyStrength: merged.anisotropyStrength,
    warpDisplacementPx: merged.warpDisplacementPx,
    wetEdgeStrength: merged.wetEdgeStrength,
    inkLineStrength: merged.inkLineStrength,
    saturationBoost: merged.saturationBoost,
  };
}

export const WatercolorQaModal: React.FC<WatercolorQaModalProps> = ({
  isOpen,
  onClose,
  studioSourceImageData,
  studioSettings,
  gamutModel,
  gamutSignature,
  activeOverrides,
  onApplyModeOverride,
  onResetModeOverride,
}) => {
  const [qaModeId, setQaModeId] = useState<WatercolorModeId>(studioSettings.stylePresetId);
  const [sourceChoice, setSourceChoice] = useState<string>('studio');
  const [usePaletteCast, setUsePaletteCast] = useState<boolean>(false);
  const [enableLiner, setEnableLiner] = useState<boolean>(false);

  const [inputBuffer, setInputBuffer] = useState<RawImageBuffer | null>(null);
  const [goldenBuffer, setGoldenBuffer] = useState<RawImageBuffer | null>(null);
  const [goldenFileName, setGoldenFileName] = useState<string | null>(null);
  const [evalResult, setEvalResult] = useState<WatercolorEvalResult | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  const [isOptimizing, setIsOptimizing] = useState<boolean>(false);
  const [optimizeBothUrban, setOptimizeBothUrban] = useState<boolean>(false);
  const [optProgress, setOptProgress] = useState<OptimizationProgress | null>(null);
  const [optResult, setOptResult] = useState<OptimizationResult | null>(null);
  const cancelOptRef = useRef<boolean>(false);

  const inputCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const goldenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const actualCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const heatmapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const qaEngineRef = useRef<WebGLWatercolorEngine | null>(null);
  const goldenUploadRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setQaModeId(studioSettings.stylePresetId);
  }, [studioSettings.stylePresetId]);

  useEffect(() => {
    if (!isOpen) return;
    try {
      qaEngineRef.current = new WebGLWatercolorEngine();
    } catch {
      setRenderError('이 브라우저에서 WebGL2 QA 엔진을 초기화할 수 없습니다.');
    }
    return () => {
      cancelOptRef.current = true;
      qaEngineRef.current?.dispose();
      qaEngineRef.current = null;
    };
  }, [isOpen]);

  // Load selected test input buffer (current studio image or sample scene)
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const loadInput = async () => {
      setRenderError(null);
      if (sourceChoice === 'studio' && studioSourceImageData) {
        const resized = resizeRgba(
          studioSourceImageData.data,
          studioSourceImageData.width,
          studioSourceImageData.height,
          1024
        );
        if (!active) return;
        setInputBuffer({
          label: '현재 스튜디오 사진',
          width: resized.width,
          height: resized.height,
          data: resized.data,
        });
        return;
      }

      const scene = SAMPLE_SCENES.find((s) => s.id === sourceChoice) ?? SAMPLE_SCENES[0];
      try {
        const loaded = await loadImageElementFromUrl(scene.src);
        if (!active) return;
        setInputBuffer({ ...loaded, label: scene.titleKo });
      } catch (err) {
        if (!active) return;
        setRenderError(err instanceof Error ? err.message : '샘플 로드 실패');
      }
    };
    void loadInput();
    return () => {
      active = false;
    };
  }, [isOpen, sourceChoice, studioSourceImageData]);

  const activeModeConfig = useMemo(
    () => MODE_SHADER_CONFIGS.find((m) => m.id === qaModeId) ?? MODE_SHADER_CONFIGS[0],
    [qaModeId]
  );

  const currentTrialVector = useMemo(
    () =>
      optResult?.modeId === qaModeId
        ? optResult.bestParams
        : pickOptimizableVector(activeModeConfig, activeOverrides[qaModeId]),
    [activeModeConfig, activeOverrides, optResult, qaModeId]
  );

  const buildEvalSettings = useCallback(
    (modeId: WatercolorModeId): WatercolorSettings => ({
      ...studioSettings,
      stylePresetId: modeId,
      detailOffset: 0,
      brushOffset: 0,
      paletteRemapStrength: usePaletteCast ? 58 : 0,
      pigmentLiner: {
        ...studioSettings.pigmentLiner,
        enabled: enableLiner,
      },
      debugPass: 4,
    }),
    [enableLiner, studioSettings, usePaletteCast]
  );

  // Re-render 4-panel preview whenever input, golden reference, mode, overrides, or toggles change
  const evaluateCurrentView = useCallback(() => {
    if (!isOpen || !inputBuffer || !qaEngineRef.current) return;
    try {
      const adjusted = applyPreAdjustments(
        inputBuffer.data,
        inputBuffer.width,
        inputBuffer.height,
        {
          ...studioSettings,
          preShadowLift: 28,
          preHighlightCompress: 24,
          preLocalContrast: 22,
        }
      );

      const passSettings = buildEvalSettings(qaModeId);
      const rendered = qaEngineRef.current.render(
        adjusted,
        {
          sourceKey: `qa-${sourceChoice}-${inputBuffer.width}x${inputBuffer.height}`,
          width: inputBuffer.width,
          height: inputBuffer.height,
          brushScaleRatio: 1.0,
          settings: passSettings,
          modeOverride: currentTrialVector,
        },
        gamutModel,
        gamutSignature
      );

      const refBuf = goldenBuffer ?? {
        label: '원본 전처리 기준(미업로드 시 자가 점검)',
        width: inputBuffer.width,
        height: inputBuffer.height,
        data: adjusted,
      };

      const aligned = alignGoldenAndActual(
        refBuf.data,
        refBuf.width,
        refBuf.height,
        rendered,
        inputBuffer.width,
        inputBuffer.height,
        768
      );

      const alignedInput = fitCenterCropRgba(
        adjusted,
        inputBuffer.width,
        inputBuffer.height,
        aligned.width,
        aligned.height
      );

      const metrics = evaluateWatercolorQuality(
        aligned.golden,
        aligned.actual,
        aligned.width,
        aligned.height,
        qaModeId
      );
      const heatmap = buildErrorHeatmapRgba(
        aligned.golden,
        aligned.actual,
        aligned.width,
        aligned.height
      );

      drawRgbaToCanvas(inputCanvasRef.current, alignedInput, aligned.width, aligned.height);
      drawRgbaToCanvas(goldenCanvasRef.current, aligned.golden, aligned.width, aligned.height);
      drawRgbaToCanvas(actualCanvasRef.current, aligned.actual, aligned.width, aligned.height);
      drawRgbaToCanvas(heatmapCanvasRef.current, heatmap, aligned.width, aligned.height);

      setEvalResult(metrics);
      setRenderError(null);
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : 'QA 렌더링 중 오류가 발생했습니다.');
    }
  }, [
    buildEvalSettings,
    currentTrialVector,
    gamutModel,
    gamutSignature,
    goldenBuffer,
    inputBuffer,
    isOpen,
    qaModeId,
    sourceChoice,
    studioSettings,
  ]);

  useEffect(() => {
    evaluateCurrentView();
  }, [evaluateCurrentView]);

  const handleUploadGolden = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    loadImageElementFromUrl(url)
      .then((buf) => {
        setGoldenBuffer(buf);
        setGoldenFileName(file.name);
        setOptResult(null);
      })
      .catch((err) => {
        setRenderError(err instanceof Error ? err.message : '정답지 이미지 로드 실패');
      })
      .finally(() => {
        URL.revokeObjectURL(url);
        e.target.value = '';
      });
  };

  const handleLoadBuiltinUrbanGolden = async (itemId: 'sample_02' | 'sample_03') => {
    const preset = BUILTIN_URBAN_GOLDENS.find((g) => g.id === itemId);
    if (!preset) return;
    try {
      setRenderError(null);
      setQaModeId('urban');
      setSourceChoice(preset.sampleId);
      setEnableLiner(true);
      setOptimizeBothUrban(true);
      const buf = await loadImageElementFromUrl(preset.goldenUrl);
      setGoldenBuffer(buf);
      setGoldenFileName(preset.goldenName);
      setOptResult(null);
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : '내장 골든 이미지 로드 실패');
    }
  };

  const handleRunOptimization = async () => {
    if (!inputBuffer || !qaEngineRef.current || isOptimizing) return;
    cancelOptRef.current = false;
    setIsOptimizing(true);
    setOptResult(null);

    try {
      const preOpts = {
        ...studioSettings,
        preShadowLift: 28,
        preHighlightCompress: 24,
        preLocalContrast: 22,
      };

      const pairEntries: Array<{
        key: string;
        coarseAdj: Uint8ClampedArray;
        coarseW: number;
        coarseH: number;
        coarseGolden: Uint8ClampedArray;
        fineAdj: Uint8ClampedArray;
        fineW: number;
        fineH: number;
        fineGolden: Uint8ClampedArray;
      }> = [];

      const preparePair = (
        key: string,
        src: RawImageBuffer,
        ref: RawImageBuffer
      ) => {
        const cIn = resizeRgba(src.data, src.width, src.height, 512);
        const fIn = resizeRgba(src.data, src.width, src.height, 768);
        return {
          key,
          coarseAdj: applyPreAdjustments(cIn.data, cIn.width, cIn.height, preOpts),
          coarseW: cIn.width,
          coarseH: cIn.height,
          coarseGolden: fitCenterCropRgba(ref.data, ref.width, ref.height, cIn.width, cIn.height),
          fineAdj: applyPreAdjustments(fIn.data, fIn.width, fIn.height, preOpts),
          fineW: fIn.width,
          fineH: fIn.height,
          fineGolden: fitCenterCropRgba(ref.data, ref.width, ref.height, fIn.width, fIn.height),
        };
      };

      if (optimizeBothUrban && qaModeId === 'urban') {
        for (const item of BUILTIN_URBAN_GOLDENS) {
          const scene = SAMPLE_SCENES.find((s) => s.id === item.sampleId);
          if (!scene) continue;
          const [inBuf, gBuf] = await Promise.all([
            loadImageElementFromUrl(scene.src),
            loadImageElementFromUrl(item.goldenUrl),
          ]);
          pairEntries.push(preparePair(item.id, inBuf, gBuf));
        }
      }

      if (pairEntries.length === 0) {
        const refRaw = goldenBuffer ?? {
          label: '원본 전처리 기준',
          width: inputBuffer.width,
          height: inputBuffer.height,
          data: applyPreAdjustments(inputBuffer.data, inputBuffer.width, inputBuffer.height, preOpts),
        };
        pairEntries.push(preparePair(sourceChoice, inputBuffer, refRaw));
      }

      let evalIdx = 0;
      const evalSettings = buildEvalSettings(qaModeId);
      const result = await runHybridOptimization({
        modeId: qaModeId,
        initialParams: currentTrialVector,
        coarseCount: 80,
        fineCount: 120,
        evaluateFn: async (vec, stage) => {
          if (cancelOptRef.current) return 999;
          const engine = qaEngineRef.current;
          if (!engine) return 999;
          const isCoarse = stage === 'coarse';

          let totalLoss = 0;
          for (const pair of pairEntries) {
            const buf = isCoarse ? pair.coarseAdj : pair.fineAdj;
            const w = isCoarse ? pair.coarseW : pair.fineW;
            const h = isCoarse ? pair.coarseH : pair.fineH;
            const gBuf = isCoarse ? pair.coarseGolden : pair.fineGolden;

            const out = engine.render(
              buf,
              {
                sourceKey: `qa-opt-${stage}-${pair.key}`,
                width: w,
                height: h,
                brushScaleRatio: 1.0,
                settings: evalSettings,
                modeOverride: vec,
              },
              gamutModel,
              gamutSignature
            );

            const res = evaluateWatercolorQuality(gBuf, out, w, h, qaModeId);
            totalLoss += res.totalLoss;
          }

          evalIdx++;
          if (evalIdx % 2 === 0) {
            await new Promise<void>((r) => window.setTimeout(r, 0));
          }
          return totalLoss / pairEntries.length;
        },
        onProgress: (prog) => {
          setOptProgress(prog);
        },
      });

      if (!cancelOptRef.current) {
        setOptResult(result);
        onApplyModeOverride(qaModeId, result.bestParams);
      }
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : '최적화 실행 실패');
    } finally {
      setIsOptimizing(false);
    }
  };

  const handleDownloadPresetJson = () => {
    const merged: Record<string, unknown> = { ...modePresetsJson };
    for (const m of MODE_SHADER_CONFIGS) {
      const override =
        m.id === qaModeId && optResult?.modeId === qaModeId
          ? optResult.bestParams
          : activeOverrides[m.id];
      const existing = (merged[m.id] as Record<string, number>) ?? {};
      merged[m.id] = override ? { ...existing, ...override } : existing;
    }

    const blob = new Blob([JSON.stringify(merged, null, 2) + '\n'], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mode_presets.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!isOpen) return null;

  const diag = evalResult?.diagnostics;
  const hasBlueCastAlert = diag ? diag.meanDeltaB < -1.8 : false;
  const hasDarkLiftAlert = diag ? diag.darkP5Lift > 0.04 : false;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5">
      <div className="flex max-h-[94vh] w-full max-w-[1320px] flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-[#FAFAFA] shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 bg-white px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1D4ED8]/10 text-[#1D4ED8]">
              <FlaskConical className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-[#111827]">
                수채화 엔진 QA · 자동 최적화 스튜디오 (?qa=1)
              </h2>
              <p className="text-[11px] text-zinc-500">
                CIEDE2000 색차 · MS-SSIM · DoG 엣지 F1 · 톤 EMD 기반 실시간 GPU 검증 및 LHS+Nelder-Mead 탐색
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPresetJson}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>mode_presets.json 저장</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="QA 스튜디오 닫기"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Controls Strip */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-zinc-200 bg-white p-3.5 lg:grid-cols-12">
            <div className="lg:col-span-3 space-y-1">
              <label className="block text-[11px] font-semibold text-zinc-700">화풍 모드</label>
              <select
                value={qaModeId}
                onChange={(e) => {
                  setQaModeId(e.target.value as WatercolorModeId);
                  setOptResult(null);
                }}
                className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900"
              >
                {MODE_SHADER_CONFIGS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} ({m.id})
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-3 space-y-1">
              <label className="block text-[11px] font-semibold text-zinc-700">테스트 입력 이미지</label>
              <select
                value={sourceChoice}
                onChange={(e) => setSourceChoice(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900"
              >
                <option value="studio">현재 스튜디오 사진</option>
                {SAMPLE_SCENES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.titleKo}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-3 space-y-1.5">
              <label className="block text-[11px] font-semibold text-zinc-700">
                AI 정답지 (Golden Reference)
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  ref={goldenUploadRef}
                  type="file"
                  accept="image/*"
                  onChange={handleUploadGolden}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => goldenUploadRef.current?.click()}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-zinc-300 bg-zinc-50 px-2.5 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100 truncate"
                >
                  <Upload className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    {goldenFileName ?? '정답지 업로드'}
                  </span>
                </button>
                {goldenBuffer && (
                  <button
                    type="button"
                    onClick={() => {
                      setGoldenBuffer(null);
                      setGoldenFileName(null);
                    }}
                    className="rounded-lg border border-zinc-200 px-2 py-1.5 text-[11px] text-zinc-500 hover:bg-zinc-100"
                  >
                    해제
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1">
                {BUILTIN_URBAN_GOLDENS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void handleLoadBuiltinUrbanGolden(item.id)}
                    className="flex-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-[10px] font-semibold text-blue-800 hover:bg-blue-100 truncate"
                  >
                    {item.buttonLabel}
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-3 flex flex-col justify-end gap-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={usePaletteCast}
                    onChange={(e) => setUsePaletteCast(e.target.checked)}
                    className="rounded border-zinc-300 text-[#1D4ED8]"
                  />
                  <span className="text-[11px] text-zinc-700">
                    팔레트 매핑 58% ({PALETTE_PRESETS[0].name.split(' ')[0]})
                  </span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={enableLiner}
                    onChange={(e) => setEnableLiner(e.target.checked)}
                    className="rounded border-zinc-300 text-[#1D4ED8]"
                  />
                  <span className="text-[11px] text-zinc-700">피그먼트 라이너</span>
                </label>
                {qaModeId === 'urban' && (
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={optimizeBothUrban}
                      onChange={(e) => setOptimizeBothUrban(e.target.checked)}
                      className="rounded border-zinc-300 text-[#1D4ED8]"
                    />
                    <span className="text-[11px] font-medium text-blue-800">
                      어반 골든 2종(#2+#3) 동시 최적화
                    </span>
                  </label>
                )}
              </div>
            </div>
          </div>

          {renderError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">
              {renderError}
            </div>
          )}

          {/* 4-Panel Comparison Grid */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { title: '1. 원본 입력 (전처리)', ref: inputCanvasRef },
              {
                title: goldenFileName ? `2. AI 정답지 (${goldenFileName})` : '2. 비교 기준 (원본 전처리)',
                ref: goldenCanvasRef,
              },
              { title: '3. 현재 WebGL2 엔진 출력', ref: actualCanvasRef },
              { title: '4. 오차 히트맵 (남색=정확 · 적색=왜곡)', ref: heatmapCanvasRef },
            ].map((panel) => (
              <div
                key={panel.title}
                className="overflow-hidden rounded-xl border border-zinc-200 bg-white"
              >
                <div className="border-b border-zinc-100 px-3 py-1.5 text-[11px] font-semibold text-zinc-700 truncate">
                  {panel.title}
                </div>
                <div className="flex aspect-[4/3] items-center justify-center bg-zinc-100 p-1.5">
                  <canvas
                    ref={panel.ref}
                    className="max-h-full max-w-full rounded object-contain shadow-xs"
                  />
                </div>
              </div>
            ))}
          </div>

          {/* 4-Metric Quantitative Dashboard + Guardrails */}
          {evalResult && diag && (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
              <div className="lg:col-span-4 rounded-xl border border-zinc-200 bg-white p-4 space-y-3">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-semibold text-zinc-700">복합 손실 (Total Loss)</span>
                  <span className="font-mono text-2xl font-bold tabular-nums text-[#111827]">
                    {evalResult.totalLoss.toFixed(4)}
                  </span>
                </div>

                <div className="space-y-2 text-[11px]">
                  <div
                    className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 ${
                      hasBlueCastAlert
                        ? 'bg-red-50 text-red-800 border border-red-200'
                        : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 font-medium">
                      {hasBlueCastAlert ? (
                        <AlertTriangle className="h-3.5 w-3.5" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      블루·청록 캐스트 가드레일 (Δb* ≥ -1.8)
                    </span>
                    <span className="font-mono tabular-nums font-semibold">
                      Δb* {diag.meanDeltaB >= 0 ? '+' : ''}
                      {diag.meanDeltaB.toFixed(2)}
                    </span>
                  </div>

                  <div
                    className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 ${
                      hasDarkLiftAlert
                        ? 'bg-amber-50 text-amber-800 border border-amber-200'
                        : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 font-medium">
                      {hasDarkLiftAlert ? (
                        <AlertTriangle className="h-3.5 w-3.5" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      암부 들뜸 가드레일 (P5 Lift ≤ 0.04)
                    </span>
                    <span className="font-mono tabular-nums font-semibold">
                      +{diag.darkP5Lift.toFixed(3)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-zinc-200 bg-white p-3">
                  <div className="text-[11px] font-medium text-zinc-500">색채 손실 (L_color)</div>
                  <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#111827]">
                    {evalResult.colorLoss.toFixed(3)}
                  </div>
                  <div className="mt-1.5 space-y-0.5 text-[10px] text-zinc-500 font-mono tabular-nums">
                    <div>블록 ΔE00: {diag.blockDeltaE00.toFixed(2)}</div>
                    <div>픽셀 ΔE00: {diag.pixelDeltaE00.toFixed(2)}</div>
                    <div>Δa*: {diag.meanDeltaA.toFixed(2)}</div>
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-200 bg-white p-3">
                  <div className="text-[11px] font-medium text-zinc-500">구조·붓결 (L_struct)</div>
                  <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#111827]">
                    {evalResult.structLoss.toFixed(3)}
                  </div>
                  <div className="mt-1.5 space-y-0.5 text-[10px] text-zinc-500 font-mono tabular-nums">
                    <div>MS-SSIM: {diag.msSsim.toFixed(3)}</div>
                    <div>기울기 L1: {diag.gradHistLoss.toFixed(3)}</div>
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-200 bg-white p-3">
                  <div className="text-[11px] font-medium text-zinc-500">경계·웻엣지 (L_edge)</div>
                  <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#111827]">
                    {evalResult.edgeLoss.toFixed(3)}
                  </div>
                  <div className="mt-1.5 space-y-0.5 text-[10px] text-zinc-500 font-mono tabular-nums">
                    <div>DoG F1: {diag.edgeF1.toFixed(3)}</div>
                    <div>Chamfer: {diag.chamferDist.toFixed(2)}px</div>
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-200 bg-white p-3">
                  <div className="text-[11px] font-medium text-zinc-500">명암 계조 (L_tone)</div>
                  <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#111827]">
                    {evalResult.toneLoss.toFixed(3)}
                  </div>
                  <div className="mt-1.5 space-y-0.5 text-[10px] text-zinc-500 font-mono tabular-nums">
                    <div>EMD: {diag.toneEmd.toFixed(4)}</div>
                    <div>암부 P5: {diag.darkP5Actual.toFixed(3)}</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Hybrid Optimizer Controls + Parameter Table */}
          <div className="rounded-xl border border-zinc-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-bold text-[#111827]">
                  파라미터 자동 최적화 (LHS 80회 전역 탐색 + Nelder-Mead 120회 미세 수렴)
                </h3>
                <p className="text-[11px] text-zinc-500">
                  {goldenBuffer
                    ? '업로드된 AI 정답지와의 복합 손실을 최소화하도록 7개 셰이더 파라미터를 자동 조율합니다.'
                    : '정답지 미업로드 상태에서는 현재 입력 대비 색조·구조 손실을 최소화합니다. 정확한 화풍 학습은 AI 정답지를 업로드하세요.'}
                </p>
              </div>

              <div className="flex items-center gap-2">
                {activeOverrides[qaModeId] && (
                  <button
                    type="button"
                    onClick={() => {
                      onResetModeOverride(qaModeId);
                      setOptResult(null);
                    }}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>기본값 복원</span>
                  </button>
                )}

                {!isOptimizing ? (
                  <button
                    type="button"
                    onClick={handleRunOptimization}
                    disabled={!inputBuffer}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>자동 최적화 실행 (200회)</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      cancelOptRef.current = true;
                    }}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-red-600 px-3.5 text-xs font-semibold text-white hover:bg-red-700"
                  >
                    <Square className="h-3.5 w-3.5" />
                    <span>탐색 중단</span>
                  </button>
                )}
              </div>
            </div>

            {optProgress && (isOptimizing || optResult) && (
              <div className="space-y-1.5 rounded-lg bg-zinc-50 p-3 text-xs">
                <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                  <span className="font-sans font-semibold text-zinc-800">
                    {isOptimizing
                      ? optProgress.phase === 'coarse'
                        ? '1단계: LHS 전역 탐색'
                        : '2단계: Nelder-Mead 정밀 수렴'
                      : '최적화 완료 (스튜디오 즉시 적용됨)'}
                  </span>
                  <span>
                    {optProgress.step} / {optProgress.totalSteps} · Best Loss:{' '}
                    {optProgress.bestLoss.toFixed(4)}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200">
                  <div
                    className="h-full bg-[#1D4ED8] transition-all duration-150"
                    style={{
                      width: `${Math.min(100, (optProgress.step / optProgress.totalSteps) * 100)}%`,
                    }}
                  />
                </div>
                {optResult && (
                  <div className="text-[11px] text-emerald-700 font-medium tabular-nums">
                    초기 손실 {optResult.initialLoss.toFixed(4)} → 최적 손실{' '}
                    {optResult.bestLoss.toFixed(4)} (
                    {optResult.improvementPercent >= 0 ? '▼ ' : '+'}
                    {Math.abs(optResult.improvementPercent).toFixed(1)}% 개선)
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
              {OPTIMIZABLE_PARAM_SPECS.map((spec) => {
                const baseVal = activeModeConfig[spec.key];
                const curVal = currentTrialVector[spec.key];
                const changed = Math.abs(curVal - baseVal) > 1e-4;
                return (
                  <div
                    key={spec.key}
                    className={`rounded-lg border px-2.5 py-2 ${
                      changed ? 'border-blue-300 bg-blue-50/50' : 'border-zinc-200 bg-zinc-50/60'
                    }`}
                  >
                    <div className="text-[10px] font-medium text-zinc-600 truncate">
                      {spec.labelKo}
                    </div>
                    <div className="mt-1 font-mono text-xs font-bold tabular-nums text-[#111827]">
                      {curVal.toFixed(spec.decimals)}
                    </div>
                    <div className="font-mono text-[10px] tabular-nums text-zinc-400">
                      기본 {baseVal.toFixed(spec.decimals)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

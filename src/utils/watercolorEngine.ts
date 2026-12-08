import {
  MixingRecipe,
  PaperAspectFitMode,
  SizeMetrics,
  WashStepGuide,
  WatercolorSettings,
} from '../types/studio';
import {
  clamp255,
  mapRgbAndGranulationViaLut,
  PaletteGamutModel,
  solveMixingRecipe,
} from './colorScience';

export function computeSizeMetrics(settings: WatercolorSettings): SizeMetrics {
  const minPaperMm = Math.max(50, Math.min(settings.paperWidthCm, settings.paperHeightCm) * 10);
  const strokeToPaperRatio = settings.brushTipMm / minPaperMm;
  const strokeToPaperPercent = Math.round(strokeToPaperRatio * 1000) / 10;

  const autoRadius = Math.max(2, Math.min(9, 1.8 + strokeToPaperRatio * 88));
  const brushAdjustment = (settings.brushOffset / 50) * 3.5;
  const detailAdjustment = -(settings.detailOffset / 50) * 2.5;

  const effectiveBrushRadius = Math.max(
    1,
    Math.min(11, Math.round(autoRadius + brushAdjustment + detailAdjustment * 0.6))
  );

  const basePreserve = Math.max(0.1, Math.min(0.9, 0.78 - strokeToPaperRatio * 5.2));
  const effectiveDetailPreserve = Math.max(
    0.05,
    Math.min(
      0.95,
      basePreserve + (settings.detailOffset / 100) * 0.65 - (settings.brushOffset / 100) * 0.25
    )
  );

  let simplificationLabelKo = '균형 묘사 (표준 워시)';
  let recommendationKo =
    '중간 크기의 색면과 핵심 형태를 균형 있게 잡은 뒤 필요한 부분만 세필로 정리하세요.';

  if (effectiveBrushRadius >= 7) {
    simplificationLabelKo = '대범한 단순화 (큰 색면 위주)';
    recommendationKo =
      '화지 면적에 비해 붓이 크므로 잔묘사를 과감히 생략하고 큰 빛·그림자 덩어리로 한 번에 칠하세요.';
  } else if (effectiveBrushRadius <= 2) {
    simplificationLabelKo = '세밀 묘사 (디테일 보존)';
    recommendationKo =
      '큰 화지에 작은 붓을 사용하는 구성입니다. 큰 밑색 워시를 먼저 깔고 마른 뒤 세밀한 붓터치를 얹으세요.';
  }

  return {
    effectiveBrushRadius,
    effectiveDetailPreserve,
    strokeToPaperPercent,
    simplificationLabelKo,
    recommendationKo,
  };
}

/**
 * Bilinearly resizes raw RGBA pixel data to fit within maxDim.
 */
export function resizeRgba(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  maxDim: number
): { data: Uint8ClampedArray; width: number; height: number } {
  const maxCurrent = Math.max(srcW, srcH);
  if (maxCurrent <= maxDim) {
    return { data: new Uint8ClampedArray(src), width: srcW, height: srcH };
  }
  const scale = maxDim / maxCurrent;
  const dstW = Math.max(64, Math.round(srcW * scale));
  const dstH = Math.max(64, Math.round(srcH * scale));
  const dst = new Uint8ClampedArray(dstW * dstH * 4);

  const xRatio = (srcW - 1) / Math.max(1, dstW - 1);
  const yRatio = (srcH - 1) / Math.max(1, dstH - 1);

  for (let y = 0; y < dstH; y++) {
    const sy = y * yRatio;
    const y0 = Math.floor(sy);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const dy = sy - y0;

    for (let x = 0; x < dstW; x++) {
      const sx = x * xRatio;
      const x0 = Math.floor(sx);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const dx = sx - x0;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;
      const dstIdx = (y * dstW + x) * 4;

      for (let ch = 0; ch < 3; ch++) {
        const top = src[i00 + ch] * (1 - dx) + src[i10 + ch] * dx;
        const bot = src[i01 + ch] * (1 - dx) + src[i11 + ch] * dx;
        dst[dstIdx + ch] = clamp255(top * (1 - dy) + bot * dy);
      }
      dst[dstIdx + 3] = 255;
    }
  }

  return { data: dst, width: dstW, height: dstH };
}

/**
 * Fits or crops source RGBA buffer to match the target paper aspect ratio.
 */
export function fitRgbaToPaperAspect(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  paperWidthCm: number,
  paperHeightCm: number,
  mode: PaperAspectFitMode
): { data: Uint8ClampedArray; width: number; height: number } {
  if (mode === 'original') {
    return { data: src, width: srcW, height: srcH };
  }

  const targetAspect = Math.max(0.2, paperWidthCm / Math.max(1, paperHeightCm));
  const srcAspect = srcW / Math.max(1, srcH);

  if (Math.abs(targetAspect - srcAspect) < 0.015) {
    return { data: src, width: srcW, height: srcH };
  }

  if (mode === 'crop') {
    let cropW = srcW;
    let cropH = srcH;
    if (srcAspect > targetAspect) {
      cropW = Math.max(32, Math.round(srcH * targetAspect));
    } else {
      cropH = Math.max(32, Math.round(srcW / targetAspect));
    }
    const startX = Math.floor((srcW - cropW) / 2);
    const startY = Math.floor((srcH - cropH) / 2);
    const out = new Uint8ClampedArray(cropW * cropH * 4);

    for (let y = 0; y < cropH; y++) {
      const srcRow = ((startY + y) * srcW + startX) * 4;
      const dstRow = y * cropW * 4;
      out.set(src.subarray(srcRow, srcRow + cropW * 4), dstRow);
    }
    return { data: out, width: cropW, height: cropH };
  }

  // mode === 'fit' (letterbox/pillarbox with cotton paper margin)
  let outW = srcW;
  let outH = srcH;
  if (srcAspect > targetAspect) {
    outH = Math.max(srcH, Math.round(srcW / targetAspect));
  } else {
    outW = Math.max(srcW, Math.round(srcH * targetAspect));
  }

  const out = new Uint8ClampedArray(outW * outH * 4);
  for (let i = 0; i < out.length; i += 4) {
    out[i] = 250;
    out[i + 1] = 249;
    out[i + 2] = 247;
    out[i + 3] = 255;
  }

  const offsetX = Math.floor((outW - srcW) / 2);
  const offsetY = Math.floor((outH - srcH) / 2);

  for (let y = 0; y < srcH; y++) {
    const srcRow = y * srcW * 4;
    const dstRow = ((offsetY + y) * outW + offsetX) * 4;
    out.set(src.subarray(srcRow, srcRow + srcW * 4), dstRow);
  }

  return { data: out, width: outW, height: outH };
}

/**
 * Applies exposure, contrast, and warmth pre-adjustments to RGBA buffer.
 */
export function applyPreAdjustments(
  src: Uint8ClampedArray,
  exposure: number,
  contrast: number,
  warmth: number
): Uint8ClampedArray {
  if (exposure === 0 && contrast === 0 && warmth === 0) {
    return src;
  }

  const out = new Uint8ClampedArray(src.length);
  const expFactor = Math.pow(2, exposure / 45);
  const cVal = contrast * 2.1;
  const contrastFactor = (259 * (cVal + 255)) / (255 * (259 - cVal));
  const warmShift = warmth * 0.65;

  for (let i = 0; i < src.length; i += 4) {
    let r = src[i] * expFactor;
    let g = src[i + 1] * expFactor;
    let b = src[i + 2] * expFactor;

    r = contrastFactor * (r - 128) + 128 + warmShift;
    g = contrastFactor * (g - 128) + 128 + warmShift * 0.12;
    b = contrastFactor * (b - 128) + 128 - warmShift;

    out[i] = clamp255(r);
    out[i + 1] = clamp255(g);
    out[i + 2] = clamp255(b);
    out[i + 3] = 255;
  }

  return out;
}

function paperGrainNoise(x: number, y: number): number {
  const n1 =
    Math.sin(x * 0.37 + Math.cos(y * 0.41) * 1.7) *
    Math.cos(y * 0.33 - Math.sin(x * 0.29) * 1.4);
  const n2 = Math.sin(x * 1.13 + y * 0.97) * 0.35;
  return 0.5 + 0.32 * n1 + 0.18 * n2;
}

/**
 * Separable box blur on a 1-channel luminance array to suppress high-frequency texture noise
 * (brick, gravel, leaf veins) before extracting structural underdrawing outlines.
 */
function smoothLuminanceField(
  lum: Float32Array,
  width: number,
  height: number,
  radius: number
): Float32Array {
  if (radius <= 0) return lum;
  const r = Math.min(5, Math.max(1, Math.round(radius)));
  const temp = new Float32Array(lum.length);
  const out = new Float32Array(lum.length);

  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let count = 0;
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(width - 1, x + r);
      for (let xx = x0; xx <= x1; xx++) {
        sum += lum[rowOff + xx];
        count++;
      }
      temp[rowOff + x] = sum / count;
    }
  }

  // Vertical pass
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(height - 1, y + r);
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let count = 0;
      for (let yy = y0; yy <= y1; yy++) {
        sum += temp[yy * width + x];
        count++;
      }
      out[y * width + x] = sum / count;
    }
  }

  return out;
}

function applyWatercolorKuwahara(
  src: Uint8ClampedArray,
  lum: Float32Array,
  width: number,
  height: number,
  radius: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  if (radius <= 1) {
    out.set(src);
    return out;
  }

  const r = Math.min(9, Math.max(2, Math.round(radius)));
  const step = r >= 6 ? 2 : 1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let bestVar = Infinity;
      let bestR = 0;
      let bestG = 0;
      let bestB = 0;

      const qBounds = [
        [Math.max(0, x - r), x, Math.max(0, y - r), y],
        [x, Math.min(width - 1, x + r), Math.max(0, y - r), y],
        [Math.max(0, x - r), x, y, Math.min(height - 1, y + r)],
        [x, Math.min(width - 1, x + r), y, Math.min(height - 1, y + r)],
      ];

      for (let q = 0; q < 4; q++) {
        const [x0, x1, y0, y1] = qBounds[q];
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let sumL = 0;
        let sumL2 = 0;
        let count = 0;

        for (let yy = y0; yy <= y1; yy += step) {
          const rowOff = yy * width;
          for (let xx = x0; xx <= x1; xx += step) {
            const idx = rowOff + xx;
            const p = idx * 4;
            const l = lum[idx];
            sumR += src[p];
            sumG += src[p + 1];
            sumB += src[p + 2];
            sumL += l;
            sumL2 += l * l;
            count++;
          }
        }

        if (count > 0) {
          const meanL = sumL / count;
          const variance = sumL2 / count - meanL * meanL;
          if (variance < bestVar) {
            bestVar = variance;
            bestR = sumR / count;
            bestG = sumG / count;
            bestB = sumB / count;
          }
        }
      }

      const dst = (y * width + x) * 4;
      out[dst] = bestR;
      out[dst + 1] = bestG;
      out[dst + 2] = bestB;
      out[dst + 3] = 255;
    }
  }

  return out;
}

export interface RawPipelineResult {
  width: number;
  height: number;
  adjustedSourceBuffer: Uint8ClampedArray;
  watercolorBuffer: Uint8ClampedArray;
  valueBuffer: Uint8ClampedArray;
  sketchBuffer: Uint8ClampedArray;
  stepMaskBuffers: Uint8ClampedArray[];
  dominantSwatches: MixingRecipe[];
  washSteps: WashStepGuide[];
  sizeMetrics: SizeMetrics;
}

export interface PipelineOutputs {
  adjustedSourceData: ImageData;
  watercolorData: ImageData;
  valueData: ImageData;
  sketchData: ImageData;
  stepMasks: ImageData[];
  dominantSwatches: MixingRecipe[];
  washSteps: WashStepGuide[];
  sizeMetrics: SizeMetrics;
}

export function runWatercolorPipelineRaw(
  rawSourceData: Uint8ClampedArray,
  rawWidth: number,
  rawHeight: number,
  settings: WatercolorSettings,
  gamutModel: PaletteGamutModel
): RawPipelineResult {
  // 1. Paper aspect framing (original / crop / fit)
  const fitted = fitRgbaToPaperAspect(
    rawSourceData,
    rawWidth,
    rawHeight,
    settings.paperWidthCm,
    settings.paperHeightCm,
    settings.aspectFitMode
  );
  const { width, height } = fitted;

  // 2. Pre-adjustments (Exposure, Contrast, Warmth)
  const src = applyPreAdjustments(
    fitted.data,
    settings.preExposure,
    settings.preContrast,
    settings.preWarmth
  );

  // Scale brush kernel proportionally to working resolution so 600px proxy & 1100px HQ match visually
  const baseMetrics = computeSizeMetrics(settings);
  const resScale = Math.max(width, height) / 680;
  const scaledRadius = Math.max(
    1,
    Math.min(11, Math.round(baseMetrics.effectiveBrushRadius * resScale))
  );

  // Precompute luminance once
  const totalPixels = width * height;
  const srcLum = new Float32Array(totalPixels);
  for (let i = 0; i < totalPixels; i++) {
    const p = i * 4;
    srcLum[i] = 0.299 * src[p] + 0.587 * src[p + 1] + 0.114 * src[p + 2];
  }

  // 3. Edge-preserving painterly brush abstraction
  const abstracted = applyWatercolorKuwahara(src, srcLum, width, height, scaledRadius);

  // Structural luminance for noise-free underdrawing contour extraction
  const sketchSmoothRadius = Math.max(1, Math.round(scaledRadius * 0.55));
  const structLum = smoothLuminanceField(srcLum, width, height, sketchSmoothRadius);

  const detailBlend = baseMetrics.effectiveDetailPreserve * 0.45;
  const remapBlend = settings.paletteRemapStrength / 100;
  const washLift = (settings.washTransparency / 100) * 0.24;
  const wetEdgeStrength = (settings.wetEdgeIntensity / 100) * 0.42;
  const grainStrength = (settings.paperGrain / 100) * 0.095;

  const painterly = new Uint8ClampedArray(src.length);
  const granulationMap = new Float32Array(totalPixels);

  for (let i = 0; i < totalPixels; i++) {
    const p = i * 4;
    const r = abstracted[p] * (1 - detailBlend) + src[p] * detailBlend;
    const g = abstracted[p + 1] * (1 - detailBlend) + src[p + 1] * detailBlend;
    const b = abstracted[p + 2] * (1 - detailBlend) + src[p + 2] * detailBlend;

    const [mr, mg, mb, gran] = mapRgbAndGranulationViaLut(
      gamutModel.lut,
      gamutModel.granulationLut,
      r,
      g,
      b
    );
    granulationMap[i] = gran * remapBlend;

    const rr = r * (1 - remapBlend) + mr * remapBlend;
    const gg = g * (1 - remapBlend) + mg * remapBlend;
    const bb = b * (1 - remapBlend) + mb * remapBlend;

    painterly[p] = clamp255(rr * (1 - washLift) + 250 * washLift);
    painterly[p + 1] = clamp255(gg * (1 - washLift) + 249 * washLift);
    painterly[p + 2] = clamp255(bb * (1 - washLift) + 247 * washLift);
    painterly[p + 3] = 255;
  }

  const wcOut = new Uint8ClampedArray(painterly.length);
  const valueOut = new Uint8ClampedArray(painterly.length);
  const sketchOut = new Uint8ClampedArray(painterly.length);

  const stepBuffers = [
    new Uint8ClampedArray(painterly.length),
    new Uint8ClampedArray(painterly.length),
    new Uint8ClampedArray(painterly.length),
    new Uint8ClampedArray(painterly.length),
  ];

  const stageCounts = [0, 0, 0, 0];
  const stageSamples: Array<Array<[number, number, number]>> = [[], [], [], []];
  const globalSamples: Array<[number, number, number]> = [];

  // Underdrawing threshold rises slightly when brush simplification increases so fine texture noise drops out
  const simplificationBias = (1 - baseMetrics.effectiveDetailPreserve) * 14;
  const sketchThresh = 16 + (100 - settings.sketchSensitivity) * 0.65 + simplificationBias;
  const sketchDarkness = 0.35 + (settings.sketchWeight / 100) * 0.65;
  const sampleStride = Math.max(1, Math.floor(totalPixels / 2400));

  for (let y = 0; y < height; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < height - 1 ? y + 1 : height - 1;
    for (let x = 0; x < width; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < width - 1 ? x + 1 : width - 1;

      const pixelIdx = y * width + x;
      const idx = pixelIdx * 4;
      const pL = (y * width + xm) * 4;
      const pR = (y * width + xp) * 4;
      const pU = (ym * width + x) * 4;
      const pD = (yp * width + x) * 4;

      const lumC =
        0.299 * painterly[idx] + 0.587 * painterly[idx + 1] + 0.114 * painterly[idx + 2];
      const lumL = 0.299 * painterly[pL] + 0.587 * painterly[pL + 1] + 0.114 * painterly[pL + 2];
      const lumR = 0.299 * painterly[pR] + 0.587 * painterly[pR + 1] + 0.114 * painterly[pR + 2];
      const lumU = 0.299 * painterly[pU] + 0.587 * painterly[pU + 1] + 0.114 * painterly[pU + 2];
      const lumD = 0.299 * painterly[pD] + 0.587 * painterly[pD + 1] + 0.114 * painterly[pD + 2];

      const grad = Math.abs(lumR - lumL) + Math.abs(lumD - lumU);
      const edgeFactor = Math.min(1, grad / 70) * wetEdgeStrength;

      // Paper grain + pigment granulation settling in paper tooth valleys
      const grain = paperGrainNoise(x, y);
      const granFactor = granulationMap[pixelIdx];
      const totalGrain = grainStrength * (1 + granFactor * 0.9);
      const grainMod = 1 - totalGrain + grain * totalGrain * 1.42;

      const wr = clamp255(painterly[idx] * (1 - edgeFactor * 0.55) * grainMod);
      const wg = clamp255(painterly[idx + 1] * (1 - edgeFactor * 0.52) * grainMod);
      const wb = clamp255(painterly[idx + 2] * (1 - edgeFactor * 0.45) * grainMod);

      wcOut[idx] = wr;
      wcOut[idx + 1] = wg;
      wcOut[idx + 2] = wb;
      wcOut[idx + 3] = 255;

      // Value Map (3, 5, or 7 clean steps)
      const vSteps = settings.valueSteps;
      const normL = lumC / 255;
      const qLevel = Math.min(vSteps - 1, Math.floor(normL * vSteps));
      const qVal = clamp255((qLevel / (vSteps - 1)) * 238 + 12);
      valueOut[idx] = qVal;
      valueOut[idx + 1] = qVal;
      valueOut[idx + 2] = clamp255(qVal + 3);
      valueOut[idx + 3] = 255;

      // Underdrawing: structural smoothed edges + painterly color boundary edges (noise-free)
      const sLumL = structLum[y * width + xm];
      const sLumR = structLum[y * width + xp];
      const sLumU = structLum[ym * width + x];
      const sLumD = structLum[yp * width + x];
      const sGrad = Math.sqrt(
        (sLumR - sLumL) * (sLumR - sLumL) + (sLumD - sLumU) * (sLumD - sLumU)
      );
      const combinedEdge =
        sGrad * (0.45 + baseMetrics.effectiveDetailPreserve * 0.55) + grad * 0.45;

      const lineStrength =
        combinedEdge > sketchThresh
          ? Math.min(1, ((combinedEdge - sketchThresh) / 62) * sketchDarkness)
          : 0;
      const paperTone = 250;
      const pencilVal = clamp255(paperTone - lineStrength * 205);
      sketchOut[idx] = pencilVal;
      sketchOut[idx + 1] = clamp255(pencilVal - lineStrength * 3);
      sketchOut[idx + 2] = clamp255(pencilVal - lineStrength * 6);
      sketchOut[idx + 3] = 255;

      // 4-Stage Wash Progression
      let stage = 3;
      if (normL >= 0.72) stage = 0;
      else if (normL >= 0.48) stage = 1;
      else if (normL >= 0.25) stage = 2;
      else stage = 3;

      stageCounts[stage]++;
      if (pixelIdx % sampleStride === 0) {
        const sampleRgb: [number, number, number] = [wr, wg, wb];
        globalSamples.push(sampleRgb);
        stageSamples[stage].push(sampleRgb);
      }

      for (let s = 0; s < 4; s++) {
        if (stage <= s) {
          stepBuffers[s][idx] = wr;
          stepBuffers[s][idx + 1] = wg;
          stepBuffers[s][idx + 2] = wb;
        } else {
          const ghost = clamp255(246 - lineStrength * 65);
          stepBuffers[s][idx] = ghost;
          stepBuffers[s][idx + 1] = ghost;
          stepBuffers[s][idx + 2] = clamp255(ghost + 2);
        }
        stepBuffers[s][idx + 3] = 255;
      }
    }
  }

  const dominantSwatches = extractTopMixingRecipes(globalSamples, gamutModel, 6);

  const stageMeta = [
    {
      stepNumber: 1 as const,
      titleKo: '1단계: 빛과 1차 옅은 워시',
      subtitleKo: '하이라이트(종이 여백) 보존 및 하늘·배경 등 넓은 면 채색',
      valueRange: '명도 72% 이상 (High Key)',
      dilutionGuide: '옅은 글레이징 (맑은 물 위주)',
      paperConditionKo: '젖은 종이 (Wet-on-Wet 권장)',
      brushRecommendation: settings.brushTipMm >= 10 ? '평붓 / 12호 이상' : '둥근붓 10~12호',
      tipsKo:
        '가장 밝은 하이라이트는 물감을 칠하지 않고 종이 흰색으로 비워두세요. 맑은 워시로 경계 없이 한 번에 이어서 칠하는 것이 핵심입니다.',
    },
    {
      stepNumber: 2 as const,
      titleKo: '2단계: 중간 톤과 형태 덩어리',
      subtitleKo: '주요 피사체의 고유색과 중간 명도 색면을 올려줍니다',
      valueRange: '명도 48% ~ 72% (Mid-Light)',
      dilutionGuide: '중간 톤 (표준 수채 농도)',
      paperConditionKo: '완전 건조 후 (Wet-on-Dry)',
      brushRecommendation: `주력 붓 (${settings.brushTipMm}mm 전후)`,
      tipsKo:
        '1차 워시가 완전히 마른 뒤 올려야 형태 외곽선이 번지지 않고 또렷해집니다. 투명 안료 위주로 맑게 쌓아 주세요.',
    },
    {
      stepNumber: 3 as const,
      titleKo: '3단계: 그림자와 글레이징',
      subtitleKo: '광원 반대편 그림자 및 색온도 변화를 주는 겹쳐 칠하기',
      valueRange: '명도 25% ~ 48% (Mid-Dark)',
      dilutionGuide: '중간~진한 농도 (크림 점도)',
      paperConditionKo: '반건조~마른 종이',
      brushRecommendation: '둥근붓 6~8호',
      tipsKo:
        '그림자 색은 단순 검은색 대신 고유색에 보색이나 울트라마린·번트 시에나를 섞어 탁해지지 않게 깊이감을 만드세요.',
    },
    {
      stepNumber: 4 as const,
      titleKo: '4단계: 어두운 악센트와 세부 묘사',
      subtitleKo: '가장 어두운 명암(Darkest Darks)과 세필 디테일 마무리',
      valueRange: '명도 25% 미만 (Deep Accent)',
      dilutionGuide: '진한 원액 (물기 최소)',
      paperConditionKo: '완전 건조 후 건필·세필',
      brushRecommendation: '세필 2~4호',
      tipsKo:
        '창문 틈, 나뭇가지, 접지면 그림자 등 전체의 10% 내외 어두운 포인트만 선명하게 찍어주면 그림 전체의 밀도가 살아납니다.',
    },
  ];

  const washSteps: WashStepGuide[] = stageMeta.map((meta, idx) => {
    const rawSwatches = extractTopMixingRecipes(stageSamples[idx], gamutModel, 3);
    // In Stage 1 & 2, prioritize transparent mixes first; in Stage 3 & 4 allow semi-opaque freely
    const orderedSwatches =
      idx <= 1
        ? [...rawSwatches].sort((a, b) => {
            const aOpaque = a.ingredients.some((ing) => ing.pigment.opacity === 'semi-opaque')
              ? 1
              : 0;
            const bOpaque = b.ingredients.some((ing) => ing.pigment.opacity === 'semi-opaque')
              ? 1
              : 0;
            return aOpaque - bOpaque;
          })
        : rawSwatches;

    return {
      ...meta,
      coveragePercent: Math.max(1, Math.round((stageCounts[idx] / totalPixels) * 100)),
      swatches: orderedSwatches,
    };
  });

  return {
    width,
    height,
    adjustedSourceBuffer: src,
    watercolorBuffer: wcOut,
    valueBuffer: valueOut,
    sketchBuffer: sketchOut,
    stepMaskBuffers: stepBuffers,
    dominantSwatches,
    washSteps,
    sizeMetrics: baseMetrics,
  };
}

export function hydratePipelineOutputs(raw: RawPipelineResult): PipelineOutputs {
  const toImageData = (buf: Uint8ClampedArray) =>
    new ImageData(new Uint8ClampedArray(buf), raw.width, raw.height);

  return {
    adjustedSourceData: toImageData(raw.adjustedSourceBuffer),
    watercolorData: toImageData(raw.watercolorBuffer),
    valueData: toImageData(raw.valueBuffer),
    sketchData: toImageData(raw.sketchBuffer),
    stepMasks: raw.stepMaskBuffers.map(toImageData),
    dominantSwatches: raw.dominantSwatches,
    washSteps: raw.washSteps,
    sizeMetrics: raw.sizeMetrics,
  };
}

function extractTopMixingRecipes(
  samples: Array<[number, number, number]>,
  gamutModel: PaletteGamutModel,
  limit: number
): MixingRecipe[] {
  if (samples.length === 0) return [];

  const buckets = new Map<string, { sumR: number; sumG: number; sumB: number; count: number }>();
  for (const [r, g, b] of samples) {
    const key = `${r >> 5}-${g >> 5}-${b >> 5}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.sumR += r;
      existing.sumG += g;
      existing.sumB += b;
      existing.count++;
    } else {
      buckets.set(key, { sumR: r, sumG: g, sumB: b, count: 1 });
    }
  }

  const sorted = Array.from(buckets.values())
    .sort((a, b) => b.count - a.count)
    .map(
      (b) =>
        [
          Math.round(b.sumR / b.count),
          Math.round(b.sumG / b.count),
          Math.round(b.sumB / b.count),
        ] as [number, number, number]
    );

  const chosen: Array<[number, number, number]> = [];
  for (const rgb of sorted) {
    const tooClose = chosen.some(
      (c) => Math.abs(c[0] - rgb[0]) + Math.abs(c[1] - rgb[1]) + Math.abs(c[2] - rgb[2]) < 52
    );
    if (!tooClose) {
      chosen.push(rgb);
    }
    if (chosen.length >= limit) break;
  }

  if (chosen.length === 0 && sorted.length > 0) {
    chosen.push(sorted[0]);
  }

  return chosen.map((rgb) => solveMixingRecipe(rgb, gamutModel));
}

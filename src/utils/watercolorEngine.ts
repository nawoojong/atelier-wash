import { MODE_SHADER_CONFIGS } from '../data/pigments';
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
  const areaCm2 = Math.max(50, settings.paperWidthCm * settings.paperHeightCm);
  const paperScaleBonus = Math.max(-0.5, Math.min(0.6, (Math.sqrt(areaCm2) - 28) / 30));

  // Scale ratio (0.6x fine .. 1.75x bold wash) coupled with paper size + user brush offset
  const baseScale = 0.65 + (settings.simplificationScale - 1) * 0.32 - paperScaleBonus * 0.22;
  const brushDelta = (settings.brushOffset / 50) * 0.45 - (settings.detailOffset / 50) * 0.25;
  const brushScaleRatio = Math.max(0.45, Math.min(2.0, baseScale + brushDelta));

  const mode =
    MODE_SHADER_CONFIGS.find((m) => m.id === settings.stylePresetId) ?? MODE_SHADER_CONFIGS[0];
  const effectiveBrushRadius = Math.max(
    1,
    Math.min(11, Math.round(mode.smoothRadiusPx * brushScaleRatio))
  );

  const basePreserve = Math.max(
    0.1,
    Math.min(0.92, 0.96 - settings.simplificationScale * 0.18 + paperScaleBonus * 0.1)
  );
  const effectiveDetailPreserve = Math.max(
    0.05,
    Math.min(
      0.95,
      basePreserve + (settings.detailOffset / 100) * 0.65 - (settings.brushOffset / 100) * 0.25
    )
  );

  let simplificationLabelKo = '균형 표현 (표준 수채화)';
  let recommendationKo =
    '핵심 형태와 색면을 정리하되 중요한 윤곽은 남겨 균형 있게 그리기 좋은 밀도입니다.';
  let multiBrushNoteKo =
    `화지 ${settings.paperWidthCm.toFixed(0)}×${settings.paperHeightCm.toFixed(0)}cm 기준: 배경은 평붓·12호, 중경은 둥근붓 6~8호, 마무리 선은 세필 2~4호를 병행하세요.`;

  if (brushScaleRatio >= 1.35) {
    simplificationLabelKo = '대범한 단순화 (큰 색면 위주)';
    recommendationKo =
      '잔묘사를 과감히 덜어내고 빛과 그림자의 큰 색면 위주로 붓질하도록 단순화했습니다.';
    multiBrushNoteKo =
      '넓은 평붓이나 둥근붓 10~14호 위주로 큰 덩어리를 먼저 깔고 세필 사용은 최소화하세요.';
  } else if (brushScaleRatio <= 0.72) {
    simplificationLabelKo = '세밀 묘사 (정밀 표현)';
    recommendationKo =
      '창틀·식물 잎맥 등 미세 형태까지 보존했습니다. 큰 밑색 워시 후 마른 상태에서 세필로 묘사하세요.';
    multiBrushNoteKo =
      '큰 면은 중형 둥근붓(6~8호)으로 먼저 채우고, 마른 뒤 세필 1~3호로 정밀 묘사하세요.';
  }

  return {
    effectiveBrushRadius,
    effectiveDetailPreserve,
    brushScaleRatio,
    simplificationLabelKo,
    recommendationKo,
    multiBrushNoteKo,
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

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function separableBoxBlur2Pass(
  field: Float32Array,
  w: number,
  h: number,
  radius: number
): Float32Array {
  let curr: Float32Array = new Float32Array(field);
  const tmp = new Float32Array(w * h);

  for (let pass = 0; pass < 2; pass++) {
    // Horizontal
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let sum = 0;
      let count = 0;
      for (let x = 0; x <= Math.min(w - 1, radius); x++) {
        sum += curr[row + x];
        count++;
      }
      for (let x = 0; x < w; x++) {
        tmp[row + x] = sum / count;
        const nextIdx = x + radius + 1;
        if (nextIdx < w) {
          sum += curr[row + nextIdx];
          count++;
        }
        const prevIdx = x - radius;
        if (prevIdx >= 0) {
          sum -= curr[row + prevIdx];
          count--;
        }
      }
    }
    // Vertical
    const out = new Float32Array(w * h);
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let count = 0;
      for (let y = 0; y <= Math.min(h - 1, radius); y++) {
        sum += tmp[y * w + x];
        count++;
      }
      for (let y = 0; y < h; y++) {
        out[y * w + x] = sum / count;
        const nextY = y + radius + 1;
        if (nextY < h) {
          sum += tmp[nextY * w + x];
          count++;
        }
        const prevY = y - radius;
        if (prevY >= 0) {
          sum -= tmp[prevY * w + x];
          count--;
        }
      }
    }
    curr = out;
  }
  return curr;
}

/**
 * Pass 0: Photo Pre-Conditioning
 * Applies optional Auto White Balance, Local Shadow Lift, Highlight Margin Compression,
 * medium-radius (R ~ 18px) Local Contrast, extreme shadow noise desaturation,
 * and manual Exposure / Contrast / Warmth adjustments cleanly before watercolor conversion.
 */
export function applyPreAdjustments(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  settings: Pick<
    WatercolorSettings,
    | 'preExposure'
    | 'preContrast'
    | 'preWarmth'
    | 'preShadowLift'
    | 'preHighlightCompress'
    | 'preLocalContrast'
    | 'preAutoWhiteBalance'
  >
): Uint8ClampedArray {
  const {
    preExposure,
    preContrast,
    preWarmth,
    preShadowLift,
    preHighlightCompress,
    preLocalContrast,
    preAutoWhiteBalance,
  } = settings;

  if (
    preExposure === 0 &&
    preContrast === 0 &&
    preWarmth === 0 &&
    preShadowLift === 0 &&
    preHighlightCompress === 0 &&
    preLocalContrast === 0 &&
    !preAutoWhiteBalance
  ) {
    return src;
  }

  const out = new Uint8ClampedArray(src.length);
  const expFactor = Math.pow(2, preExposure / 45);
  const cVal = preContrast * 2.1;
  const contrastFactor = (259 * (cVal + 255)) / (255 * (259 - cVal));
  const warmShift = preWarmth * 0.65;

  const needIllumMap = preShadowLift > 0 || preLocalContrast > 0;
  const dw = Math.max(16, Math.floor(width / 4));
  const dh = Math.max(16, Math.floor(height / 4));

  let wbR = 1.0;
  let wbG = 1.0;
  let wbB = 1.0;
  let baseLumField: Float32Array | null = null;
  let localLumField: Float32Array | null = null;

  if (needIllumMap || preAutoWhiteBalance) {
    const downLum = new Float32Array(dw * dh);
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;

    for (let dy = 0; dy < dh; dy++) {
      const sy = Math.min(height - 1, dy * 4);
      for (let dx = 0; dx < dw; dx++) {
        const sx = Math.min(width - 1, dx * 4);
        const p = (sy * width + sx) * 4;
        const r = src[p];
        const g = src[p + 1];
        const b = src[p + 2];
        sumR += r;
        sumG += g;
        sumB += b;
        downLum[dy * dw + dx] = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      }
    }

    if (preAutoWhiteBalance) {
      const n = dw * dh;
      const avgR = sumR / n;
      const avgG = sumG / n;
      const avgB = sumB / n;
      const avgGray = (avgR + avgG + avgB) / 3;
      const gainR = Math.max(0.84, Math.min(1.2, avgGray / Math.max(12, avgR)));
      const gainG = Math.max(0.88, Math.min(1.14, avgGray / Math.max(12, avgG)));
      const gainB = Math.max(0.84, Math.min(1.2, avgGray / Math.max(12, avgB)));
      // Gentle 65% neutralization preserves natural atmosphere while removing blue/yellow casts
      wbR = 1 + (gainR - 1) * 0.65;
      wbG = 1 + (gainG - 1) * 0.65;
      wbB = 1 + (gainB - 1) * 0.65;
    }

    if (preShadowLift > 0) {
      baseLumField = separableBoxBlur2Pass(downLum, dw, dh, 6);
    }
    if (preLocalContrast > 0) {
      localLumField = separableBoxBlur2Pass(downLum, dw, dh, 4);
    }
  }

  const sampleBilinear = (field: Float32Array, x: number, y: number): number => {
    const fx = Math.max(0, Math.min(dw - 1.001, x * 0.25));
    const fy = Math.max(0, Math.min(dh - 1.001, y * 0.25));
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(dw - 1, x0 + 1);
    const y1 = Math.min(dh - 1, y0 + 1);
    const dx = fx - x0;
    const dy = fy - y0;
    const top = field[y0 * dw + x0] * (1 - dx) + field[y0 * dw + x1] * dx;
    const bot = field[y1 * dw + x0] * (1 - dx) + field[y1 * dw + x1] * dx;
    return top * (1 - dy) + bot * dy;
  };

  const shadowGain = preShadowLift / 100;
  const hlComp = (preHighlightCompress / 100) * 1.65;
  const lcGain = (preLocalContrast / 100) * 0.85;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      let r = src[i] * wbR * expFactor + warmShift;
      let g = src[i + 1] * wbG * expFactor + warmShift * 0.12;
      let b = src[i + 2] * wbB * expFactor - warmShift;

      r = Math.max(0, r);
      g = Math.max(0, g);
      b = Math.max(0, b);

      let lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

      // Suppress chromatic noise in extreme shadows (L < 0.15) before lifting
      if (lum < 0.16 && (shadowGain > 0 || lcGain > 0)) {
        const lowMask = 1 - smoothstep(0.02, 0.16, lum);
        const desat = lowMask * Math.min(0.75, 0.3 + shadowGain * 0.45);
        const gray = lum * 255;
        r = r * (1 - desat) + gray * desat;
        g = g * (1 - desat) + gray * desat;
        b = b * (1 - desat) + gray * desat;
      }

      // 1.1 Local Shadow Lift based on low-frequency L_base
      if (baseLumField && shadowGain > 0) {
        const lBase = sampleBilinear(baseLumField, x, y);
        const shadowMask = 1.0 - smoothstep(0.02, 0.45, lBase);
        const liftFactor = 1.0 + shadowGain * 1.35 * shadowMask;
        r *= liftFactor;
        g *= liftFactor;
        b *= liftFactor;
        lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      }

      // 1.2 Medium-Radius (R ~ 18px) Local Contrast
      if (localLumField && lcGain > 0 && lum > 1e-4) {
        const lLocal = sampleBilinear(localLumField, x, y);
        const targetL = Math.max(0, Math.min(1, lum + (lum - lLocal) * lcGain));
        const ratio = Math.max(0.45, Math.min(1.85, targetL / lum));
        r *= ratio;
        g *= ratio;
        b *= ratio;
        lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      }

      // 1.1 Highlight Margin Compression (preserve bright white paper separation)
      if (hlComp > 0 && lum > 0.78) {
        const knee = 0.78;
        const t = Math.min(1.3, (lum - knee) / (1.0 - knee));
        const compressedL = knee + (0.985 - knee) * (((1 + hlComp) * t) / (1 + hlComp * t));
        const ratio = compressedL / Math.max(1e-4, lum);
        r *= ratio;
        g *= ratio;
        b *= ratio;
      }

      if (preContrast !== 0) {
        r = contrastFactor * (r - 128) + 128;
        g = contrastFactor * (g - 128) + 128;
        b = contrastFactor * (b - 128) + 128;
      }

      out[i] = clamp255(r);
      out[i + 1] = clamp255(g);
      out[i + 2] = clamp255(b);
      out[i + 3] = 255;
    }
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
  linerSheetBuffer?: Uint8ClampedArray;
  stepMaskBuffers: Uint8ClampedArray[];
  isolatedMaskBuffers: Uint8ClampedArray[];
  dominantSwatches: MixingRecipe[];
  washSteps: WashStepGuide[];
  sizeMetrics: SizeMetrics;
}

export interface PipelineOutputs {
  adjustedSourceData: ImageData;
  watercolorData: ImageData;
  valueData: ImageData;
  sketchData: ImageData;
  linerSheetData?: ImageData;
  stepMasks: ImageData[];
  isolatedMasks: ImageData[];
  dominantSwatches: MixingRecipe[];
  washSteps: WashStepGuide[];
  sizeMetrics: SizeMetrics;
}

export function runWatercolorPipelineRaw(
  rawSourceData: Uint8ClampedArray,
  rawWidth: number,
  rawHeight: number,
  settings: WatercolorSettings,
  gamutModel: PaletteGamutModel,
  precomputedAdjustedSource?: Uint8ClampedArray,
  precomputedWatercolorBuffer?: Uint8ClampedArray,
  precomputedSketchBuffer?: Uint8ClampedArray,
  precomputedLinerSheetBuffer?: Uint8ClampedArray
): RawPipelineResult {
  let width = rawWidth;
  let height = rawHeight;
  let src: Uint8ClampedArray;

  if (precomputedAdjustedSource) {
    src = precomputedAdjustedSource;
  } else {
    const fitted = fitRgbaToPaperAspect(
      rawSourceData,
      rawWidth,
      rawHeight,
      settings.paperWidthCm,
      settings.paperHeightCm,
      settings.aspectFitMode
    );
    width = fitted.width;
    height = fitted.height;
    src = applyPreAdjustments(fitted.data, width, height, settings);
  }

  const mode =
    MODE_SHADER_CONFIGS.find((m) => m.id === settings.stylePresetId) ?? MODE_SHADER_CONFIGS[0];
  const baseMetrics = computeSizeMetrics(settings);
  const resScale = Math.max(width, height) / 680;
  const scaledRadius = Math.max(
    1,
    Math.min(11, Math.round(baseMetrics.effectiveBrushRadius * resScale))
  );

  const totalPixels = width * height;
  const srcLum = new Float32Array(totalPixels);
  for (let i = 0; i < totalPixels; i++) {
    const p = i * 4;
    srcLum[i] = 0.299 * src[p] + 0.587 * src[p + 1] + 0.114 * src[p + 2];
  }

  const sketchSmoothRadius = Math.max(1, Math.round(scaledRadius * 0.55));
  const structLum = smoothLuminanceField(srcLum, width, height, sketchSmoothRadius);

  let wcOut: Uint8ClampedArray;
  let linerSheetOut: Uint8ClampedArray | undefined = precomputedLinerSheetBuffer;

  const linerActive = settings.pigmentLiner.enabled;
  const replaceDarkWash =
    linerActive &&
    settings.pigmentLiner.shadowMode === 'contour-with-hatching' &&
    settings.pigmentLiner.replaceDarkWashWithHatch;

  if (precomputedWatercolorBuffer) {
    wcOut = precomputedWatercolorBuffer;
  } else {
    // CPU Fallback if WebGL2 unavailable
    const abstracted = applyWatercolorKuwahara(src, srcLum, width, height, scaledRadius);
    const detailBlend = baseMetrics.effectiveDetailPreserve * 0.35;
    const remapBlend = settings.paletteRemapStrength / 100;
    const washLift = (settings.washTransparency / 100) * 0.14;
    const wetEdgeStrength = mode.wetEdgeStrength * (settings.wetEdgeIntensity / 55);
    const grainStrength = mode.paperStrength * (settings.paperGrain / 45) * 0.45;

    const painterly = new Uint8ClampedArray(src.length);
    const granulationMap = new Float32Array(totalPixels);

    for (let i = 0; i < totalPixels; i++) {
      const p = i * 4;
      let r = abstracted[p] * (1 - detailBlend) + src[p] * detailBlend;
      let g = abstracted[p + 1] * (1 - detailBlend) + src[p + 1] * detailBlend;
      let b = abstracted[p + 2] * (1 - detailBlend) + src[p + 2] * detailBlend;

      if (replaceDarkWash) {
        const sLum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        if (sLum < 0.28) {
          const darkMask = 1 - smoothstep(0.14, 0.28, sLum);
          const targetLum = 0.32 + 0.07 * Math.min(1, sLum / 0.28);
          const safeLum = Math.max(0.055, sLum);
          const scale = (targetLum / safeLum) * darkMask * 0.92 + (1 - darkMask * 0.92);
          r = Math.min(240, Math.max(14, r) * scale);
          g = Math.min(240, Math.max(14, g) * scale);
          b = Math.min(240, Math.max(14, b) * scale);
        }
      }

      const [mr, mg, mb, gran] = mapRgbAndGranulationViaLut(
        gamutModel.lut,
        gamutModel.granulationLut,
        r,
        g,
        b
      );
      granulationMap[i] = gran * remapBlend;

      let rr = r * (1 - remapBlend) + mr * remapBlend;
      let gg = g * (1 - remapBlend) + mg * remapBlend;
      let bb = b * (1 - remapBlend) + mb * remapBlend;

      if (replaceDarkWash) {
        const outLum = (0.299 * rr + 0.587 * gg + 0.114 * bb) / 255;
        if (outLum < 0.31) {
          const floorMask = 1 - smoothstep(0.16, 0.31, outLum);
          const targetOut = 0.31 + 0.07 * Math.min(1, outLum / 0.31);
          const safeOut = Math.max(0.06, outLum);
          const ratio = (targetOut / safeOut) * floorMask * 0.9 + (1 - floorMask * 0.9);
          rr = Math.min(240, Math.max(15, rr) * ratio);
          gg = Math.min(240, Math.max(15, gg) * ratio);
          bb = Math.min(240, Math.max(15, bb) * ratio);
        }
      }

      painterly[p] = clamp255(rr * (1 - washLift) + 250 * washLift);
      painterly[p + 1] = clamp255(gg * (1 - washLift) + 249 * washLift);
      painterly[p + 2] = clamp255(bb * (1 - washLift) + 247 * washLift);
      painterly[p + 3] = 255;
    }

    wcOut = new Uint8ClampedArray(painterly.length);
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

        const lumL = 0.299 * painterly[pL] + 0.587 * painterly[pL + 1] + 0.114 * painterly[pL + 2];
        const lumR = 0.299 * painterly[pR] + 0.587 * painterly[pR + 1] + 0.114 * painterly[pR + 2];
        const lumU = 0.299 * painterly[pU] + 0.587 * painterly[pU + 1] + 0.114 * painterly[pU + 2];
        const lumD = 0.299 * painterly[pD] + 0.587 * painterly[pD + 1] + 0.114 * painterly[pD + 2];

        const grad = Math.abs(lumR - lumL) + Math.abs(lumD - lumU);
        const edgeFactor = Math.min(1, grad / 70) * wetEdgeStrength;
        const grain = paperGrainNoise(x, y);
        const totalGrain = grainStrength * (1 + granulationMap[pixelIdx] * 0.4);
        const paperFactor = 1 - totalGrain * (1 - grain);

        let wr = clamp255(painterly[idx] * (1 - edgeFactor * 0.45) * paperFactor);
        let wg = clamp255(painterly[idx + 1] * (1 - edgeFactor * 0.42) * paperFactor);
        let wb = clamp255(painterly[idx + 2] * (1 - edgeFactor * 0.38) * paperFactor);

        if (!linerActive && mode.inkLineStrength > 0.2) {
          const sGrad =
            Math.abs(structLum[y * width + xp] - structLum[y * width + xm]) +
            Math.abs(structLum[yp * width + x] - structLum[ym * width + x]);
          if (sGrad > 36) {
            const inkAlpha = Math.min(0.8, ((sGrad - 36) / 60) * mode.inkLineStrength);
            wr = clamp255(wr * (1 - inkAlpha) + 35 * inkAlpha);
            wg = clamp255(wg * (1 - inkAlpha) + 31 * inkAlpha);
            wb = clamp255(wb * (1 - inkAlpha) + 28 * inkAlpha);
          }
        }

        wcOut[idx] = wr;
        wcOut[idx + 1] = wg;
        wcOut[idx + 2] = wb;
        wcOut[idx + 3] = 255;
      }
    }

    // CPU Fallback Pass 5: Waterproof Pigment Liner & Cross-Hatching
    if (linerActive) {
      linerSheetOut = new Uint8ClampedArray(wcOut.length);
      const srcNorm = new Float32Array(totalPixels);
      for (let i = 0; i < totalPixels; i++) {
        srcNorm[i] = srcLum[i] / 255;
      }
      const nib = settings.pigmentLiner.nibPreset;
      const rLiner = nib === '0.1' ? 1 : nib === '0.3' ? 2 : 3;
      const lg1 = separableBoxBlur2Pass(srcNorm, width, height, rLiner);
      const lg2 = separableBoxBlur2Pass(srcNorm, width, height, Math.max(2, Math.round(rLiner * 1.7)));
      const lShadow = separableBoxBlur2Pass(srcNorm, width, height, 3);
      const linerThresh = mode.xdogThreshold + (nib === '0.1' ? 0.008 : nib === '0.5' ? -0.012 : 0);

      const rawEdge = new Float32Array(totalPixels);
      for (let i = 0; i < totalPixels; i++) {
        const xdog = 1 + mode.xdogSharpness * (lg1[i] - 0.992 * lg2[i]);
        let st = xdog < linerThresh ? Math.min(1, Math.max(0, -Math.tanh(6.2 * (xdog - linerThresh)))) : 0;
        st *= 1 - mode.sketchHighlightSuppress * smoothstep(0.68, 0.92, lg2[i]);
        rawEdge[i] = st;
      }

      const dilateR = nib === '0.1' ? 0 : nib === '0.3' ? 1 : 2;
      const enableHatch = settings.pigmentLiner.shadowMode === 'contour-with-hatching';
      const normScale = 1120 / Math.max(1, Math.max(width, height));
      const hFreq = nib === '0.1' ? 0.185 : nib === '0.3' ? 0.155 : 0.125;
      const hDuty = nib === '0.1' ? 0.77 : nib === '0.3' ? 0.67 : 0.56;

      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const pIdx = y * width + x;
          const idx = pIdx * 4;
          let contour = rawEdge[pIdx];
          if (dilateR > 0) {
            for (let dy = -dilateR; dy <= dilateR; dy++) {
              const yy = Math.max(0, Math.min(height - 1, y + dy));
              for (let dx = -dilateR; dx <= dilateR; dx++) {
                const dist = Math.hypot(dx, dy);
                if (dist > dilateR + 0.45) continue;
                const xx = Math.max(0, Math.min(width - 1, x + dx));
                const w = Math.max(0, 1 - dist / (dilateR + 0.75));
                contour = Math.max(contour, rawEdge[yy * width + xx] * w);
              }
            }
          }
          contour = smoothstep(0.14, 0.56, contour);

          let hatch = 0;
          if (enableHatch) {
            const sLum = lShadow[pIdx];
            const dMask1 = 1 - smoothstep(0.22, 0.29, sLum);
            const dMask2 = 1 - smoothstep(0.1, 0.16, sLum);
            if (dMask1 > 0.01) {
              const bx = x * normScale;
              const by = y * normScale;
              const wobble = Math.sin(bx * 0.05 + by * 0.03) * 1.1;
              const c1 = (bx + by + wobble) * hFreq;
              const frac1 = c1 - Math.floor(c1);
              const s1 = smoothstep(hDuty, Math.min(0.96, hDuty + 0.16), Math.abs(frac1 - 0.5) * 2);
              hatch = s1 * dMask1 * 0.88;
              if (dMask2 > 0.01) {
                const c2 = (bx - by - wobble) * (hFreq * 1.06);
                const frac2 = c2 - Math.floor(c2);
                const s2 = smoothstep(hDuty, Math.min(0.96, hDuty + 0.16), Math.abs(frac2 - 0.5) * 2);
                hatch = Math.max(hatch, s2 * dMask2 * 0.92);
              }
            }
          }

          const inkAlpha = Math.min(0.96, Math.max(contour * 0.94, hatch * 0.9));
          wcOut[idx] = clamp255(wcOut[idx] * (1 - inkAlpha) + 22 * inkAlpha);
          wcOut[idx + 1] = clamp255(wcOut[idx + 1] * (1 - inkAlpha) + 24 * inkAlpha);
          wcOut[idx + 2] = clamp255(wcOut[idx + 2] * (1 - inkAlpha) + 26 * inkAlpha);

          linerSheetOut[idx] = clamp255(255 * (1 - inkAlpha) + 22 * inkAlpha);
          linerSheetOut[idx + 1] = clamp255(255 * (1 - inkAlpha) + 24 * inkAlpha);
          linerSheetOut[idx + 2] = clamp255(255 * (1 - inkAlpha) + 26 * inkAlpha);
          linerSheetOut[idx + 3] = 255;
        }
      }
    }
  }

  const valueOut = new Uint8ClampedArray(wcOut.length);
  const sketchOut = precomputedSketchBuffer
    ? precomputedSketchBuffer
    : new Uint8ClampedArray(wcOut.length);

  // CPU XDoG fallback fields only computed when WebGL2 sketch buffer is unavailable
  let cpuG1: Float32Array | null = null;
  let cpuG2: Float32Array | null = null;
  let cpuValSmooth: Float32Array | null = null;

  if (!precomputedSketchBuffer) {
    const wcLumNorm = new Float32Array(totalPixels);
    for (let i = 0; i < totalPixels; i++) {
      const p = i * 4;
      wcLumNorm[i] = (0.299 * wcOut[p] + 0.587 * wcOut[p + 1] + 0.114 * wcOut[p + 2]) / 255;
    }
    const rBase = Math.max(1, Math.round(mode.xdogSigma * (0.75 + (settings.sketchSimplification / 100) * 1.1)));
    cpuG1 = separableBoxBlur2Pass(wcLumNorm, width, height, rBase);
    cpuG2 = separableBoxBlur2Pass(wcLumNorm, width, height, Math.max(2, Math.round(rBase * 1.65)));
    cpuValSmooth = separableBoxBlur2Pass(wcLumNorm, width, height, Math.max(3, Math.round(rBase * 2.4)));
  }

  const stepBuffers = [
    new Uint8ClampedArray(wcOut.length),
    new Uint8ClampedArray(wcOut.length),
    new Uint8ClampedArray(wcOut.length),
    new Uint8ClampedArray(wcOut.length),
  ];

  const isolatedBuffers = [
    new Uint8ClampedArray(wcOut.length),
    new Uint8ClampedArray(wcOut.length),
    new Uint8ClampedArray(wcOut.length),
    new Uint8ClampedArray(wcOut.length),
  ];

  const stageCounts = [0, 0, 0, 0];
  const stageSamples: Array<Array<[number, number, number]>> = [[], [], [], []];
  const globalSamples: Array<[number, number, number]> = [];

  const sketchThresh =
    mode.xdogThreshold +
    ((settings.sketchSensitivity - 55) / 100) * 0.025 -
    ((settings.sketchSimplification - 52) / 100) * 0.016;
  const sketchDarkness = 0.28 + (settings.sketchWeight / 100) * 0.85;
  const sampleStride = Math.max(1, Math.floor(totalPixels / 2400));

  for (let y = 0; y < height; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < height - 1 ? y + 1 : height - 1;
    for (let x = 0; x < width; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < width - 1 ? x + 1 : width - 1;

      const pixelIdx = y * width + x;
      const idx = pixelIdx * 4;

      const wr = wcOut[idx];
      const wg = wcOut[idx + 1];
      const wb = wcOut[idx + 2];

      const lumC = 0.299 * wr + 0.587 * wg + 0.114 * wb;

      // Value Map (3, 5, or 7 steps)
      const vSteps = settings.valueSteps;
      const normL = lumC / 255;
      const qLevel = Math.min(vSteps - 1, Math.floor(normL * vSteps));
      const qVal = clamp255((qLevel / (vSteps - 1)) * 238 + 12);
      valueOut[idx] = qVal;
      valueOut[idx + 1] = qVal;
      valueOut[idx + 2] = clamp255(qVal + 3);
      valueOut[idx + 3] = 255;

      // CPU XDoG Underdrawing Fallback (only runs if WebGL2 sketch buffer is absent)
      let lineStrength = 0;
      if (!precomputedSketchBuffer && cpuG1 && cpuG2 && cpuValSmooth) {
        const g1 = cpuG1[pixelIdx];
        const g2 = cpuG2[pixelIdx];
        const xdog = 1 + mode.xdogSharpness * (g1 - 0.992 * g2);
        let stroke = xdog < sketchThresh ? Math.min(1, Math.max(0, -Math.tanh(5.8 * (xdog - sketchThresh)))) : 0;
        const hlFactor = 1 - mode.sketchHighlightSuppress * smoothstep(0.66, 0.9, g2);
        stroke = Math.min(1, stroke * hlFactor * sketchDarkness);

        let guideAlpha = 0;
        if (settings.sketchShadowBoundary) {
          const z = (v: number) => (v >= 0.68 ? 2 : v >= 0.36 ? 1 : 0);
          const zC = z(cpuValSmooth[pixelIdx]);
          const diff =
            zC !== z(cpuValSmooth[y * width + xm]) ||
            zC !== z(cpuValSmooth[y * width + xp]) ||
            zC !== z(cpuValSmooth[ym * width + x]) ||
            zC !== z(cpuValSmooth[yp * width + x]);
          if (diff && (((x + y) % 10) < 5)) {
            guideAlpha = 0.27;
          }
        }

        const paperFactor = settings.sketchPencilTexture ? 0.55 + 0.5 * paperGrainNoise(x, y) : 1.0;
        lineStrength = Math.min(0.95, Math.max(stroke * paperFactor, guideAlpha));
        const bgR = settings.sketchPencilTexture ? 250 : 255;
        const bgG = settings.sketchPencilTexture ? 249 : 255;
        const bgB = settings.sketchPencilTexture ? 247 : 255;
        const fgR = settings.sketchPencilTexture ? 58 : 28;
        const fgG = settings.sketchPencilTexture ? 61 : 30;
        const fgB = settings.sketchPencilTexture ? 66 : 34;

        sketchOut[idx] = clamp255(bgR * (1 - lineStrength) + fgR * lineStrength);
        sketchOut[idx + 1] = clamp255(bgG * (1 - lineStrength) + fgG * lineStrength);
        sketchOut[idx + 2] = clamp255(bgB * (1 - lineStrength) + fgB * lineStrength);
        sketchOut[idx + 3] = 255;
      } else {
        lineStrength = (255 - sketchOut[idx]) / 255;
      }

      // 4 Tonal Zones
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

      const ghost = clamp255(246 - lineStrength * 65);
      for (let s = 0; s < 4; s++) {
        if (stage <= s) {
          stepBuffers[s][idx] = wr;
          stepBuffers[s][idx + 1] = wg;
          stepBuffers[s][idx + 2] = wb;
        } else {
          stepBuffers[s][idx] = ghost;
          stepBuffers[s][idx + 1] = ghost;
          stepBuffers[s][idx + 2] = clamp255(ghost + 2);
        }
        stepBuffers[s][idx + 3] = 255;

        if (stage === s) {
          isolatedBuffers[s][idx] = wr;
          isolatedBuffers[s][idx + 1] = wg;
          isolatedBuffers[s][idx + 2] = wb;
        } else {
          isolatedBuffers[s][idx] = ghost;
          isolatedBuffers[s][idx + 1] = ghost;
          isolatedBuffers[s][idx + 2] = clamp255(ghost + 2);
        }
        isolatedBuffers[s][idx + 3] = 255;
      }
    }
  }

  const dominantSwatches = extractTopMixingRecipes(globalSamples, gamutModel, 6);

  // Section 4.2 Mode-synchronized step 1 & step 4 tips
  const step1TipByMode: Record<string, string> = {
    landscape:
      '1단계에서 하늘과 원경 종이에 맑은 물을 먼저 칠해 젖은 상태(Wet-on-Wet)로 번지게 두세요.',
    portrait:
      '피부 톤은 물기를 적당히 조절해 얼룩을 피하고, 밝은 이마·광대 여백을 먼저 확보하세요.',
    botanical:
      '꽃잎의 가장 밝은 하이라이트는 종이 흰색으로 남기고, 잎맥 방향을 따라 맑게 1차 밑색을 깔아주세요.',
    food:
      '음식의 윤기와 반사광(하이라이트) 영역을 칠하지 않고 남겨야 신선하고 먹음직스러운 질감이 살아납니다.',
    urban:
      '1단계에서 방수 펜이나 연필로 주요 건축 구조선을 먼저 잡은 뒤, 선 밖으로 살짝 넘치듯 가볍게 담채를 올리세요.',
    standard:
      '가장 밝은 곳은 종이 흰색을 남기거나 옅게 밑색을 깐 뒤, 마르기 전에 부드럽게 닦아내거나 경계를 풀어주세요.',
  };

  const step4TipByMode: Record<string, string> = {
    landscape:
      '원경은 부드럽게 남기고 근경의 바위·나뭇가지 등 어두운 악센트만 마른 뒤 또렷하게 찍어 거리감을 만드세요.',
    portrait:
      '눈동자, 속눈썹, 입술 틈새 등 어두운 악센트는 앞 단계 피부 톤이 완전히 마른 4단계에 가볍게 얹으세요.',
    botanical:
      '줄기 교차점과 꽃받침 안쪽의 깊은 그림자만 건조한 상태에서 세필로 정리하면 입체감이 살아납니다.',
    food:
      '접시 접지면 그림자와 그을린 질감 등 가장 짙은 포인트만 짧게 짚어 윤기 대비를 극대화하세요.',
    urban:
      '창문 틈과 처마 밑 그림자를 진한 색이나 펜선으로 짚어주면 건축 스케치 특유의 밀도가 살아납니다.',
    standard:
      '전체 화면을 다 어둡게 칠하기보다 꼭 필요한 어두운 악센트만 건조한 화면 위에 선명하게 얹어 마무리하세요.',
  };

  const nibLabel = `${settings.pigmentLiner.nibPreset}mm`;
  const linerStep1Tip = `방수 피그먼트 라이너(${nibLabel})로 주요 윤곽선을 먼저 그린 뒤, 잉크가 완전히 마른 후 밝은 밑색 채색을 시작하세요.`;
  const linerStep4Tip =
    settings.pigmentLiner.shadowMode === 'contour-with-hatching'
      ? `짙은 어두운 물감을 덧칠하는 대신, 채색이 마른 뒤 피그먼트 라이너(${nibLabel})로 45° 방향 해칭을 넣어 그림자 깊이를 마무리하세요.`
      : `방수 피그먼트 라인(${nibLabel})이 형태를 잡아주므로, 과한 어두운 덧칠을 줄이고 꼭 필요한 그림자 포인트만 건조 후 가볍게 얹으세요.`;

  const stageMeta = [
    {
      stepNumber: 1 as const,
      titleKo: linerActive ? '1단계 · 방수 펜 드로잉 & 밝은 밑색' : '1구간 · 하이라이트 및 밝은 밑색',
      subtitleKo: linerActive
        ? '방수 피그먼트 잉크 건조 후 종이 여백과 밝은 1차 워시 올리기'
        : '종이 여백 보존 영역과 하늘·밝은 면의 1차 워시 색상',
      valueRange: '명도 72% 이상 (High Key)',
      dilutionGuide: '옅은 글레이징 (맑은 물 위주)',
      paperConditionKo: linerActive
        ? `방수 펜(${nibLabel}) 건조 후 워시`
        : mode.id === 'landscape'
        ? '젖은 종이 (Wet-on-Wet 권장)'
        : '맑은 워시 · 여백 보존',
      brushRecommendation: linerActive
        ? `피그먼트 라이너 ${nibLabel} + 평붓 10호`
        : '넓은 평붓 / 둥근붓 10~14호',
      tipsKo: linerActive ? linerStep1Tip : step1TipByMode[mode.id] ?? step1TipByMode.standard,
    },
    {
      stepNumber: 2 as const,
      titleKo: '2구간 · 중간 톤 및 고유색',
      subtitleKo: '사물의 기본 색채와 중간 명도 면이 분포한 영역',
      valueRange: '명도 48% ~ 72% (Mid-Light)',
      dilutionGuide: '중간 톤 (표준 수채 농도)',
      paperConditionKo: '건조 후 형태 잡기 (Wet-on-Dry)',
      brushRecommendation: '둥근붓 6~10호',
      tipsKo: `${mode.guideHintKo} 마른 뒤 겹쳐 칠하거나(Glazing), 밝은 형태 주변을 감싸 칠해(Negative Painting) 모양을 살릴 수 있습니다.`,
    },
    {
      stepNumber: 3 as const,
      titleKo: '3구간 · 중간 어둠과 그림자',
      subtitleKo: '입체감을 만드는 주 그림자와 반사광 경계 색면',
      valueRange: '명도 25% ~ 48% (Mid-Dark)',
      dilutionGuide: '중간~진한 농도 (크림 점도)',
      paperConditionKo: '반건조~마른 종이',
      brushRecommendation: '둥근붓 4~8호',
      tipsKo:
        '보색이나 울트라마린·번트 시에나 조합으로 투명한 그림자를 쌓으세요. 필요하면 어두운 색 위에 젖은 붓으로 빛 줄기를 닦아낼 수도 있습니다.',
    },
    {
      stepNumber: 4 as const,
      titleKo:
        linerActive && settings.pigmentLiner.shadowMode === 'contour-with-hatching'
          ? '4단계 · 45° 펜 해칭 마감'
          : '4구간 · 최암부 및 악센트',
      subtitleKo:
        linerActive && settings.pigmentLiner.shadowMode === 'contour-with-hatching'
          ? '짙은 물감 대신 방수 펜 해칭으로 어두운 그림자 깊이 마감'
          : '시선을 고정하는 가장 어두운 점·선·틈새 명암',
      valueRange: '명도 25% 미만 (Deep Accent)',
      dilutionGuide:
        linerActive && settings.pigmentLiner.shadowMode === 'contour-with-hatching'
          ? '맑은 밑색 유지 + 펜 해칭'
          : '진한 원액 (물기 최소)',
      paperConditionKo:
        linerActive && settings.pigmentLiner.shadowMode === 'contour-with-hatching'
          ? '완전 건조 후 펜 해칭'
          : '완전 건조 후 정밀 터치',
      brushRecommendation:
        linerActive ? `피그먼트 라이너 ${nibLabel}` : '세필 1~4호',
      tipsKo: linerActive ? linerStep4Tip : step4TipByMode[mode.id] ?? step4TipByMode.standard,
    },
  ];

  const washSteps: WashStepGuide[] = stageMeta.map((meta, idx) => {
    const rawSwatches = extractTopMixingRecipes(stageSamples[idx], gamutModel, 3);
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
    linerSheetBuffer: linerSheetOut,
    stepMaskBuffers: stepBuffers,
    isolatedMaskBuffers: isolatedBuffers,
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
    linerSheetData: raw.linerSheetBuffer ? toImageData(raw.linerSheetBuffer) : undefined,
    stepMasks: raw.stepMaskBuffers.map(toImageData),
    isolatedMasks: raw.isolatedMaskBuffers.map(toImageData),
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

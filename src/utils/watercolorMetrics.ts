import { WatercolorModeId } from '../types/studio';
import { clamp255, rgbToLab } from './colorScience';

export interface WatercolorDiagnostics {
  blockDeltaE00: number;
  pixelDeltaE00: number;
  meanDeltaA: number;
  meanDeltaB: number;
  castPenalty: number;
  msSsim: number;
  gradHistLoss: number;
  edgeF1: number;
  chamferDist: number;
  toneEmd: number;
  darkP5Actual: number;
  darkP5Golden: number;
  darkP5Lift: number;
}

export interface WatercolorEvalResult {
  totalLoss: number;
  colorLoss: number;
  structLoss: number;
  edgeLoss: number;
  toneLoss: number;
  diagnostics: WatercolorDiagnostics;
}

/**
 * Resizes and center-crops an RGBA buffer to exact target dimensions while preserving aspect ratio.
 */
export function fitCenterCropRgba(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Uint8ClampedArray {
  if (srcW === dstW && srcH === dstH) {
    return new Uint8ClampedArray(src);
  }

  const out = new Uint8ClampedArray(dstW * dstH * 4);
  const scale = Math.max(dstW / Math.max(1, srcW), dstH / Math.max(1, srcH));
  const cropW = dstW / scale;
  const cropH = dstH / scale;
  const startX = (srcW - cropW) * 0.5;
  const startY = (srcH - cropH) * 0.5;

  for (let y = 0; y < dstH; y++) {
    const sy = Math.max(0, Math.min(srcH - 1, startY + ((y + 0.5) / dstH) * cropH - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const dy = sy - y0;

    for (let x = 0; x < dstW; x++) {
      const sx = Math.max(0, Math.min(srcW - 1, startX + ((x + 0.5) / dstW) * cropW - 0.5));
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
        out[dstIdx + ch] = clamp255(top * (1 - dy) + bot * dy);
      }
      out[dstIdx + 3] = 255;
    }
  }

  return out;
}

/**
 * Normalizes golden & actual buffers to common dimensions bounded by targetLongSide.
 */
export function alignGoldenAndActual(
  golden: Uint8ClampedArray,
  gW: number,
  gH: number,
  actual: Uint8ClampedArray,
  aW: number,
  aH: number,
  targetLongSide = 1024
): { golden: Uint8ClampedArray; actual: Uint8ClampedArray; width: number; height: number } {
  const refAspect = aW / Math.max(1, aH);
  const maxDim = Math.min(targetLongSide, Math.max(aW, aH, gW, gH));
  const width = refAspect >= 1 ? maxDim : Math.max(32, Math.round(maxDim * refAspect));
  const height = refAspect >= 1 ? Math.max(32, Math.round(maxDim / refAspect)) : maxDim;

  return {
    golden: fitCenterCropRgba(golden, gW, gH, width, height),
    actual: fitCenterCropRgba(actual, aW, aH, width, height),
    width,
    height,
  };
}

/**
 * Accurate CIEDE2000 perceptual color difference between two CIELAB triplets.
 */
export function ciede2000(
  lab1: [number, number, number],
  lab2: [number, number, number]
): number {
  const [L1, a1, b1] = lab1;
  const [L2, a2, b2] = lab2;

  const C1 = Math.sqrt(a1 * a1 + b1 * b1);
  const C2 = Math.sqrt(a2 * a2 + b2 * b2);
  const Cbar = 0.5 * (C1 + C2);
  const Cbar7 = Math.pow(Cbar, 7);
  const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + Math.pow(25, 7))));

  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.sqrt(a1p * a1p + b1 * b1);
  const C2p = Math.sqrt(a2p * a2p + b2 * b2);

  const hp = (b: number, ap: number) => {
    if (b === 0 && ap === 0) return 0;
    const deg = (Math.atan2(b, ap) * 180) / Math.PI;
    return deg >= 0 ? deg : deg + 360;
  };
  const h1p = hp(b1, a1p);
  const h2p = hp(b2, a2p);

  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    if (Math.abs(h2p - h1p) <= 180) dhp = h2p - h1p;
    else if (h2p - h1p > 180) dhp = h2p - h1p - 360;
    else dhp = h2p - h1p + 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(((dhp * 0.5) * Math.PI) / 180);

  const Lbarp = 0.5 * (L1 + L2);
  const Cbarp = 0.5 * (C1p + C2p);
  let hbarp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) hbarp = 0.5 * (h1p + h2p);
    else if (h1p + h2p < 360) hbarp = 0.5 * (h1p + h2p + 360);
    else hbarp = 0.5 * (h1p + h2p - 360);
  }

  const rad = (deg: number) => (deg * Math.PI) / 180;
  const T =
    1 -
    0.17 * Math.cos(rad(hbarp - 30)) +
    0.24 * Math.cos(rad(2 * hbarp)) +
    0.32 * Math.cos(rad(3 * hbarp + 6)) -
    0.2 * Math.cos(rad(4 * hbarp - 63));

  const dTheta = 30 * Math.exp(-Math.pow((hbarp - 275) / 25, 2));
  const Cbarp7 = Math.pow(Cbarp, 7);
  const RC = 2 * Math.sqrt(Cbarp7 / (Cbarp7 + Math.pow(25, 7)));
  const Lbarp50Sq = Math.pow(Lbarp - 50, 2);
  const SL = 1 + (0.015 * Lbarp50Sq) / Math.sqrt(20 + Lbarp50Sq);
  const SC = 1 + 0.045 * Cbarp;
  const SH = 1 + 0.015 * Cbarp * T;
  const RT = -Math.sin(rad(2 * dTheta)) * RC;

  const termL = dLp / SL;
  const termC = dCp / SC;
  const termH = dHp / SH;

  return Math.sqrt(termL * termL + termC * termC + termH * termH + RT * termC * termH);
}

function extractLumaField(rgba: Uint8ClampedArray, w: number, h: number): Float32Array {
  const n = w * h;
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    lum[i] = (0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]) / 255;
  }
  return lum;
}

function downsample2x(field: Float32Array, w: number, h: number): { data: Float32Array; w: number; h: number } {
  const nw = Math.max(4, Math.floor(w / 2));
  const nh = Math.max(4, Math.floor(h / 2));
  const out = new Float32Array(nw * nh);
  for (let y = 0; y < nh; y++) {
    const y0 = Math.min(h - 1, y * 2);
    const y1 = Math.min(h - 1, y0 + 1);
    for (let x = 0; x < nw; x++) {
      const x0 = Math.min(w - 1, x * 2);
      const x1 = Math.min(w - 1, x0 + 1);
      out[y * nw + x] =
        0.25 * (field[y0 * w + x0] + field[y0 * w + x1] + field[y1 * w + x0] + field[y1 * w + x1]);
    }
  }
  return { data: out, w: nw, h: nh };
}

function computeSsimSingleScale(a: Float32Array, b: Float32Array, w: number, h: number): number {
  const C1 = 0.01 * 0.01;
  const C2 = 0.03 * 0.03;
  const step = Math.max(1, Math.floor(Math.min(w, h) / 48));
  const winR = Math.max(2, Math.min(4, Math.floor(Math.min(w, h) / 16)));
  let ssimSum = 0;
  let count = 0;

  for (let y = winR; y < h - winR; y += step) {
    for (let x = winR; x < w - winR; x += step) {
      let sumA = 0;
      let sumB = 0;
      let sumA2 = 0;
      let sumB2 = 0;
      let sumAB = 0;
      let n = 0;
      for (let dy = -winR; dy <= winR; dy++) {
        const row = (y + dy) * w;
        for (let dx = -winR; dx <= winR; dx++) {
          const va = a[row + x + dx];
          const vb = b[row + x + dx];
          sumA += va;
          sumB += vb;
          sumA2 += va * va;
          sumB2 += vb * vb;
          sumAB += va * vb;
          n++;
        }
      }
      const muA = sumA / n;
      const muB = sumB / n;
      const varA = Math.max(0, sumA2 / n - muA * muA);
      const varB = Math.max(0, sumB2 / n - muB * muB);
      const covAB = sumAB / n - muA * muB;

      const ssim =
        ((2 * muA * muB + C1) * (2 * covAB + C2)) /
        ((muA * muA + muB * muB + C1) * (varA + varB + C2));
      ssimSum += Math.max(0, Math.min(1, ssim));
      count++;
    }
  }

  return count > 0 ? ssimSum / count : 1;
}

function computeMsSsim(lumA: Float32Array, lumB: Float32Array, w: number, h: number): number {
  const s1 = computeSsimSingleScale(lumA, lumB, w, h);
  const d1A = downsample2x(lumA, w, h);
  const d1B = downsample2x(lumB, w, h);
  const s2 = computeSsimSingleScale(d1A.data, d1B.data, d1A.w, d1A.h);
  const d2A = downsample2x(d1A.data, d1A.w, d1A.h);
  const d2B = downsample2x(d1B.data, d1B.w, d1B.h);
  const s3 = computeSsimSingleScale(d2A.data, d2B.data, d2A.w, d2A.h);

  return Math.max(0, Math.min(1, s1 * 0.35 + s2 * 0.4 + s3 * 0.25));
}

function computeGradientOrientationHist(lum: Float32Array, w: number, h: number): Float64Array {
  const bins = new Float64Array(8);
  let totalMag = 0;
  for (let y = 1; y < h - 1; y += 2) {
    for (let x = 1; x < w - 1; x += 2) {
      const idx = y * w + x;
      const gx =
        -lum[idx - w - 1] - 2 * lum[idx - 1] - lum[idx + w - 1] +
        lum[idx - w + 1] + 2 * lum[idx + 1] + lum[idx + w + 1];
      const gy =
        -lum[idx - w - 1] - 2 * lum[idx - w] - lum[idx - w + 1] +
        lum[idx + w - 1] + 2 * lum[idx + w] + lum[idx + w + 1];
      const mag = Math.hypot(gx, gy);
      if (mag > 0.025) {
        let ang = Math.atan2(gy, gx);
        if (ang < 0) ang += Math.PI;
        const bin = Math.min(7, Math.floor((ang / Math.PI) * 8));
        bins[bin] += mag;
        totalMag += mag;
      }
    }
  }
  if (totalMag > 1e-6) {
    for (let i = 0; i < 8; i++) bins[i] /= totalMag;
  }
  return bins;
}

function separableGaussianBlur(field: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.max(1, Math.ceil(sigma * 2.2));
  const kernel = new Float32Array(r * 2 + 1);
  let kSum = 0;
  for (let i = -r; i <= r; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    kernel[i + r] = v;
    kSum += v;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= kSum;

  const tmp = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = -r; k <= r; k++) {
        const xx = Math.max(0, Math.min(w - 1, x + k));
        acc += field[row + xx] * kernel[k + r];
      }
      tmp[row + x] = acc;
    }
  }

  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = -r; k <= r; k++) {
        const yy = Math.max(0, Math.min(h - 1, y + k));
        acc += tmp[yy * w + x] * kernel[k + r];
      }
      out[y * w + x] = acc;
    }
  }
  return out;
}

function extractDogEdgeBinary(lum: Float32Array, w: number, h: number): Uint8Array {
  const g1 = separableGaussianBlur(lum, w, h, 1.0);
  const g2 = separableGaussianBlur(lum, w, h, 2.0);
  const edges = new Uint8Array(w * h);
  for (let i = 0; i < edges.length; i++) {
    if (g2[i] - g1[i] > 0.016) {
      edges[i] = 1;
    }
  }
  return edges;
}

function computeDistanceField2px(edges: Uint8Array, w: number, h: number): Float32Array {
  const maxD = 4;
  const dist = new Float32Array(w * h);
  dist.fill(maxD);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (edges[i]) {
        dist[i] = 0;
        continue;
      }
      let best = maxD;
      for (let dy = -3; dy <= 3; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -3; dx <= 3; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          if (edges[yy * w + xx]) {
            const d = Math.hypot(dx, dy);
            if (d < best) best = d;
          }
        }
      }
      dist[i] = best;
    }
  }
  return dist;
}

function computeToneMetrics(lumGolden: Float32Array, lumActual: Float32Array) {
  const bins = 64;
  const hG = new Float64Array(bins);
  const hA = new Float64Array(bins);
  const n = lumGolden.length;

  for (let i = 0; i < n; i++) {
    const bG = Math.min(bins - 1, Math.max(0, Math.floor(lumGolden[i] * bins)));
    const bA = Math.min(bins - 1, Math.max(0, Math.floor(lumActual[i] * bins)));
    hG[bG]++;
    hA[bA]++;
  }

  let cdfG = 0;
  let cdfA = 0;
  let emd = 0;
  let p5G = -1;
  let p5A = -1;

  for (let b = 0; b < bins; b++) {
    cdfG += hG[b] / n;
    cdfA += hA[b] / n;
    emd += Math.abs(cdfG - cdfA) / bins;
    if (p5G < 0 && cdfG >= 0.05) p5G = (b + 0.5) / bins;
    if (p5A < 0 && cdfA >= 0.05) p5A = (b + 0.5) / bins;
  }

  const darkP5Golden = Math.max(0, p5G);
  const darkP5Actual = Math.max(0, p5A);
  const darkP5Lift = Math.max(0, darkP5Actual - darkP5Golden);

  return { toneEmd: emd, darkP5Actual, darkP5Golden, darkP5Lift };
}

/**
 * Computes the 4-component quantitative watercolor quality loss between
 * an AI Golden Reference image and an engine output image.
 */
export function evaluateWatercolorQuality(
  goldenRgba: Uint8ClampedArray,
  actualRgba: Uint8ClampedArray,
  width: number,
  height: number,
  modeId: WatercolorModeId = 'standard'
): WatercolorEvalResult {
  // 1) Color & Color-Cast Loss (16x16 block CIEDE2000 + pixel CIEDE2000 + global a*/b* cast)
  const blockSize = Math.max(8, Math.round(Math.min(width, height) / 32));
  let blockDeltaSum = 0;
  let blockCount = 0;
  let sumDa = 0;
  let sumDb = 0;

  for (let by = 0; by + blockSize <= height; by += blockSize) {
    for (let bx = 0; bx + blockSize <= width; bx += blockSize) {
      let rG = 0, gG = 0, bG = 0;
      let rA = 0, gA = 0, bA = 0;
      let cnt = 0;
      for (let dy = 0; dy < blockSize; dy += 2) {
        const row = (by + dy) * width;
        for (let dx = 0; dx < blockSize; dx += 2) {
          const p = (row + bx + dx) * 4;
          rG += goldenRgba[p];
          gG += goldenRgba[p + 1];
          bG += goldenRgba[p + 2];
          rA += actualRgba[p];
          gA += actualRgba[p + 1];
          bA += actualRgba[p + 2];
          cnt++;
        }
      }
      const labG = rgbToLab(rG / cnt, gG / cnt, bG / cnt);
      const labA = rgbToLab(rA / cnt, gA / cnt, bA / cnt);
      blockDeltaSum += ciede2000(labG, labA);
      sumDa += labA[1] - labG[1];
      sumDb += labA[2] - labG[2];
      blockCount++;
    }
  }

  let pixelDeltaSum = 0;
  let pixelSamples = 0;
  const stride = Math.max(2, Math.floor(Math.min(width, height) / 64));
  for (let y = 0; y < height; y += stride) {
    for (let x = 0; x < width; x += stride) {
      const p = (y * width + x) * 4;
      const labG = rgbToLab(goldenRgba[p], goldenRgba[p + 1], goldenRgba[p + 2]);
      const labA = rgbToLab(actualRgba[p], actualRgba[p + 1], actualRgba[p + 2]);
      pixelDeltaSum += ciede2000(labG, labA);
      pixelSamples++;
    }
  }

  const blockDeltaE00 = blockCount > 0 ? blockDeltaSum / blockCount : 0;
  const pixelDeltaE00 = pixelSamples > 0 ? pixelDeltaSum / pixelSamples : 0;
  const meanDeltaA = blockCount > 0 ? sumDa / blockCount : 0;
  const meanDeltaB = blockCount > 0 ? sumDb / blockCount : 0;

  // Extra penalty for blue/cold cast drift (negative deltaB) or strong green/magenta drift
  const blueCastPenalty = meanDeltaB < -1.8 ? Math.abs(meanDeltaB + 1.8) * 0.045 : 0;
  const generalCastPenalty =
    Math.max(0, Math.abs(meanDeltaA) - 2.2) * 0.02 + Math.max(0, Math.abs(meanDeltaB) - 2.5) * 0.025;
  const castPenalty = blueCastPenalty + generalCastPenalty;

  const colorLoss = Math.min(1.5, (blockDeltaE00 * 0.72 + pixelDeltaE00 * 0.28) / 28 + castPenalty);

  // 2) Structural & Brushstroke Orientation Similarity (MS-SSIM + Sobel Gradient Histogram)
  const lumG = extractLumaField(goldenRgba, width, height);
  const lumA = extractLumaField(actualRgba, width, height);
  const msSsim = computeMsSsim(lumG, lumA, width, height);

  const histG = computeGradientOrientationHist(lumG, width, height);
  const histA = computeGradientOrientationHist(lumA, width, height);
  let histL1 = 0;
  for (let i = 0; i < 8; i++) histL1 += Math.abs(histG[i] - histA[i]);
  const gradHistLoss = histL1 * 0.5; // 0..1

  const structLoss = (1 - msSsim) * 0.72 + gradHistLoss * 0.28;

  // 3) Edge & Wet-Edge Fidelity (DoG Edge Tolerant F1 + Chamfer Distance)
  // Downsample to <= 256px for fast, clean topological edge distance
  const edgeEvalW = Math.min(width, 256);
  const edgeEvalH = Math.max(32, Math.round((edgeEvalW / Math.max(1, width)) * height));
  const smallG = extractLumaField(fitCenterCropRgba(goldenRgba, width, height, edgeEvalW, edgeEvalH), edgeEvalW, edgeEvalH);
  const smallA = extractLumaField(fitCenterCropRgba(actualRgba, width, height, edgeEvalW, edgeEvalH), edgeEvalW, edgeEvalH);
  const edgeG = extractDogEdgeBinary(smallG, edgeEvalW, edgeEvalH);
  const edgeA = extractDogEdgeBinary(smallA, edgeEvalW, edgeEvalH);

  const distG = computeDistanceField2px(edgeG, edgeEvalW, edgeEvalH);
  const distA = computeDistanceField2px(edgeA, edgeEvalW, edgeEvalH);

  let countG = 0;
  let countA = 0;
  let matchG = 0;
  let matchA = 0;
  let chamferSum = 0;

  for (let i = 0; i < edgeG.length; i++) {
    if (edgeG[i]) {
      countG++;
      chamferSum += distA[i];
      if (distA[i] <= 2.1) matchG++;
    }
    if (edgeA[i]) {
      countA++;
      chamferSum += distG[i];
      if (distG[i] <= 2.1) matchA++;
    }
  }

  let edgeF1 = 1;
  let chamferDist = 0;
  if (countG + countA > 0) {
    const precision = countA > 0 ? matchA / countA : 1;
    const recall = countG > 0 ? matchG / countG : 1;
    edgeF1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
    chamferDist = chamferSum / (countG + countA);
  }
  const edgeLoss = Math.min(1.5, (1 - edgeF1) * 0.65 + (chamferDist / 4.0) * 0.35);

  // 4) Tonal Distribution & Black-Point Lift (64-bin Histogram EMD + 5th percentile floor)
  const tone = computeToneMetrics(lumG, lumA);
  const toneLoss = Math.min(1.5, tone.toneEmd * 4.5 + tone.darkP5Lift * 2.2);

  // Mode-adaptive composite weights (urban & botanical emphasize edge preservation)
  const weights =
    modeId === 'urban' || modeId === 'botanical'
      ? { w1: 0.32, w2: 0.27, w3: 0.26, w4: 0.15 }
      : { w1: 0.35, w2: 0.30, w3: 0.20, w4: 0.15 };

  const totalLoss =
    weights.w1 * colorLoss +
    weights.w2 * structLoss +
    weights.w3 * edgeLoss +
    weights.w4 * toneLoss;

  return {
    totalLoss,
    colorLoss,
    structLoss,
    edgeLoss,
    toneLoss,
    diagnostics: {
      blockDeltaE00,
      pixelDeltaE00,
      meanDeltaA,
      meanDeltaB,
      castPenalty,
      msSsim,
      gradHistLoss,
      edgeF1,
      chamferDist,
      toneEmd: tone.toneEmd,
      darkP5Actual: tone.darkP5Actual,
      darkP5Golden: tone.darkP5Golden,
      darkP5Lift: tone.darkP5Lift,
    },
  };
}

/**
 * Generates an RGBA perceptual error heatmap comparing golden vs actual output.
 * Cool slate = accurate, Amber = moderate drift, Crimson = high color/tone mismatch.
 */
export function buildErrorHeatmapRgba(
  goldenRgba: Uint8ClampedArray,
  actualRgba: Uint8ClampedArray,
  width: number,
  height: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const p = i * 4;
    const dr = Math.abs(actualRgba[p] - goldenRgba[p]) / 255;
    const dg = Math.abs(actualRgba[p + 1] - goldenRgba[p + 1]) / 255;
    const db = Math.abs(actualRgba[p + 2] - goldenRgba[p + 2]) / 255;
    const err = Math.min(1, (dr * 0.32 + dg * 0.43 + db * 0.25) * 2.8);

    // Slate-Navy (#1E293B) -> Teal -> Amber (#F59E0B) -> Crimson (#EF4444)
    let r = 30;
    let g = 41;
    let b = 59;
    if (err < 0.35) {
      const t = err / 0.35;
      r = 30 + t * (16 - 30);
      g = 41 + t * (185 - 41);
      b = 59 + t * (129 - 59);
    } else if (err < 0.7) {
      const t = (err - 0.35) / 0.35;
      r = 16 + t * (245 - 16);
      g = 185 + t * (158 - 185);
      b = 129 + t * (11 - 129);
    } else {
      const t = (err - 0.7) / 0.3;
      r = 245 + t * (239 - 245);
      g = 158 + t * (68 - 158);
      b = 11 + t * (68 - 11);
    }

    out[p] = clamp255(r);
    out[p + 1] = clamp255(g);
    out[p + 2] = clamp255(b);
    out[p + 3] = 255;
  }
  return out;
}

import { MixingRecipe, WashStageMetadata } from '../types/studio';
import {
  clamp255,
  DEFAULT_PAPER_WHITE_RGB,
  oklabToSrgb,
  srgbToLinear,
  srgbToOklab,
} from './colorScience';
import { PaletteGamutLut, solveFastMixingRecipe } from './gamutLutBuilder';

export interface ValueAndWashOutputs {
  width: number;
  height: number;
  grayscaleRgba: Uint8ClampedArray;
  notan3Rgba: Uint8ClampedArray;
  notan5Rgba: Uint8ClampedArray;
  notan3ColorRgba: Uint8ClampedArray;
  notan5ColorRgba: Uint8ClampedArray;
  wash1ReserveRgba: Uint8ClampedArray;
  wash2FirstWashRgba: Uint8ClampedArray;
  wash3MidtoneRgba: Uint8ClampedArray;
  wash4DarkAccentRgba: Uint8ClampedArray;
  washStages: WashStageMetadata[];
}

export function computeOklabMap(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): { lMap: Float32Array; aMap: Float32Array; bMap: Float32Array } {
  const n = width * height;
  const lMap = new Float32Array(n);
  const aMap = new Float32Array(n);
  const bMap = new Float32Array(n);

  const linLut = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    linLut[i] = srgbToLinear(i);
  }

  for (let i = 0; i < n; i++) {
    const idx = i * 4;
    const r = linLut[rgba[idx]];
    const g = linLut[rgba[idx + 1]];
    const b = linLut[rgba[idx + 2]];

    const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
    const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
    const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;

    const l_ = Math.cbrt(Math.max(0, l));
    const m_ = Math.cbrt(Math.max(0, m));
    const s_ = Math.cbrt(Math.max(0, s));

    lMap[i] = Math.max(
      0,
      Math.min(1, 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_)
    );
    aMap[i] = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
    bMap[i] = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  }

  return { lMap, aMap, bMap };
}

export function computeHistogramWeightedThresholds(
  lMap: Float32Array,
  numClasses: 3 | 5
): { thresholds: number[]; centroids: number[] } {
  const BINS = 128;
  const hist = new Float64Array(BINS);
  for (let i = 0; i < lMap.length; i++) {
    const bin = Math.min(BINS - 1, Math.max(0, Math.floor(lMap[i] * (BINS - 1))));
    hist[bin]++;
  }

  const total = lMap.length || 1;
  const centroids: number[] = [];
  let running = 0;
  let nextPctIdx = 0;
  const targetPcts =
    numClasses === 3 ? [0.14, 0.52, 0.88] : [0.08, 0.28, 0.52, 0.75, 0.93];

  for (let b = 0; b < BINS && nextPctIdx < targetPcts.length; b++) {
    running += hist[b];
    while (nextPctIdx < targetPcts.length && running / total >= targetPcts[nextPctIdx]) {
      centroids.push(b / (BINS - 1));
      nextPctIdx++;
    }
  }
  while (centroids.length < numClasses) {
    centroids.push((centroids.length + 0.5) / numClasses);
  }

  const sums = new Float64Array(numClasses);
  const counts = new Float64Array(numClasses);

  for (let iter = 0; iter < 12; iter++) {
    sums.fill(0);
    counts.fill(0);

    for (let b = 0; b < BINS; b++) {
      const count = hist[b];
      if (count === 0) continue;
      const val = b / (BINS - 1);
      let bestC = 0;
      let bestD = Infinity;
      for (let c = 0; c < numClasses; c++) {
        const d = Math.abs(val - centroids[c]);
        if (d < bestD) {
          bestD = d;
          bestC = c;
        }
      }
      sums[bestC] += val * count;
      counts[bestC] += count;
    }

    for (let c = 0; c < numClasses; c++) {
      if (counts[c] > 0) {
        centroids[c] = sums[c] / counts[c];
      }
    }
    centroids.sort((a, b) => a - b);
  }

  const thresholds: number[] = [];
  for (let c = 0; c < numClasses - 1; c++) {
    thresholds.push((centroids[c] + centroids[c + 1]) * 0.5);
  }

  return { thresholds, centroids };
}

function smoothLabelMapMajority(
  labels: Uint8Array,
  width: number,
  height: number,
  numClasses: number,
  radius: 1 | 2
): Uint8Array {
  const out = new Uint8Array(labels.length);
  const counts = new Uint16Array(numClasses);

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);

      counts.fill(0);
      for (let ny = y0; ny <= y1; ny++) {
        const rowOffset = ny * width;
        for (let nx = x0; nx <= x1; nx++) {
          counts[labels[rowOffset + nx]]++;
        }
      }

      const centerLabel = labels[y * width + x];
      let bestLabel = centerLabel;
      let bestCount = counts[centerLabel];
      for (let c = 0; c < numClasses; c++) {
        if (counts[c] > bestCount) {
          bestCount = counts[c];
          bestLabel = c;
        }
      }
      out[y * width + x] = bestLabel;
    }
  }

  return out;
}

function classifyLabels(lMap: Float32Array, thresholds: number[]): Uint8Array {
  const labels = new Uint8Array(lMap.length);
  const tLen = thresholds.length;
  for (let i = 0; i < lMap.length; i++) {
    const v = lMap[i];
    let cls = 0;
    while (cls < tLen && v > thresholds[cls]) {
      cls++;
    }
    labels[i] = cls;
  }
  return labels;
}

function renderNotanBuffer(
  labels: Uint8Array,
  tonePalette: number[],
  width: number,
  height: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < labels.length; i++) {
    const g = tonePalette[labels[i]] ?? 128;
    const idx = i * 4;
    out[idx] = g;
    out[idx + 1] = g;
    out[idx + 2] = g;
    out[idx + 3] = 255;
  }
  return out;
}

/**
 * Color Notan Buffer:
 * Snaps perceptual Lightness L strictly to the clean 3- or 5-step Notan value levels
 * while preserving each region's smoothed watercolor hue & chroma (a, b),
 * so painters see exact color-plus-value blocks at once.
 */
function renderColorNotanBuffer(
  labels: Uint8Array,
  oklabLPalette: number[],
  aMap: Float32Array,
  bMap: Float32Array,
  width: number,
  height: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const cls = labels[i];
      const targetL = oklabLPalette[cls] ?? 0.55;

      // Average (a, b) only within neighbors sharing the same tonal mass for crisp paintable shapes
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(width - 1, x + 1);
      let sumA = 0;
      let sumB = 0;
      let cnt = 0;
      for (let ny = y0; ny <= y1; ny++) {
        const row = ny * width;
        for (let nx = x0; nx <= x1; nx++) {
          const ni = row + nx;
          if (labels[ni] === cls) {
            sumA += aMap[ni];
            sumB += bMap[ni];
            cnt++;
          }
        }
      }

      const avgA = cnt > 0 ? sumA / cnt : aMap[i];
      const avgB = cnt > 0 ? sumB / cnt : bMap[i];
      // Slightly tame extreme chroma at darkest/brightest Notan steps so colors stay natural inside sRGB gamut
      const chromaScale = targetL > 0.9 || targetL < 0.25 ? 0.72 : 1.0;
      const [r, g, b] = oklabToSrgb(targetL, avgA * chromaScale, avgB * chromaScale);
      const idx = i * 4;
      out[idx] = r;
      out[idx + 1] = g;
      out[idx + 2] = b;
      out[idx + 3] = 255;
    }
  }

  return out;
}

function sampleStageRecipes(
  srcRgba: Uint8ClampedArray,
  maskBits: Uint8Array,
  lutModel: PaletteGamutLut,
  maxRecipes = 2
): MixingRecipe[] {
  const candidates: Array<{ r: number; g: number; b: number; l: number }> = [];
  const total = maskBits.length;
  const stride = Math.max(1, Math.floor(total / 2500));

  for (let i = 0; i < total; i += stride) {
    if (!maskBits[i]) continue;
    const idx = i * 4;
    const r = srcRgba[idx];
    const g = srcRgba[idx + 1];
    const b = srcRgba[idx + 2];
    const ok = srgbToOklab(r, g, b);
    candidates.push({ r, g, b, l: ok[0] });
  }

  if (candidates.length === 0) return [];
  candidates.sort((a, b) => a.l - b.l);

  const pickIndices =
    maxRecipes === 1 || candidates.length < 4
      ? [Math.floor(candidates.length * 0.5)]
      : [Math.floor(candidates.length * 0.25), Math.floor(candidates.length * 0.72)];

  const recipes: MixingRecipe[] = [];
  const seenKeys = new Set<string>();

  for (const pi of pickIndices) {
    const c = candidates[pi];
    const recipe = solveFastMixingRecipe([c.r, c.g, c.b], lutModel);
    const key =
      recipe.ingredients.map((ing) => `${ing.pigment.id}:${ing.ratioPercent}`).join('+') +
      `@${recipe.dilutionMetaphor}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      recipes.push(recipe);
    }
  }

  return recipes;
}

export function buildValueAndWashAnalysis(
  srcRgba: Uint8ClampedArray,
  width: number,
  height: number,
  paperWhiteRgb: [number, number, number] = DEFAULT_PAPER_WHITE_RGB,
  lutModel: PaletteGamutLut
): ValueAndWashOutputs {
  const n = width * height;
  const { lMap, aMap, bMap } = computeOklabMap(srcRgba, width, height);

  // 1. Continuous perceptual grayscale
  const grayscaleRgba = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    const v = clamp255(Math.pow(lMap[i], 1.12) * 255);
    const idx = i * 4;
    grayscaleRgba[idx] = v;
    grayscaleRgba[idx + 1] = v;
    grayscaleRgba[idx + 2] = v;
    grayscaleRgba[idx + 3] = 255;
  }

  // 2. 3-Step Notan Value Grouping (Grayscale + Color Notan)
  const { thresholds: t3 } = computeHistogramWeightedThresholds(lMap, 3);
  const raw3 = classifyLabels(lMap, t3);
  const clean3 = smoothLabelMapMajority(
    smoothLabelMapMajority(raw3, width, height, 3, 2),
    width,
    height,
    3,
    1
  );
  const notan3Rgba = renderNotanBuffer(clean3, [34, 132, 244], width, height);
  const notan3ColorRgba = renderColorNotanBuffer(
    clean3,
    [0.29, 0.62, 0.94],
    aMap,
    bMap,
    width,
    height
  );

  // 3. 5-Step Notan Value Grouping (Grayscale + Color Notan)
  const { thresholds: t5 } = computeHistogramWeightedThresholds(lMap, 5);
  const raw5 = classifyLabels(lMap, t5);
  const clean5 = smoothLabelMapMajority(raw5, width, height, 5, 1);
  const notan5Rgba = renderNotanBuffer(clean5, [28, 78, 134, 192, 246], width, height);
  const notan5ColorRgba = renderColorNotanBuffer(
    clean5,
    [0.24, 0.44, 0.63, 0.80, 0.95],
    aMap,
    bMap,
    width,
    height
  );

  // 4. Multi-Stage Wash Sequencer Masks
  const paperOk = srgbToOklab(...paperWhiteRgb);
  const reserveFloorL = Math.max(0.84, Math.min(0.955, paperOk[0] - 0.045));

  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) {
    hist[Math.min(255, Math.floor(lMap[i] * 255))]++;
  }
  const targetDarkCount = Math.round(n * 0.11);
  let accDark = 0;
  let darkCutBin = 72;
  for (let b = 0; b < 256; b++) {
    accDark += hist[b];
    if (accDark >= targetDarkCount) {
      darkCutBin = b;
      break;
    }
  }
  const darkCutL = Math.max(0.24, Math.min(0.46, darkCutBin / 255));

  const maskReserve = new Uint8Array(n);
  const maskFirstWash = new Uint8Array(n);
  const maskMidtone = new Uint8Array(n);
  const maskDarkAccent = new Uint8Array(n);

  let reserveCount = 0;
  let firstWashCount = 0;
  let midtoneCount = 0;
  let darkCount = 0;

  for (let i = 0; i < n; i++) {
    const l = lMap[i];
    const cls3 = clean3[i];
    if (l >= reserveFloorL) {
      maskReserve[i] = 1;
      reserveCount++;
    } else if (l <= darkCutL || (cls3 === 0 && l <= darkCutL + 0.06)) {
      maskDarkAccent[i] = 1;
      darkCount++;
    } else if (cls3 === 2 || l >= t3[1]) {
      maskFirstWash[i] = 1;
      firstWashCount++;
    } else {
      maskMidtone[i] = 1;
      midtoneCount++;
    }
  }

  const pct = (c: number) => Math.max(1, Math.round((c / Math.max(1, n)) * 100));

  const wash1ReserveRgba = new Uint8ClampedArray(n * 4);
  const wash2FirstWashRgba = new Uint8ClampedArray(n * 4);
  const wash3MidtoneRgba = new Uint8ClampedArray(n * 4);
  const wash4DarkAccentRgba = new Uint8ClampedArray(n * 4);

  for (let i = 0; i < n; i++) {
    const idx = i * 4;
    const sr = srcRgba[idx];
    const sg = srcRgba[idx + 1];
    const sb = srcRgba[idx + 2];
    const gray = grayscaleRgba[idx];

    if (maskReserve[i]) {
      wash1ReserveRgba[idx] = clamp255(gray * 0.35 + 225 * 0.65);
      wash1ReserveRgba[idx + 1] = clamp255(gray * 0.35 + 29 * 0.65);
      wash1ReserveRgba[idx + 2] = clamp255(gray * 0.35 + 72 * 0.65);
    } else {
      const muted = Math.round(gray * 0.8 + 38);
      wash1ReserveRgba[idx] = muted;
      wash1ReserveRgba[idx + 1] = muted;
      wash1ReserveRgba[idx + 2] = muted;
    }
    wash1ReserveRgba[idx + 3] = 255;

    if (maskFirstWash[i]) {
      wash2FirstWashRgba[idx] = sr;
      wash2FirstWashRgba[idx + 1] = sg;
      wash2FirstWashRgba[idx + 2] = sb;
    } else if (maskReserve[i]) {
      wash2FirstWashRgba[idx] = paperWhiteRgb[0];
      wash2FirstWashRgba[idx + 1] = paperWhiteRgb[1];
      wash2FirstWashRgba[idx + 2] = paperWhiteRgb[2];
    } else {
      const ghost = Math.round(gray * 0.25 + 185);
      wash2FirstWashRgba[idx] = ghost;
      wash2FirstWashRgba[idx + 1] = ghost;
      wash2FirstWashRgba[idx + 2] = ghost;
    }
    wash2FirstWashRgba[idx + 3] = 255;

    if (maskMidtone[i]) {
      wash3MidtoneRgba[idx] = sr;
      wash3MidtoneRgba[idx + 1] = sg;
      wash3MidtoneRgba[idx + 2] = sb;
    } else {
      const ghost = Math.round(gray * 0.22 + 194);
      wash3MidtoneRgba[idx] = ghost;
      wash3MidtoneRgba[idx + 1] = ghost;
      wash3MidtoneRgba[idx + 2] = ghost;
    }
    wash3MidtoneRgba[idx + 3] = 255;

    if (maskDarkAccent[i]) {
      wash4DarkAccentRgba[idx] = sr;
      wash4DarkAccentRgba[idx + 1] = sg;
      wash4DarkAccentRgba[idx + 2] = sb;
    } else {
      const ghost = Math.round(gray * 0.2 + 200);
      wash4DarkAccentRgba[idx] = ghost;
      wash4DarkAccentRgba[idx + 1] = ghost;
      wash4DarkAccentRgba[idx + 2] = ghost;
    }
    wash4DarkAccentRgba[idx + 3] = 255;
  }

  const washStages: WashStageMetadata[] = [
    {
      stepNumber: 1,
      viewMode: 'wash1',
      titleKo: '1단계 · 종이 여백 보존 (Paper Reserve)',
      subtitleKo: '마스킹 액 도포 또는 칠하지 않고 남길 최상단 하이라이트',
      dilutionGuideKo: '물감 없음 (순수 종이)',
      paperConditionKo: '마른 종이 상태 유지',
      coveragePercent: pct(reserveCount),
      tipsKo: '붉은색(루비리스)으로 표시된 영역은 붓이 닿지 않도록 남기거나 마스킹 액으로 먼저 보호하세요.',
      recommendedRecipes: [],
    },
    {
      stepNumber: 2,
      viewMode: 'wash2',
      titleKo: '2단계 · 1차 초벌 워시 (First Wet Wash)',
      subtitleKo: '그림 전체의 빛과 온도를 결정하는 넓고 투명한 기조 워시',
      dilutionGuideKo: '묽은 티(Tea) 농도 · 물 80% 이상',
      paperConditionKo: '젖은 종이 (Wet-on-Wet)',
      coveragePercent: pct(firstWashCount),
      tipsKo: '여백을 피해 맑은 물을 넉넉히 머금은 큰 붓으로 한 번에 부드럽게 연결해 칠하고 완전히 말립니다.',
      recommendedRecipes: sampleStageRecipes(srcRgba, maskFirstWash, lutModel, 2),
    },
    {
      stepNumber: 3,
      viewMode: 'wash3',
      titleKo: '3단계 · 2차 중벌 형태 잡기 (Midtone Glazing)',
      subtitleKo: '초벌이 마른 뒤 물체의 고유색과 큼직한 그림자 덩어리 구축',
      dilutionGuideKo: '중간 밀크(Milk) 농도 · 물 40~79%',
      paperConditionKo: '완전히 마른 종이 (Wet-on-Dry)',
      coveragePercent: pct(midtoneCount),
      tipsKo: '이전 층이 완전히 마른 뒤 가장자리 경계를 살려 그림자 형태와 입체감을 한 번에 얹어주세요.',
      recommendedRecipes: sampleStageRecipes(srcRgba, maskMidtone, lutModel, 2),
    },
    {
      stepNumber: 4,
      viewMode: 'wash4',
      titleKo: '4단계 · 3차 암부 & 악센트 (Dark Accents)',
      subtitleKo: '시선을 집중시키는 최소한의 핵심 어둠 (전체 면적 5~15%)',
      dilutionGuideKo: '진한 크림(Cream) 농도 · 물 10~39%',
      paperConditionKo: '완전히 마른 종이 · 붓끝 정밀 터치',
      coveragePercent: pct(darkCount),
      tipsKo: '물기를 덜어낸 되직한 물감으로 틈새 그림자와 최심부 어둠을 찍어 그림의 대비를 완성하세요.',
      recommendedRecipes: sampleStageRecipes(srcRgba, maskDarkAccent, lutModel, 2),
    },
  ];

  return {
    width,
    height,
    grayscaleRgba,
    notan3Rgba,
    notan5Rgba,
    notan3ColorRgba,
    notan5ColorRgba,
    wash1ReserveRgba,
    wash2FirstWashRgba,
    wash3MidtoneRgba,
    wash4DarkAccentRgba,
    washStages,
  };
}

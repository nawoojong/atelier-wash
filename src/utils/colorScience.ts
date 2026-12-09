import {
  DilutionMetaphor,
  MixingIngredient,
  MixingRecipe,
  PaperWetnessGuide,
  Pigment,
} from '../types/studio';

export const DEFAULT_PAPER_WHITE_RGB: [number, number, number] = [249, 247, 241];

export function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clamp255(n).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0,
    ];
  }
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

export function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

export function linearToSrgb(v: number): number {
  const clamped = clamp01(v);
  const s = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return clamp255(s * 255);
}

export function linearRgbToOklab(
  r: number,
  g: number,
  b: number
): [number, number, number] {
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;

  const l_ = Math.cbrt(Math.max(0, l));
  const m_ = Math.cbrt(Math.max(0, m));
  const s_ = Math.cbrt(Math.max(0, s));

  return [
    0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  ];
}

export function oklabToLinearRgb(
  L: number,
  a: number,
  b: number
): [number, number, number] {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return [
    clamp01(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    clamp01(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    clamp01(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

export function srgbToOklab(r: number, g: number, b: number): [number, number, number] {
  return linearRgbToOklab(srgbToLinear(r), srgbToLinear(g), srgbToLinear(b));
}

export function oklabToSrgb(L: number, a: number, b: number): [number, number, number] {
  const [lr, lg, lb] = oklabToLinearRgb(L, a, b);
  return [linearToSrgb(lr), linearToSrgb(lg), linearToSrgb(lb)];
}

/**
 * Scaled Oklab distance (~0..100, matching CIELAB JND feel: < 5 very close, > 12 clearly out of gamut)
 */
export function deltaEOklab(
  ok1: [number, number, number],
  ok2: [number, number, number]
): number {
  const dl = ok1[0] - ok2[0];
  const da = ok1[1] - ok2[1];
  const db = ok1[2] - ok2[2];
  return Math.sqrt(dl * dl + da * da + db * db) * 100;
}

/**
 * Map Oklab perceptual lightness L (0..1) to Munsell / classical drawing 1..9 Value Scale
 * 9 = paper highlight, 1 = deepest dark accent
 */
export function oklabLToMunsellValue(L: number): number {
  const scaled = 1 + clamp01(L) * 8;
  return Math.max(1, Math.min(9, Math.round(scaled * 10) / 10));
}

/**
 * Estimate Paper White Point (W_paper) via P98 bright low-chroma pixels
 * so cream/warm paper backgrounds are recognized as empty paper rather than pale ochre paint.
 */
export function estimatePaperWhiteRgb(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): [number, number, number] {
  const totalPixels = width * height;
  if (totalPixels === 0) return [...DEFAULT_PAPER_WHITE_RGB] as [number, number, number];

  const stride = Math.max(1, Math.floor(totalPixels / 12000));
  const brightLowChroma: Array<{ luma: number; r: number; g: number; b: number }> = [];

  for (let i = 0; i < totalPixels; i += stride) {
    const idx = i * 4;
    if (rgba[idx + 3] < 200) continue;
    const r = rgba[idx];
    const g = rgba[idx + 1];
    const b = rgba[idx + 2];
    const minC = Math.min(r, g, b);
    const maxC = Math.max(r, g, b);
    const spread = maxC - minC;
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (luma >= 200 && spread <= 38) {
      brightLowChroma.push({ luma, r, g, b });
    }
  }

  if (brightLowChroma.length < 16) {
    return [...DEFAULT_PAPER_WHITE_RGB] as [number, number, number];
  }

  brightLowChroma.sort((a, b) => a.luma - b.luma);
  const p98Start = Math.max(0, Math.floor(brightLowChroma.length * 0.94));
  const p98End = Math.min(brightLowChroma.length, Math.floor(brightLowChroma.length * 0.99) + 1);
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;
  for (let i = p98Start; i < p98End; i++) {
    sumR += brightLowChroma[i].r;
    sumG += brightLowChroma[i].g;
    sumB += brightLowChroma[i].b;
    count++;
  }
  if (count === 0) return [...DEFAULT_PAPER_WHITE_RGB] as [number, number, number];

  return [
    clamp255(Math.max(218, sumR / count)),
    clamp255(Math.max(215, sumG / count)),
    clamp255(Math.max(208, sumB / count)),
  ];
}

/**
 * Texture-Aware Area Eyedropper (7x7, 11x11, or 15x15 px):
 * Uses Oklab luminance-sorted trimmed median + spatial Gaussian weighting
 * to strip cold-press paper tooth highlights & granulation speckles.
 */
export function sampleAreaTextureAware(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  normX: number,
  normY: number,
  sampleWindowSize: 7 | 11 | 15 = 11
): [number, number, number] {
  if (width <= 0 || height <= 0) return [...DEFAULT_PAPER_WHITE_RGB] as [number, number, number];

  const cx = Math.max(0, Math.min(width - 1, Math.round(normX * (width - 1))));
  const cy = Math.max(0, Math.min(height - 1, Math.round(normY * (height - 1))));
  const half = Math.floor(sampleWindowSize / 2);
  const sigma = Math.max(1.5, half * 0.6);
  const twoSigmaSq = 2 * sigma * sigma;

  const samples: Array<{ luma: number; r: number; g: number; b: number; w: number }> = [];

  for (let dy = -half; dy <= half; dy++) {
    const y = Math.max(0, Math.min(height - 1, cy + dy));
    for (let dx = -half; dx <= half; dx++) {
      const x = Math.max(0, Math.min(width - 1, cx + dx));
      const idx = (y * width + x) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const distSq = dx * dx + dy * dy;
      const w = Math.exp(-distSq / twoSigmaSq);
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      samples.push({ luma, r, g, b, w });
    }
  }

  samples.sort((a, b) => a.luma - b.luma);
  const trim = Math.floor(samples.length * 0.18);
  const start = trim;
  const end = Math.max(start + 1, samples.length - trim);

  let sumW = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  for (let i = start; i < end; i++) {
    const s = samples[i];
    sumR += s.r * s.w;
    sumG += s.g * s.w;
    sumB += s.b * s.w;
    sumW += s.w;
  }

  if (sumW <= 0) {
    const idx = (cy * width + cx) * 4;
    return [rgba[idx], rgba[idx + 1], rgba[idx + 2]];
  }

  return [clamp255(sumR / sumW), clamp255(sumG / sumW), clamp255(sumB / sumW)];
}

/**
 * Kubelka-Munk masstone pigment mixing + luminous watercolor water dilution over paperWhiteRgb.
 * Fixes the extreme-K/S darkening artifact at high dilutions (80-98% water) so bright sky blues,
 * pale clouds, and light washes remain truly luminous and transparent all the way to paper white.
 */
export function mixPigmentsSubtractive(
  entries: Array<{ rgb: [number, number, number]; weight: number; tintStrength?: number }>,
  waterRatio: number,
  paperWhiteRgb: [number, number, number] = DEFAULT_PAPER_WHITE_RGB
): [number, number, number] {
  const paperLin: [number, number, number] = [
    Math.max(0.05, srgbToLinear(paperWhiteRgb[0])),
    Math.max(0.05, srgbToLinear(paperWhiteRgb[1])),
    Math.max(0.05, srgbToLinear(paperWhiteRgb[2])),
  ];

  const totalWeight = entries.reduce((acc, e) => acc + Math.max(0, e.weight), 0);
  const wRatio = clamp01(waterRatio);
  if (totalWeight <= 0 || wRatio >= 0.996) {
    return [...paperWhiteRgb] as [number, number, number];
  }

  let effSum = 0;
  const effective = entries.map((e) => {
    const eff = Math.max(0, e.weight) * (e.tintStrength ?? 1.0);
    effSum += eff;
    return { rgb: e.rgb, eff };
  });

  if (effSum <= 0) return [...paperWhiteRgb] as [number, number, number];

  let ksR = 0;
  let ksG = 0;
  let ksB = 0;
  let mulR = 1;
  let mulG = 1;
  let mulB = 1;

  for (const entry of effective) {
    const w = entry.eff / effSum;
    if (w <= 0) continue;

    const rr = Math.max(0.012, Math.min(0.995, srgbToLinear(entry.rgb[0]) / paperLin[0]));
    const rg = Math.max(0.012, Math.min(0.995, srgbToLinear(entry.rgb[1]) / paperLin[1]));
    const rb = Math.max(0.012, Math.min(0.995, srgbToLinear(entry.rgb[2]) / paperLin[2]));

    ksR += w * ((1 - rr) * (1 - rr)) / (2 * rr);
    ksG += w * ((1 - rg) * (1 - rg)) / (2 * rg);
    ksB += w * ((1 - rb) * (1 - rb)) / (2 * rb);

    mulR *= Math.pow(rr, w);
    mulG *= Math.pow(rg, w);
    mulB *= Math.pow(rb, w);
  }

  const kmReflectance = (ks: number) => clamp01(1 + ks - Math.sqrt(ks * ks + 2 * ks));

  // 1. Saturated masstone reflectance of the mixed pigments (Kubelka-Munk + Beer-Lambert geometric glaze)
  const masstoneRelR = kmReflectance(ksR) * 0.68 + mulR * 0.32;
  const masstoneRelG = kmReflectance(ksG) * 0.68 + mulG * 0.32;
  const masstoneRelB = kmReflectance(ksB) * 0.68 + mulB * 0.32;

  // 2. Transparent watercolor dilution over white paper:
  // Combines optical glaze coverage (paper reflectance showing through thin pigment film)
  // with gentle non-linear tint compression so 80-98% water yields luminous sky washes, not muddy darks.
  const pigmentDensity = 1 - wRatio;
  const glazeOpacity = Math.pow(pigmentDensity, 1.18);
  const softKmScale = Math.pow(pigmentDensity, 1.55);

  const kmThinR = kmReflectance(ksR * softKmScale);
  const kmThinG = kmReflectance(ksG * softKmScale);
  const kmThinB = kmReflectance(ksB * softKmScale);

  const glazeR = 1 - glazeOpacity + glazeOpacity * masstoneRelR;
  const glazeG = 1 - glazeOpacity + glazeOpacity * masstoneRelG;
  const glazeB = 1 - glazeOpacity + glazeOpacity * masstoneRelB;

  // Low water -> rich Kubelka-Munk dark masstone; high water -> luminous transparent sky glaze
  const glazeWeight = 0.14 + 0.80 * Math.pow(wRatio, 1.15);
  const relR = glazeR * glazeWeight + kmThinR * (1 - glazeWeight);
  const relG = glazeG * glazeWeight + kmThinG * (1 - glazeWeight);
  const relB = glazeB * glazeWeight + kmThinB * (1 - glazeWeight);

  return [
    linearToSrgb(paperLin[0] * relR),
    linearToSrgb(paperLin[1] * relG),
    linearToSrgb(paperLin[2] * relB),
  ];
}

/**
 * Enforce Anti-Muddy Rule:
 * - Strictly 1, 2, or 3 pigments maximum
 * - Quantize ratios to painter-usable 5% steps summing exactly to 100%
 */
export function quantizePigmentRatiosTo5Percent(
  items: Array<{ pigment: Pigment; weight: number }>
): MixingIngredient[] {
  const nonZero = items
    .filter((it) => it.weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 3);

  const sumW = nonZero.reduce((acc, it) => acc + it.weight, 0);
  if (sumW <= 0) return [];

  if (nonZero.length === 1) {
    return [{ pigment: nonZero[0].pigment, ratioPercent: 100 }];
  }

  const rawSteps = nonZero.map((it) => Math.max(1, Math.round(((it.weight / sumW) * 100) / 5)));
  let totalSteps = rawSteps.reduce((a, b) => a + b, 0);

  while (totalSteps > 20) {
    let maxIdx = 0;
    for (let i = 1; i < rawSteps.length; i++) {
      if (rawSteps[i] > rawSteps[maxIdx]) maxIdx = i;
    }
    if (rawSteps[maxIdx] > 1) {
      rawSteps[maxIdx]--;
      totalSteps--;
    } else {
      break;
    }
  }
  while (totalSteps < 20) {
    rawSteps[0]++;
    totalSteps++;
  }

  return nonZero
    .map((it, idx) => ({
      pigment: it.pigment,
      ratioPercent: rawSteps[idx] * 5,
    }))
    .sort((a, b) => b.ratioPercent - a.ratioPercent);
}

/**
 * Classify water dilution into traditional Tea (80%+) / Milk (40–79%) / Cream (10–39%) metaphors
 */
export function classifyDilutionAndWetness(
  waterRatio: number,
  ingredients: MixingIngredient[]
): {
  waterPercent: number;
  dilutionMetaphor: DilutionMetaphor;
  dilutionLabelKo: string;
  paperWetness: PaperWetnessGuide;
  noteKo: string;
} {
  const rawPct = clamp01(waterRatio) * 100;
  // Keep 1% precision for ultra-pale washes (91..98%) so sky highlights feel accurate
  const waterPercent = rawPct >= 90 ? Math.min(98, Math.round(rawPct)) : Math.round(rawPct / 5) * 5;

  if (ingredients.length === 0 || rawPct >= 98.5) {
    return {
      waterPercent: 100,
      dilutionMetaphor: 'paper',
      dilutionLabelKo: '종이 여백 (칠하지 않음)',
      paperWetness: '마른 종이 (Wet-on-Dry)',
      noteKo: '종이 고유의 백색(또는 미색)을 그대로 남기는 하이라이트 여백 영역입니다.',
    };
  }

  const hasGranulating = ingredients.some((ing) => ing.pigment.granulating);
  const hasOpaque = ingredients.some((ing) => ing.pigment.opacity === 'semi-opaque');

  if (waterPercent >= 80) {
    return {
      waterPercent,
      dilutionMetaphor: 'tea',
      dilutionLabelKo: `묽은 티(Tea) 상태 · 물 ${waterPercent}%`,
      paperWetness: '젖은 종이 (Wet-on-Wet)',
      noteKo: hasGranulating
        ? '물기가 풍부한 아주 맑은 워시 농도입니다. 하늘이나 밝은 바탕에 부드럽게 펴 바르세요.'
        : '홍차(Tea)처럼 맑고 투명한 농도로 종이 빛을 투과시키며 첫 빛과 하늘 톤을 넓게 깔아주세요.',
    };
  }

  if (waterPercent >= 40) {
    return {
      waterPercent,
      dilutionMetaphor: 'milk',
      dilutionLabelKo: `중간 밀크(Milk) 상태 · 물 ${waterPercent}%`,
      paperWetness: hasOpaque ? '마른 종이 (Wet-on-Dry)' : '반건조~마른 종이',
      noteKo: '우유(Milk) 정도의 표준 농도입니다. 초벌이 마른 뒤 물체의 고유색과 큼직한 중간톤 형태를 잡기에 좋습니다.',
    };
  }

  const clampedCreamWater = Math.max(10, waterPercent);
  return {
    waterPercent: clampedCreamWater,
    dilutionMetaphor: 'cream',
    dilutionLabelKo: `진한 크림/버터(Cream) 상태 · 물 ${clampedCreamWater}%`,
    paperWetness: '마른 종이 (Wet-on-Dry)',
    noteKo: '붓에 물기를 뺀 진한 크림(Cream/Butter) 농도입니다. 가장 어두운 그림자 코어와 날카로운 악센트에 사용하세요.',
  };
}

/**
 * Extract 5..7 representative non-paper swatches via Oklab K-Means clustering
 */
export function extractDominantColors(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  paperWhiteRgb: [number, number, number],
  swatchCount = 6
): Array<{ rgb: [number, number, number]; coveragePercent: number }> {
  const totalPixels = width * height;
  if (totalPixels === 0) return [];

  const paperOk = srgbToOklab(...paperWhiteRgb);
  const stride = Math.max(1, Math.floor(totalPixels / 4500));
  const samples: Array<{ r: number; g: number; b: number; ok: [number, number, number] }> = [];

  for (let i = 0; i < totalPixels; i += stride) {
    const idx = i * 4;
    if (rgba[idx + 3] < 200) continue;
    const r = rgba[idx];
    const g = rgba[idx + 1];
    const b = rgba[idx + 2];
    const ok = srgbToOklab(r, g, b);
    if (deltaEOklab(ok, paperOk) < 5.5 && ok[0] > paperOk[0] - 0.06) {
      continue;
    }
    samples.push({ r, g, b, ok });
  }

  if (samples.length === 0) {
    return [{ rgb: paperWhiteRgb, coveragePercent: 100 }];
  }

  const k = Math.max(2, Math.min(swatchCount, samples.length));
  const centroids: Array<[number, number, number]> = [samples[0].ok];
  while (centroids.length < k) {
    let bestIdx = 0;
    let bestMinDist = -1;
    for (let i = 0; i < samples.length; i++) {
      const ok = samples[i].ok;
      let minD = Infinity;
      for (const c of centroids) {
        const d =
          (ok[0] - c[0]) * (ok[0] - c[0]) +
          (ok[1] - c[1]) * (ok[1] - c[1]) +
          (ok[2] - c[2]) * (ok[2] - c[2]);
        if (d < minD) minD = d;
      }
      if (minD > bestMinDist) {
        bestMinDist = minD;
        bestIdx = i;
      }
    }
    centroids.push([...samples[bestIdx].ok] as [number, number, number]);
  }

  const assignments = new Int32Array(samples.length);
  for (let iter = 0; iter < 8; iter++) {
    const sumL = new Float64Array(k);
    const sumA = new Float64Array(k);
    const sumB = new Float64Array(k);
    const counts = new Int32Array(k);

    for (let i = 0; i < samples.length; i++) {
      const ok = samples[i].ok;
      let bestC = 0;
      let bestDist = Infinity;
      for (let c = 0; c < k; c++) {
        const cent = centroids[c];
        const d =
          (ok[0] - cent[0]) * (ok[0] - cent[0]) +
          (ok[1] - cent[1]) * (ok[1] - cent[1]) +
          (ok[2] - cent[2]) * (ok[2] - cent[2]);
        if (d < bestDist) {
          bestDist = d;
          bestC = c;
        }
      }
      assignments[i] = bestC;
      sumL[bestC] += ok[0];
      sumA[bestC] += ok[1];
      sumB[bestC] += ok[2];
      counts[bestC]++;
    }

    for (let c = 0; c < k; c++) {
      if (counts[c] > 0) {
        centroids[c] = [
          sumL[c] / counts[c],
          sumA[c] / counts[c],
          sumB[c] / counts[c],
        ];
      }
    }
  }

  const clusterCounts = new Int32Array(k);
  const sumR = new Float64Array(k);
  const sumG = new Float64Array(k);
  const sumB = new Float64Array(k);
  for (let i = 0; i < samples.length; i++) {
    const c = assignments[i];
    clusterCounts[c]++;
    sumR[c] += samples[i].r;
    sumG[c] += samples[i].g;
    sumB[c] += samples[i].b;
  }

  const results: Array<{ rgb: [number, number, number]; coveragePercent: number; count: number }> =
    [];
  for (let c = 0; c < k; c++) {
    if (clusterCounts[c] === 0) continue;
    results.push({
      rgb: [
        clamp255(sumR[c] / clusterCounts[c]),
        clamp255(sumG[c] / clusterCounts[c]),
        clamp255(sumB[c] / clusterCounts[c]),
      ],
      coveragePercent: Math.max(1, Math.round((clusterCounts[c] / samples.length) * 100)),
      count: clusterCounts[c],
    });
  }

  return results
    .sort((a, b) => b.count - a.count)
    .map(({ rgb, coveragePercent }) => ({ rgb, coveragePercent }));
}

export function buildMixingRecipeFromMatch(
  targetRgb: [number, number, number],
  achievedRgb: [number, number, number],
  rawIngredients: Array<{ pigment: Pigment; weight: number }>,
  waterRatio: number,
  outOfGamutThreshold = 9.5
): MixingRecipe {
  const targetOk = srgbToOklab(...targetRgb);
  const achievedOk = srgbToOklab(...achievedRgb);
  const de = deltaEOklab(targetOk, achievedOk);
  const roundedDeltaE = Math.round(de * 10) / 10;

  const ingredients = quantizePigmentRatiosTo5Percent(rawIngredients);
  const isPaperOnly = ingredients.length === 0 || waterRatio >= 0.985;

  const { waterPercent, dilutionMetaphor, dilutionLabelKo, paperWetness, noteKo } =
    classifyDilutionAndWetness(isPaperOnly ? 1.0 : waterRatio, isPaperOnly ? [] : ingredients);

  const matchPercent = Math.max(5, Math.min(100, Math.round(100 - de * 2.5)));
  const isOutOfGamut = !isPaperOnly && roundedDeltaE >= outOfGamutThreshold;

  return {
    targetHex: rgbToHex(...targetRgb),
    targetRgb,
    achievedHex: rgbToHex(...achievedRgb),
    achievedRgb,
    matchPercent,
    deltaE: roundedDeltaE,
    isOutOfGamut,
    ingredients: isPaperOnly ? [] : ingredients,
    waterPercent,
    dilutionMetaphor,
    dilutionLabelKo,
    paperWetness,
    munsellValue: oklabLToMunsellValue(targetOk[0]),
    oklabL: targetOk[0],
    noteKo,
  };
}

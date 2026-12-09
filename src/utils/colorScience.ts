import {
  DilutionStage,
  MixingIngredient,
  MixingRecipe,
  PaperWetnessGuide,
  Pigment,
} from '../types/studio';

const PAPER_WHITE_RGB: [number, number, number] = [250, 249, 247];

export function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clamp255(n).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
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
  const clamped = v < 0 ? 0 : v > 1 ? 1 : v;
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
    Math.max(0, Math.min(1, +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)),
    Math.max(0, Math.min(1, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)),
    Math.max(0, Math.min(1, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)),
  ];
}

export function srgbToOklab(r: number, g: number, b: number): [number, number, number] {
  return linearRgbToOklab(srgbToLinear(r), srgbToLinear(g), srgbToLinear(b));
}

export function oklabToSrgb(L: number, a: number, b: number): [number, number, number] {
  const [lr, lg, lb] = oklabToLinearRgb(L, a, b);
  return [linearToSrgb(lr), linearToSrgb(lg), linearToSrgb(lb)];
}

export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);

  let x = (lr * 0.4124564 + lg * 0.3575761 + lb * 0.1804375) / 0.95047;
  let y = lr * 0.2126729 + lg * 0.7151522 + lb * 0.072175;
  let z = (lr * 0.0193339 + lg * 0.119192 + lb * 0.9503041) / 1.08883;

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  x = f(x);
  y = f(y);
  z = f(z);

  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export function deltaELab(lab1: [number, number, number], lab2: [number, number, number]): number {
  const dl = lab1[0] - lab2[0];
  const da = lab1[1] - lab2[1];
  const db = lab1[2] - lab2[2];
  return Math.sqrt(dl * dl + da * da + db * db);
}

/**
 * Perceptual distance tuned for warmth preservation (Section 1.3):
 * weights Hue Angle (deltaH*) 2x higher than Lightness (deltaL*) and Chroma (deltaC*)
 * so warm ochre/skin/terracotta regions stay warm instead of drifting into cool/green mixes.
 */
function watercolorGamutScore(
  targetLab: [number, number, number],
  candLab: [number, number, number]
): number {
  const dl = targetLab[0] - candLab[0];
  const da = targetLab[1] - candLab[1];
  const db = targetLab[2] - candLab[2];
  const targetChroma = Math.sqrt(targetLab[1] * targetLab[1] + targetLab[2] * targetLab[2]);
  const candChroma = Math.sqrt(candLab[1] * candLab[1] + candLab[2] * candLab[2]);
  const dc = targetChroma - candChroma;

  // Cylindrical CIELAB Hue difference squared: dH^2 = da^2 + db^2 - dC^2
  const dhSq = Math.max(0, da * da + db * db - dc * dc);

  let hueAnglePenalty = dhSq * 4.0; // 2x linear weight => 4x squared weight vs L/C
  if (targetChroma > 14 && candChroma > 6) {
    const cosTheta =
      (targetLab[1] * candLab[1] + targetLab[2] * candLab[2]) / (targetChroma * candChroma);
    hueAnglePenalty += (1 - cosTheta) * 650;
  } else if (targetChroma > 18 && candChroma <= 6) {
    hueAnglePenalty += 480;
  }

  return dl * dl + dc * dc + hueAnglePenalty;
}

/**
 * Warmth-Preserving Oklab Palette Harmonization:
 * Keeps original lightness (L) intact and prevents negative blue-cast drift (deltaB >= -0.014)
 * when harmonizing an sRGB color toward the active watercolor palette LUT.
 */
export function harmonizeOklabColor(
  r: number,
  g: number,
  b: number,
  lutRgb: [number, number, number],
  strength: number
): [number, number, number] {
  const t = Math.max(0, Math.min(1, strength));
  if (t <= 0.001) return [clamp255(r), clamp255(g), clamp255(b)];

  const [origL, origA, origB] = srgbToOklab(r, g, b);
  const [, lutA, lutB] = srgbToOklab(lutRgb[0], lutRgb[1], lutRgb[2]);

  const chromaBlend = t * 0.58;
  const harmA = origA + (lutA - origA) * chromaBlend;
  let harmB = origB + (lutB - origB) * chromaBlend;

  // Clamp cold blue drift in Oklab b* axis (preserve warmth within ~1.0 CIELAB b* unit)
  const minAllowedB = origB >= -0.015 ? Math.max(-0.015, origB - 0.014) : origB - 0.02;
  if (harmB < minAllowedB) {
    harmB = minAllowedB;
  }

  return oklabToSrgb(origL, harmA, harmB);
}

export function mixPigmentsSubtractive(
  entries: Array<{ rgb: [number, number, number]; weight: number }>,
  waterRatio: number
): [number, number, number] {
  const paperLin = [
    srgbToLinear(PAPER_WHITE_RGB[0]),
    srgbToLinear(PAPER_WHITE_RGB[1]),
    srgbToLinear(PAPER_WHITE_RGB[2]),
  ];

  const totalWeight = entries.reduce((acc, e) => acc + e.weight, 0);
  if (totalWeight <= 0 || waterRatio >= 0.995) {
    return [...PAPER_WHITE_RGB] as [number, number, number];
  }

  let mulR = 1;
  let mulG = 1;
  let mulB = 1;
  let addR = 0;
  let addG = 0;
  let addB = 0;

  for (const entry of entries) {
    const w = entry.weight / totalWeight;
    if (w <= 0) continue;
    const lr = Math.max(0.004, srgbToLinear(entry.rgb[0]));
    const lg = Math.max(0.004, srgbToLinear(entry.rgb[1]));
    const lb = Math.max(0.004, srgbToLinear(entry.rgb[2]));

    mulR *= Math.pow(lr, w);
    mulG *= Math.pow(lg, w);
    mulB *= Math.pow(lb, w);
    addR += lr * w;
    addG += lg * w;
    addB += lb * w;
  }

  const paintR = mulR * 0.72 + addR * 0.28;
  const paintG = mulG * 0.72 + addG * 0.28;
  const paintB = mulB * 0.72 + addB * 0.28;

  const pigmentStrength = 1 - Math.max(0, Math.min(1, waterRatio));
  const outR = paperLin[0] * (1 - pigmentStrength) + paintR * pigmentStrength;
  const outG = paperLin[1] * (1 - pigmentStrength) + paintG * pigmentStrength;
  const outB = paperLin[2] * (1 - pigmentStrength) + paintB * pigmentStrength;

  return [linearToSrgb(outR), linearToSrgb(outG), linearToSrgb(outB)];
}

export interface GamutCandidate {
  rgb: [number, number, number];
  lab: [number, number, number];
  ingredients: Array<{ pigmentIndex: number; weight: number }>;
  waterRatio: number;
  granulationScore: number; // 0..1
}

export interface PaletteGamutModel {
  pigments: Pigment[];
  candidates: GamutCandidate[];
  lut: Uint8Array; // 16x16x16x3 sRGB remapping LUT
  granulationLut: Uint8Array; // 16x16x16 granulation intensity (0..255)
}

const LUT_SIZE = 16;

export function buildPaletteGamutModel(activePigments: Pigment[]): PaletteGamutModel {
  const pigments: Pigment[] =
    activePigments.length > 0
      ? activePigments
      : [
          {
            id: 'fallback-gray',
            code: 'PBk9',
            nameKo: '먹 / 뉴트럴 그레이',
            nameEn: 'Neutral Gray',
            hex: '#343D4B',
            rgb: [52, 61, 75],
            opacity: 'semi-transparent',
            granulating: false,
            temperature: 'cool',
          },
        ];

  const candidates: GamutCandidate[] = [];
  const waterLevels = [0.0, 0.18, 0.38, 0.58, 0.78, 0.92];

  const computeGranulation = (ings: Array<{ pigmentIndex: number; weight: number }>) => {
    let totalW = 0;
    let granW = 0;
    for (const ing of ings) {
      totalW += ing.weight;
      if (pigments[ing.pigmentIndex]?.granulating) {
        granW += ing.weight;
      }
    }
    return totalW > 0 ? granW / totalW : 0;
  };

  // Pure paper white
  candidates.push({
    rgb: [...PAPER_WHITE_RGB] as [number, number, number],
    lab: rgbToLab(...PAPER_WHITE_RGB),
    ingredients: [],
    waterRatio: 1.0,
    granulationScore: 0,
  });

  // 1-pigment washes
  for (let i = 0; i < pigments.length; i++) {
    for (const w of waterLevels) {
      const rgb = mixPigmentsSubtractive([{ rgb: pigments[i].rgb, weight: 1 }], w);
      const ings = [{ pigmentIndex: i, weight: 1 }];
      candidates.push({
        rgb,
        lab: rgbToLab(...rgb),
        ingredients: ings,
        waterRatio: w,
        granulationScore: computeGranulation(ings) * (1 - w * 0.4),
      });
    }
  }

  // 2-pigment mixtures
  const pairRatios = [
    [0.75, 0.25],
    [0.5, 0.5],
    [0.25, 0.75],
  ];
  const pairWaters = [0.0, 0.22, 0.45, 0.7];

  for (let i = 0; i < pigments.length; i++) {
    for (let j = i + 1; j < pigments.length; j++) {
      for (const [r1, r2] of pairRatios) {
        for (const w of pairWaters) {
          const rgb = mixPigmentsSubtractive(
            [
              { rgb: pigments[i].rgb, weight: r1 },
              { rgb: pigments[j].rgb, weight: r2 },
            ],
            w
          );
          const ings = [
            { pigmentIndex: i, weight: r1 },
            { pigmentIndex: j, weight: r2 },
          ];
          candidates.push({
            rgb,
            lab: rgbToLab(...rgb),
            ingredients: ings,
            waterRatio: w,
            granulationScore: computeGranulation(ings) * (1 - w * 0.4),
          });
        }
      }
    }
  }

  // Selected 3-pigment tertiary / earthy neutrals
  if (pigments.length >= 3 && pigments.length <= 16) {
    const step = pigments.length > 10 ? 2 : 1;
    for (let i = 0; i < pigments.length; i += step) {
      for (let j = i + 1; j < pigments.length; j += step) {
        for (let k = j + 1; k < pigments.length; k += step) {
          for (const w of [0.08, 0.42]) {
            const rgb = mixPigmentsSubtractive(
              [
                { rgb: pigments[i].rgb, weight: 0.4 },
                { rgb: pigments[j].rgb, weight: 0.35 },
                { rgb: pigments[k].rgb, weight: 0.25 },
              ],
              w
            );
            const ings = [
              { pigmentIndex: i, weight: 0.4 },
              { pigmentIndex: j, weight: 0.35 },
              { pigmentIndex: k, weight: 0.25 },
            ];
            candidates.push({
              rgb,
              lab: rgbToLab(...rgb),
              ingredients: ings,
              waterRatio: w,
              granulationScore: computeGranulation(ings) * (1 - w * 0.4),
            });
          }
        }
      }
    }
  }

  // Build 16x16x16 perceptual gamut LUT + granulation LUT
  const lut = new Uint8Array(LUT_SIZE * LUT_SIZE * LUT_SIZE * 3);
  const granulationLut = new Uint8Array(LUT_SIZE * LUT_SIZE * LUT_SIZE);

  for (let ri = 0; ri < LUT_SIZE; ri++) {
    const r = Math.round((ri / (LUT_SIZE - 1)) * 255);
    for (let gi = 0; gi < LUT_SIZE; gi++) {
      const g = Math.round((gi / (LUT_SIZE - 1)) * 255);
      for (let bi = 0; bi < LUT_SIZE; bi++) {
        const b = Math.round((bi / (LUT_SIZE - 1)) * 255);
        const targetLab = rgbToLab(r, g, b);

        let bestIdx = 0;
        let bestScore = Infinity;
        for (let c = 0; c < candidates.length; c++) {
          const score = watercolorGamutScore(targetLab, candidates[c].lab);
          if (score < bestScore) {
            bestScore = score;
            bestIdx = c;
          }
        }

        const matched = candidates[bestIdx];
        const cellIdx = (ri * LUT_SIZE + gi) * LUT_SIZE + bi;
        const offset = cellIdx * 3;
        lut[offset] = matched.rgb[0];
        lut[offset + 1] = matched.rgb[1];
        lut[offset + 2] = matched.rgb[2];
        granulationLut[cellIdx] = clamp255(matched.granulationScore * 255);
      }
    }
  }

  return { pigments, candidates, lut, granulationLut };
}

export function mapRgbAndGranulationViaLut(
  lut: Uint8Array,
  granulationLut: Uint8Array,
  r: number,
  g: number,
  b: number
): [number, number, number, number] {
  const scale = (LUT_SIZE - 1) / 255;
  const fr = r * scale;
  const fg = g * scale;
  const fb = b * scale;

  const r0 = Math.min(LUT_SIZE - 2, Math.floor(fr));
  const g0 = Math.min(LUT_SIZE - 2, Math.floor(fg));
  const b0 = Math.min(LUT_SIZE - 2, Math.floor(fb));

  const dr = fr - r0;
  const dg = fg - g0;
  const db = fb - b0;

  const cell = (ri: number, gi: number, bi: number) => (ri * LUT_SIZE + gi) * LUT_SIZE + bi;

  const c000 = cell(r0, g0, b0) * 3;
  const c100 = cell(r0 + 1, g0, b0) * 3;
  const c010 = cell(r0, g0 + 1, b0) * 3;
  const c110 = cell(r0 + 1, g0 + 1, b0) * 3;
  const c001 = cell(r0, g0, b0 + 1) * 3;
  const c101 = cell(r0 + 1, g0, b0 + 1) * 3;
  const c011 = cell(r0, g0 + 1, b0 + 1) * 3;
  const c111 = cell(r0 + 1, g0 + 1, b0 + 1) * 3;

  const interp = (ch: number) => {
    const c00 = lut[c000 + ch] * (1 - dr) + lut[c100 + ch] * dr;
    const c10 = lut[c010 + ch] * (1 - dr) + lut[c110 + ch] * dr;
    const c01 = lut[c001 + ch] * (1 - dr) + lut[c101 + ch] * dr;
    const c11 = lut[c011 + ch] * (1 - dr) + lut[c111 + ch] * dr;
    const c0 = c00 * (1 - dg) + c10 * dg;
    const c1 = c01 * (1 - dg) + c11 * dg;
    return clamp255(c0 * (1 - db) + c1 * db);
  };

  const granCell = cell(Math.round(fr), Math.round(fg), Math.round(fb));
  const gran = granulationLut[granCell] / 255;

  return [interp(0), interp(1), interp(2), gran];
}

function classifyDilutionAndWetness(
  waterRatio: number,
  ingredients: MixingIngredient[]
): { dilutionStage: DilutionStage; paperWetness: PaperWetnessGuide; noteKo: string } {
  if (ingredients.length === 0 || waterRatio >= 0.88) {
    return {
      dilutionStage: '종이 여백 (물감 없음)',
      paperWetness: '마른 종이 (Wet-on-Dry)',
      noteKo: '하이라이트 영역입니다. 물감을 칠하지 않고 종이 흰 여백을 남기거나 맑은 물로 경계만 풀어주세요.',
    };
  }

  const hasOpaque = ingredients.some((ing) => ing.pigment.opacity === 'semi-opaque');
  const hasGranulating = ingredients.some((ing) => ing.pigment.granulating);

  if (waterRatio >= 0.55) {
    return {
      dilutionStage: '옅은 글레이징 (맑은 물 위주)',
      paperWetness: '젖은 종이 (Wet-on-Wet)',
      noteKo: hasGranulating
        ? '물을 넉넉히 머금은 붓으로 넓은 면을 촉촉하게 바르면 과립화 입자감이 자연스럽게 가라앉습니다.'
        : '종이가 비치는 맑은 워시 농도로 첫 빛과 밑색을 부드럽게 깔아주세요.',
    };
  }

  if (waterRatio >= 0.25) {
    return {
      dilutionStage: '중간 톤 (표준 수채 농도)',
      paperWetness: hasOpaque ? '마른 종이 (Wet-on-Dry)' : '반건조~마른 종이',
      noteKo: '우유~크림 사이의 중간 농도로 조색해 물체의 고유색과 색면 경계를 또렷이 잡아주세요.',
    };
  }

  return {
    dilutionStage: '진한 원액 (물기 최소)',
    paperWetness: '마른 종이 (Wet-on-Dry)',
    noteKo: '붓에 물기를 최소화한 진한 농도로 어두운 그림자 깊이감과 마지막 악센트를 찍어주세요.',
  };
}

export function solveMixingRecipe(
  targetRgb: [number, number, number],
  model: PaletteGamutModel
): MixingRecipe {
  const targetLab = rgbToLab(...targetRgb);
  let best = model.candidates[0];
  let bestScore = Infinity;

  for (let i = 0; i < model.candidates.length; i++) {
    const cand = model.candidates[i];
    const score = watercolorGamutScore(targetLab, cand.lab);
    const complexityPenalty = cand.ingredients.length * 14;
    if (score + complexityPenalty < bestScore) {
      bestScore = score + complexityPenalty;
      best = cand;
    }
  }

  let bestIngredients = best.ingredients.map((ing) => ({ ...ing }));
  let bestWater = best.waterRatio;
  let bestRgb = best.rgb;
  let bestDeltaE = deltaELab(targetLab, best.lab);

  if (bestIngredients.length === 1) {
    const pIdx = bestIngredients[0].pigmentIndex;
    for (let w = 0; w <= 0.96; w += 0.04) {
      const rgb = mixPigmentsSubtractive([{ rgb: model.pigments[pIdx].rgb, weight: 1 }], w);
      const de = deltaELab(targetLab, rgbToLab(...rgb));
      if (de < bestDeltaE) {
        bestDeltaE = de;
        bestWater = w;
        bestRgb = rgb;
      }
    }
  } else if (bestIngredients.length === 2) {
    const pA = bestIngredients[0].pigmentIndex;
    const pB = bestIngredients[1].pigmentIndex;
    for (let ratio = 0.1; ratio <= 0.9; ratio += 0.1) {
      for (let w = 0; w <= 0.92; w += 0.06) {
        const rgb = mixPigmentsSubtractive(
          [
            { rgb: model.pigments[pA].rgb, weight: ratio },
            { rgb: model.pigments[pB].rgb, weight: 1 - ratio },
          ],
          w
        );
        const de = deltaELab(targetLab, rgbToLab(...rgb));
        if (de < bestDeltaE) {
          bestDeltaE = de;
          bestWater = w;
          bestRgb = rgb;
          bestIngredients = [
            { pigmentIndex: pA, weight: ratio },
            { pigmentIndex: pB, weight: 1 - ratio },
          ];
        }
      }
    }
  }

  const totalW = bestIngredients.reduce((acc, ing) => acc + ing.weight, 0);
  const ingredients: MixingIngredient[] =
    totalW > 0
      ? bestIngredients
          .map((ing) => ({
            pigment: model.pigments[ing.pigmentIndex],
            ratioPercent: Math.round((ing.weight / totalW) * 100),
          }))
          .filter((item) => item.ratioPercent >= 5)
          .sort((a, b) => b.ratioPercent - a.ratioPercent)
      : [];

  if (ingredients.length > 0) {
    const sum = ingredients.reduce((a, b) => a + b.ratioPercent, 0);
    if (sum !== 100 && sum > 0) {
      ingredients[0].ratioPercent += 100 - sum;
    }
  }

  const roundedDeltaE = Math.round(bestDeltaE * 10) / 10;
  const isOutOfGamut = roundedDeltaE >= 13.5 && ingredients.length > 0;
  const { dilutionStage, paperWetness, noteKo } = classifyDilutionAndWetness(
    bestWater,
    ingredients
  );

  return {
    targetHex: rgbToHex(...targetRgb),
    targetRgb,
    achievedHex: rgbToHex(...bestRgb),
    deltaE: roundedDeltaE,
    isOutOfGamut,
    ingredients,
    dilutionStage,
    paperWetness,
    noteKo,
  };
}

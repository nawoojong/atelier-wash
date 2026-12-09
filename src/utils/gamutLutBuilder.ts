import {
  GamutAnalysisSummary,
  GamutSuggestion,
  MixingRecipe,
  Pigment,
} from '../types/studio';
import {
  buildMixingRecipeFromMatch,
  clamp255,
  DEFAULT_PAPER_WHITE_RGB,
  deltaEOklab,
  mixPigmentsSubtractive,
  srgbToOklab,
} from './colorScience';

export const GAMUT_LUT_SIZE = 32;
export const OUT_OF_GAMUT_DELTA_E_THRESHOLD = 9.5;

export interface MixingNode {
  rgb: [number, number, number];
  oklab: [number, number, number];
  ingredients: Array<{ pigmentIndex: number; weight: number }>;
  waterRatio: number;
}

export interface PaletteGamutLut {
  pigments: Pigment[];
  paperWhiteRgb: [number, number, number];
  nodes: MixingNode[];
  rgbLut: Uint8Array;
  deltaELut: Uint8Array;
  nearestNodeLut: Uint16Array;
  signature: string;
}

export function valuePrioritizedOklabCost(
  srcOk: [number, number, number],
  candOk: [number, number, number],
  ingredientCount = 1
): number {
  const dl = srcOk[0] - candOk[0];
  const da = srcOk[1] - candOk[1];
  const db = srcOk[2] - candOk[2];
  const complexityBias = Math.max(0, ingredientCount - 1) * 0.00018;
  return 2.5 * dl * dl + 1.0 * (da * da + db * db) + complexityBias;
}

export function buildPaletteGamutLut(
  activePigments: Pigment[],
  paperWhiteRgb: [number, number, number] = DEFAULT_PAPER_WHITE_RGB
): PaletteGamutLut {
  const pigments: Pigment[] =
    activePigments.length > 0
      ? activePigments
      : [
          {
            id: 'fallback-gray',
            code: 'PBk9',
            nameKo: '페인즈 그레이',
            nameEn: "Payne's Gray",
            hex: '#343D4B',
            rgb: [52, 61, 75],
            opacity: 'semi-transparent',
            granulating: false,
            temperature: 'cool',
            tintStrength: 1.2,
          },
        ];

  const nodes: MixingNode[] = [];

  // Node 0: Empty paper reserve
  nodes.push({
    rgb: [...paperWhiteRgb] as [number, number, number],
    oklab: srgbToOklab(...paperWhiteRgb),
    ingredients: [],
    waterRatio: 1.0,
  });

  // 1-pigment washes with dense sampling in luminous sky/highlight dilutions (0.80..0.98)
  const singleWaters = [0.05, 0.15, 0.28, 0.42, 0.56, 0.70, 0.80, 0.87, 0.92, 0.955, 0.978];
  for (let i = 0; i < pigments.length; i++) {
    const p = pigments[i];
    for (const w of singleWaters) {
      const rgb = mixPigmentsSubtractive(
        [{ rgb: p.rgb, weight: 1, tintStrength: p.tintStrength }],
        w,
        paperWhiteRgb
      );
      nodes.push({
        rgb,
        oklab: srgbToOklab(...rgb),
        ingredients: [{ pigmentIndex: i, weight: 1 }],
        waterRatio: w,
      });
    }
  }

  // 2-pigment mixtures including pale 86-96% washes for subtle sky & cloud neutrals
  const pairRatios =
    pigments.length <= 8
      ? [
          [0.85, 0.15],
          [0.7, 0.3],
          [0.5, 0.5],
          [0.3, 0.7],
          [0.15, 0.85],
        ]
      : [
          [0.75, 0.25],
          [0.5, 0.5],
          [0.25, 0.75],
        ];
  const pairWaters =
    pigments.length <= 8
      ? [0.08, 0.24, 0.44, 0.66, 0.82, 0.91, 0.96]
      : [0.1, 0.36, 0.66, 0.85, 0.94];

  for (let i = 0; i < pigments.length; i++) {
    for (let j = i + 1; j < pigments.length; j++) {
      const pA = pigments[i];
      const pB = pigments[j];
      for (const [r1, r2] of pairRatios) {
        for (const w of pairWaters) {
          const rgb = mixPigmentsSubtractive(
            [
              { rgb: pA.rgb, weight: r1, tintStrength: pA.tintStrength },
              { rgb: pB.rgb, weight: r2, tintStrength: pB.tintStrength },
            ],
            w,
            paperWhiteRgb
          );
          nodes.push({
            rgb,
            oklab: srgbToOklab(...rgb),
            ingredients: [
              { pigmentIndex: i, weight: r1 },
              { pigmentIndex: j, weight: r2 },
            ],
            waterRatio: w,
          });
        }
      }
    }
  }

  // 3-pigment earthy / muted neutral combinations
  if (pigments.length >= 3) {
    const tripleRatios: Array<[number, number, number]> =
      pigments.length <= 6
        ? [
            [0.5, 0.3, 0.2],
            [0.35, 0.45, 0.2],
            [0.25, 0.35, 0.4],
          ]
        : [[0.4, 0.35, 0.25]];
    const tripleWaters = pigments.length <= 6 ? [0.12, 0.45, 0.78, 0.92] : [0.15, 0.55, 0.85];
    const step = pigments.length > 12 ? 2 : 1;

    for (let i = 0; i < pigments.length && nodes.length < 3800; i += step) {
      for (let j = i + 1; j < pigments.length && nodes.length < 3800; j += step) {
        for (let k = j + 1; k < pigments.length && nodes.length < 3800; k += step) {
          const pA = pigments[i];
          const pB = pigments[j];
          const pC = pigments[k];
          for (const [r1, r2, r3] of tripleRatios) {
            for (const w of tripleWaters) {
              const rgb = mixPigmentsSubtractive(
                [
                  { rgb: pA.rgb, weight: r1, tintStrength: pA.tintStrength },
                  { rgb: pB.rgb, weight: r2, tintStrength: pB.tintStrength },
                  { rgb: pC.rgb, weight: r3, tintStrength: pC.tintStrength },
                ],
                w,
                paperWhiteRgb
              );
              nodes.push({
                rgb,
                oklab: srgbToOklab(...rgb),
                ingredients: [
                  { pigmentIndex: i, weight: r1 },
                  { pigmentIndex: j, weight: r2 },
                  { pigmentIndex: k, weight: r3 },
                ],
                waterRatio: w,
              });
            }
          }
        }
      }
    }
  }

  const size = GAMUT_LUT_SIZE;
  const totalCells = size * size * size;
  const rgbLut = new Uint8Array(totalCells * 3);
  const deltaELut = new Uint8Array(totalCells);
  const nearestNodeLut = new Uint16Array(totalCells);

  const sortedByL = nodes
    .map((n, idx) => ({
      idx,
      l: n.oklab[0],
      a: n.oklab[1],
      b: n.oklab[2],
      ingCount: n.ingredients.length,
    }))
    .sort((x, y) => x.l - y.l);
  const nSorted = sortedByL.length;

  for (let ri = 0; ri < size; ri++) {
    const r = Math.round((ri / (size - 1)) * 255);
    for (let gi = 0; gi < size; gi++) {
      const g = Math.round((gi / (size - 1)) * 255);
      for (let bi = 0; bi < size; bi++) {
        const b = Math.round((bi / (size - 1)) * 255);
        const targetOk = srgbToOklab(r, g, b);
        const tL = targetOk[0];
        const tA = targetOk[1];
        const tB = targetOk[2];

        let lo = 0;
        let hi = nSorted - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (sortedByL[mid].l < tL) lo = mid + 1;
          else hi = mid;
        }

        let bestNodeIdx = sortedByL[lo].idx;
        let bestCost = Infinity;

        let left = lo - 1;
        let right = lo;
        while (left >= 0 || right < nSorted) {
          let progressed = false;
          if (right < nSorted) {
            const node = sortedByL[right];
            const dl = tL - node.l;
            const dlCost = 2.5 * dl * dl;
            if (dlCost <= bestCost) {
              const da = tA - node.a;
              const db = tB - node.b;
              const cost =
                dlCost +
                da * da +
                db * db +
                (node.ingCount > 1 ? (node.ingCount - 1) * 0.00018 : 0);
              if (cost < bestCost) {
                bestCost = cost;
                bestNodeIdx = node.idx;
              }
              right++;
              progressed = true;
            } else {
              right = nSorted;
            }
          }
          if (left >= 0) {
            const node = sortedByL[left];
            const dl = tL - node.l;
            const dlCost = 2.5 * dl * dl;
            if (dlCost <= bestCost) {
              const da = tA - node.a;
              const db = tB - node.b;
              const cost =
                dlCost +
                da * da +
                db * db +
                (node.ingCount > 1 ? (node.ingCount - 1) * 0.00018 : 0);
              if (cost < bestCost) {
                bestCost = cost;
                bestNodeIdx = node.idx;
              }
              left--;
              progressed = true;
            } else {
              left = -1;
            }
          }
          if (!progressed) break;
        }

        const matched = nodes[bestNodeIdx];
        const cellIdx = (ri * size + gi) * size + bi;
        const offset = cellIdx * 3;
        rgbLut[offset] = matched.rgb[0];
        rgbLut[offset + 1] = matched.rgb[1];
        rgbLut[offset + 2] = matched.rgb[2];

        const de = deltaEOklab(targetOk, matched.oklab);
        deltaELut[cellIdx] = clamp255(de * 4);
        nearestNodeLut[cellIdx] = bestNodeIdx;
      }
    }
  }

  const signature = `${pigments.map((p) => `${p.id}:${p.hex}`).join('|')}@${paperWhiteRgb.join(',')}`;
  return {
    pigments,
    paperWhiteRgb,
    nodes,
    rgbLut,
    deltaELut,
    nearestNodeLut,
    signature,
  };
}

export function solveFastMixingRecipe(
  targetRgb: [number, number, number],
  lutModel: PaletteGamutLut
): MixingRecipe {
  const targetOk = srgbToOklab(...targetRgb);
  const paperOk = srgbToOklab(...lutModel.paperWhiteRgb);

  // Only treat as pure blank paper when truly indistinguishable from calibrated paper white
  if (
    deltaEOklab(targetOk, paperOk) <= 2.4 &&
    targetOk[0] >= paperOk[0] - 0.025
  ) {
    return buildMixingRecipeFromMatch(
      targetRgb,
      lutModel.paperWhiteRgb,
      [],
      1.0,
      OUT_OF_GAMUT_DELTA_E_THRESHOLD
    );
  }

  const size = GAMUT_LUT_SIZE;
  const scale = (size - 1) / 255;
  const ri = Math.min(size - 1, Math.max(0, Math.round(targetRgb[0] * scale)));
  const gi = Math.min(size - 1, Math.max(0, Math.round(targetRgb[1] * scale)));
  const bi = Math.min(size - 1, Math.max(0, Math.round(targetRgb[2] * scale)));
  const cellIdx = (ri * size + gi) * size + bi;

  const baseNodeIdx = lutModel.nearestNodeLut[cellIdx] ?? 0;
  let bestNode = lutModel.nodes[baseNodeIdx] ?? lutModel.nodes[0];

  const r0 = Math.min(size - 2, Math.max(0, Math.floor(targetRgb[0] * scale)));
  const g0 = Math.min(size - 2, Math.max(0, Math.floor(targetRgb[1] * scale)));
  const b0 = Math.min(size - 2, Math.max(0, Math.floor(targetRgb[2] * scale)));
  let bestCost = valuePrioritizedOklabCost(targetOk, bestNode.oklab, bestNode.ingredients.length);

  for (let dr = 0; dr <= 1; dr++) {
    for (let dg = 0; dg <= 1; dg++) {
      for (let db = 0; db <= 1; db++) {
        const idx = ((r0 + dr) * size + (g0 + dg)) * size + (b0 + db);
        const node = lutModel.nodes[lutModel.nearestNodeLut[idx]];
        if (!node) continue;
        const cost = valuePrioritizedOklabCost(targetOk, node.oklab, node.ingredients.length);
        if (cost < bestCost) {
          bestCost = cost;
          bestNode = node;
        }
      }
    }
  }

  let bestWater = bestNode.waterRatio;
  let bestRgb = bestNode.rgb;
  let bestIngredients = bestNode.ingredients.map((ing) => ({
    pigment: lutModel.pigments[ing.pigmentIndex],
    weight: ing.weight,
  }));

  // Fine water search including 91-98% delicate sky/highlight washes
  if (bestIngredients.length === 1) {
    const p = bestIngredients[0].pigment;
    const fineWaters = [
      0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.82, 0.87, 0.91, 0.94, 0.96, 0.98,
    ];
    for (const w of fineWaters) {
      const rgb = mixPigmentsSubtractive(
        [{ rgb: p.rgb, weight: 1, tintStrength: p.tintStrength }],
        w,
        lutModel.paperWhiteRgb
      );
      const cost = valuePrioritizedOklabCost(targetOk, srgbToOklab(...rgb), 1);
      if (cost < bestCost) {
        bestCost = cost;
        bestWater = w;
        bestRgb = rgb;
      }
    }
  } else if (bestIngredients.length === 2) {
    const pA = bestIngredients[0].pigment;
    const pB = bestIngredients[1].pigment;
    const fineWaters = [0.1, 0.25, 0.45, 0.65, 0.8, 0.89, 0.94, 0.97];
    for (let r = 0.1; r <= 0.9; r += 0.1) {
      for (const w of fineWaters) {
        const rgb = mixPigmentsSubtractive(
          [
            { rgb: pA.rgb, weight: r, tintStrength: pA.tintStrength },
            { rgb: pB.rgb, weight: 1 - r, tintStrength: pB.tintStrength },
          ],
          w,
          lutModel.paperWhiteRgb
        );
        const cost = valuePrioritizedOklabCost(targetOk, srgbToOklab(...rgb), 2);
        if (cost < bestCost) {
          bestCost = cost;
          bestWater = w;
          bestRgb = rgb;
          bestIngredients = [
            { pigment: pA, weight: r },
            { pigment: pB, weight: 1 - r },
          ];
        }
      }
    }
  }

  return buildMixingRecipeFromMatch(
    targetRgb,
    bestRgb,
    bestIngredients,
    bestWater,
    OUT_OF_GAMUT_DELTA_E_THRESHOLD
  );
}

export function renderLimitedPaletteBuffers(
  srcRgba: Uint8ClampedArray,
  width: number,
  height: number,
  lutModel: PaletteGamutLut,
  blendStrength = 1.0
): {
  limitedRgba: Uint8ClampedArray;
  gamutWarningRgba: Uint8ClampedArray;
} {
  const len = width * height * 4;
  const limitedRgba = new Uint8ClampedArray(len);
  const gamutWarningRgba = new Uint8ClampedArray(len);

  const size = GAMUT_LUT_SIZE;
  const scale = (size - 1) / 255;
  const rgbLut = lutModel.rgbLut;
  const deltaELut = lutModel.deltaELut;
  const blend = Math.max(0, Math.min(1, blendStrength));
  const thresholdByte = Math.round(OUT_OF_GAMUT_DELTA_E_THRESHOLD * 4);

  for (let i = 0; i < len; i += 4) {
    const r = srcRgba[i];
    const g = srcRgba[i + 1];
    const b = srcRgba[i + 2];
    const a = srcRgba[i + 3];

    const fr = r * scale;
    const fg = g * scale;
    const fb = b * scale;

    const r0 = Math.min(size - 2, Math.floor(fr));
    const g0 = Math.min(size - 2, Math.floor(fg));
    const b0 = Math.min(size - 2, Math.floor(fb));

    const dr = fr - r0;
    const dg = fg - g0;
    const db = fb - b0;

    const c000 = ((r0 * size + g0) * size + b0) * 3;
    const c100 = (((r0 + 1) * size + g0) * size + b0) * 3;
    const c010 = ((r0 * size + (g0 + 1)) * size + b0) * 3;
    const c110 = (((r0 + 1) * size + (g0 + 1)) * size + b0) * 3;
    const c001 = ((r0 * size + g0) * size + (b0 + 1)) * 3;
    const c101 = (((r0 + 1) * size + g0) * size + (b0 + 1)) * 3;
    const c011 = ((r0 * size + (g0 + 1)) * size + (b0 + 1)) * 3;
    const c111 = (((r0 + 1) * size + (g0 + 1)) * size + (b0 + 1)) * 3;

    const trilinear = (ch: number) => {
      const x00 = rgbLut[c000 + ch] * (1 - dr) + rgbLut[c100 + ch] * dr;
      const x10 = rgbLut[c010 + ch] * (1 - dr) + rgbLut[c110 + ch] * dr;
      const x01 = rgbLut[c001 + ch] * (1 - dr) + rgbLut[c101 + ch] * dr;
      const x11 = rgbLut[c011 + ch] * (1 - dr) + rgbLut[c111 + ch] * dr;
      const y0 = x00 * (1 - dg) + x10 * dg;
      const y1 = x01 * (1 - dg) + x11 * dg;
      return y0 * (1 - db) + y1 * db;
    };

    const lr = trilinear(0);
    const lg = trilinear(1);
    const lb = trilinear(2);

    limitedRgba[i] = clamp255(r * (1 - blend) + lr * blend);
    limitedRgba[i + 1] = clamp255(g * (1 - blend) + lg * blend);
    limitedRgba[i + 2] = clamp255(b * (1 - blend) + lb * blend);
    limitedRgba[i + 3] = a;

    const nearestCell = (Math.round(fr) * size + Math.round(fg)) * size + Math.round(fb);
    const deByte = deltaELut[nearestCell];
    const luma = Math.round(0.299 * r + 0.587 * g + 0.114 * b);

    if (deByte > thresholdByte) {
      const sev = Math.min(1, (deByte - thresholdByte) / 28);
      const warnR = 225;
      const warnG = Math.round(70 + (1 - sev) * 90);
      const warnB = Math.round(55 + (1 - sev) * 30);
      const alpha = 0.42 + sev * 0.46;
      gamutWarningRgba[i] = clamp255(luma * (1 - alpha) + warnR * alpha);
      gamutWarningRgba[i + 1] = clamp255(luma * (1 - alpha) + warnG * alpha);
      gamutWarningRgba[i + 2] = clamp255(luma * (1 - alpha) + warnB * alpha);
    } else {
      const dim = Math.round(luma * 0.85 + 24);
      gamutWarningRgba[i] = dim;
      gamutWarningRgba[i + 1] = dim;
      gamutWarningRgba[i + 2] = dim;
    }
    gamutWarningRgba[i + 3] = a;
  }

  return { limitedRgba, gamutWarningRgba };
}

export function analyzeOutOfGamutAndSuggest(
  srcRgba: Uint8ClampedArray,
  width: number,
  height: number,
  lutModel: PaletteGamutLut,
  allPigments: Pigment[],
  activePigmentIds: string[]
): GamutAnalysisSummary {
  const totalPixels = width * height;
  if (totalPixels === 0) {
    return { inGamutPercent: 100, outOfGamutPercent: 0, meanDeltaE: 0, suggestions: [] };
  }

  const size = GAMUT_LUT_SIZE;
  const scale = (size - 1) / 255;
  const stride = Math.max(1, Math.floor(totalPixels / 1800));
  const thresholdByte = Math.round(OUT_OF_GAMUT_DELTA_E_THRESHOLD * 4);

  let sampledCount = 0;
  let outCount = 0;
  let sumDe = 0;
  const outSamplesOk: Array<[number, number, number]> = [];

  for (let i = 0; i < totalPixels; i += stride) {
    const idx = i * 4;
    if (srcRgba[idx + 3] < 200) continue;
    const ri = Math.round(srcRgba[idx] * scale);
    const gi = Math.round(srcRgba[idx + 1] * scale);
    const bi = Math.round(srcRgba[idx + 2] * scale);
    const cellIdx = (ri * size + gi) * size + bi;
    const deByte = lutModel.deltaELut[cellIdx];
    const de = deByte / 4;
    sumDe += de;
    sampledCount++;

    if (deByte > thresholdByte && outSamplesOk.length < 180) {
      outCount++;
      outSamplesOk.push(srgbToOklab(srcRgba[idx], srcRgba[idx + 1], srcRgba[idx + 2]));
    } else if (deByte > thresholdByte) {
      outCount++;
    }
  }

  if (sampledCount === 0) {
    return { inGamutPercent: 100, outOfGamutPercent: 0, meanDeltaE: 0, suggestions: [] };
  }

  const outPercent = Math.round((outCount / sampledCount) * 100);
  const inPercent = Math.max(0, 100 - outPercent);
  const meanDeltaE = Math.round((sumDe / sampledCount) * 10) / 10;

  const suggestions: GamutSuggestion[] = [];
  if (outSamplesOk.length >= 4 && activePigmentIds.length < allPigments.length) {
    const inactive = allPigments.filter((p) => !activePigmentIds.includes(p.id));
    const scored: Array<{ pigment: Pigment; fixedCount: number }> = [];

    for (const candPigment of inactive) {
      const candidateColorsOk: Array<[number, number, number]> = [];
      for (const w of [0.1, 0.35, 0.65, 0.88, 0.95]) {
        const rgb = mixPigmentsSubtractive(
          [{ rgb: candPigment.rgb, weight: 1, tintStrength: candPigment.tintStrength }],
          w,
          lutModel.paperWhiteRgb
        );
        candidateColorsOk.push(srgbToOklab(...rgb));
      }
      for (const ap of lutModel.pigments.slice(0, 5)) {
        for (const w of [0.15, 0.5, 0.85]) {
          const rgb = mixPigmentsSubtractive(
            [
              { rgb: candPigment.rgb, weight: 0.5, tintStrength: candPigment.tintStrength },
              { rgb: ap.rgb, weight: 0.5, tintStrength: ap.tintStrength },
            ],
            w,
            lutModel.paperWhiteRgb
          );
          candidateColorsOk.push(srgbToOklab(...rgb));
        }
      }

      let fixed = 0;
      for (const outOk of outSamplesOk) {
        for (const cOk of candidateColorsOk) {
          if (deltaEOklab(outOk, cOk) <= OUT_OF_GAMUT_DELTA_E_THRESHOLD) {
            fixed++;
            break;
          }
        }
      }
      if (fixed > 0) {
        scored.push({ pigment: candPigment, fixedCount: fixed });
      }
    }

    scored.sort((a, b) => b.fixedCount - a.fixedCount);
    for (const item of scored.slice(0, 2)) {
      const gainPct = Math.max(1, Math.round((item.fixedCount / sampledCount) * 100));
      suggestions.push({
        pigment: item.pigment,
        outOfGamutCoverageGainPercent: gainPct,
        reasonKo: `색역 외 영역의 약 ${Math.min(100, Math.round((item.fixedCount / outSamplesOk.length) * 100))}%를 복원합니다`,
      });
    }
  }

  return {
    inGamutPercent: inPercent,
    outOfGamutPercent: outPercent,
    meanDeltaE,
    suggestions,
  };
}

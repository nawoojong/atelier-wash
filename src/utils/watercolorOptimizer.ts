import { WatercolorModeId } from '../types/studio';

export interface OptimizableParamSpec {
  key: OptimizableParamKey;
  labelKo: string;
  min: number;
  max: number;
  decimals: number;
}

export type OptimizableParamKey =
  | 'smoothRadiusPx'
  | 'edgeThreshold'
  | 'anisotropyStrength'
  | 'warpDisplacementPx'
  | 'wetEdgeStrength'
  | 'inkLineStrength'
  | 'saturationBoost';

export type OptimizableParamVector = Record<OptimizableParamKey, number>;

export const OPTIMIZABLE_PARAM_SPECS: OptimizableParamSpec[] = [
  { key: 'smoothRadiusPx', labelKo: '붓결 평활 반경', min: 1.5, max: 12.0, decimals: 2 },
  { key: 'edgeThreshold', labelKo: '경계 보존 임계값', min: 0.04, max: 0.35, decimals: 3 },
  { key: 'anisotropyStrength', labelKo: '방향성 붓결 강도', min: 0.0, max: 1.0, decimals: 2 },
  { key: 'warpDisplacementPx', labelKo: '물 번짐 왜곡 폭', min: 0.0, max: 6.0, decimals: 2 },
  { key: 'wetEdgeStrength', labelKo: '웻 엣지 응집 강도', min: 0.0, max: 0.6, decimals: 3 },
  { key: 'inkLineStrength', labelKo: '윤곽선 잉크 강도', min: 0.0, max: 1.0, decimals: 2 },
  { key: 'saturationBoost', labelKo: '채도 보정', min: 0.8, max: 1.3, decimals: 3 },
];

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function clampParamVector(vec: OptimizableParamVector): OptimizableParamVector {
  const clamped = { ...vec };
  for (const spec of OPTIMIZABLE_PARAM_SPECS) {
    const raw = clamped[spec.key];
    const bounded = Math.max(spec.min, Math.min(spec.max, raw));
    const pow = Math.pow(10, spec.decimals);
    clamped[spec.key] = Math.round(bounded * pow) / pow;
  }
  return clamped;
}

function vectorToArray(vec: OptimizableParamVector): number[] {
  return OPTIMIZABLE_PARAM_SPECS.map((s) => vec[s.key]);
}

function arrayToVector(arr: number[]): OptimizableParamVector {
  const out = {} as OptimizableParamVector;
  OPTIMIZABLE_PARAM_SPECS.forEach((s, i) => {
    out[s.key] = Math.max(s.min, Math.min(s.max, arr[i]));
  });
  return clampParamVector(out);
}

/**
 * Generates stratified Latin Hypercube Sampling (LHS) points across the 7D search space.
 */
export function generateLatinHypercubeSamples(
  count: number,
  seed = 20261209
): OptimizableParamVector[] {
  const rng = createSeededRandom(seed);
  const dims = OPTIMIZABLE_PARAM_SPECS.length;
  const strata: number[][] = [];

  for (let d = 0; d < dims; d++) {
    const perm = Array.from({ length: count }, (_, i) => i);
    for (let i = count - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [perm[i], perm[j]] = [perm[j], perm[i]];
    }
    strata.push(perm);
  }

  const samples: OptimizableParamVector[] = [];
  for (let i = 0; i < count; i++) {
    const arr: number[] = [];
    for (let d = 0; d < dims; d++) {
      const spec = OPTIMIZABLE_PARAM_SPECS[d];
      const u = (strata[d][i] + rng()) / count;
      arr.push(spec.min + u * (spec.max - spec.min));
    }
    samples.push(arrayToVector(arr));
  }
  return samples;
}

export interface OptimizationProgress {
  phase: 'coarse' | 'fine';
  step: number;
  totalSteps: number;
  bestLoss: number;
  currentLoss: number;
  bestParams: OptimizableParamVector;
}

export interface OptimizationResult {
  modeId: WatercolorModeId;
  initialParams: OptimizableParamVector;
  bestParams: OptimizableParamVector;
  initialLoss: number;
  bestLoss: number;
  improvementPercent: number;
  evaluations: number;
}

/**
 * 2-Stage Hybrid Optimizer:
 *   Stage 1: Coarse Latin Hypercube Sampling (default 80 samples)
 *   Stage 2: Fine Nelder-Mead Simplex convergence (default 120 evaluations)
 */
export async function runHybridOptimization(options: {
  modeId: WatercolorModeId;
  initialParams: OptimizableParamVector;
  evaluateFn: (params: OptimizableParamVector, stage: 'coarse' | 'fine') => Promise<number>;
  coarseCount?: number;
  fineCount?: number;
  seed?: number;
  onProgress?: (progress: OptimizationProgress) => void;
}): Promise<OptimizationResult> {
  const {
    modeId,
    initialParams,
    evaluateFn,
    coarseCount = 80,
    fineCount = 120,
    seed = 20261209,
    onProgress,
  } = options;

  const clampedInit = clampParamVector(initialParams);
  const initialLoss = await evaluateFn(clampedInit, 'fine');

  let bestParams = clampedInit;
  let bestLoss = await evaluateFn(clampedInit, 'coarse');
  let evalCount = 0;
  const totalSteps = coarseCount + fineCount;

  // Phase 1: Coarse Latin Hypercube global search
  const lhsSamples = generateLatinHypercubeSamples(coarseCount, seed);
  const evaluatedCoarse: Array<{ x: number[]; loss: number }> = [
    { x: vectorToArray(clampedInit), loss: bestLoss },
  ];

  for (let i = 0; i < lhsSamples.length; i++) {
    const cand = lhsSamples[i];
    const loss = await evaluateFn(cand, 'coarse');
    evalCount++;
    evaluatedCoarse.push({ x: vectorToArray(cand), loss });

    if (loss < bestLoss) {
      bestLoss = loss;
      bestParams = cand;
    }

    onProgress?.({
      phase: 'coarse',
      step: i + 1,
      totalSteps,
      bestLoss,
      currentLoss: loss,
      bestParams,
    });
  }

  // Phase 2: Fine Nelder-Mead Simplex optimization starting from best coarse candidate
  evaluatedCoarse.sort((a, b) => a.loss - b.loss);
  const startArr = evaluatedCoarse[0].x;
  const n = OPTIMIZABLE_PARAM_SPECS.length;

  const evalFineArr = async (arr: number[]): Promise<{ x: number[]; loss: number }> => {
    const vec = arrayToVector(arr);
    const bounded = vectorToArray(vec);
    const loss = await evaluateFn(vec, 'fine');
    evalCount++;
    if (loss < fineBestLoss) {
      fineBestLoss = loss;
      fineBestParams = vec;
    }
    onProgress?.({
      phase: 'fine',
      step: coarseCount + Math.min(fineCount, fineEvalUsed + 1),
      totalSteps,
      bestLoss: fineBestLoss,
      currentLoss: loss,
      bestParams: fineBestParams,
    });
    fineEvalUsed++;
    return { x: bounded, loss };
  };

  let fineBestParams = arrayToVector(startArr);
  let fineBestLoss = await evaluateFn(fineBestParams, 'fine');
  let fineEvalUsed = 1;

  const simplex: Array<{ x: number[]; loss: number }> = [{ x: startArr, loss: fineBestLoss }];
  for (let d = 0; d < n && fineEvalUsed < fineCount; d++) {
    const spec = OPTIMIZABLE_PARAM_SPECS[d];
    const delta = (spec.max - spec.min) * 0.14;
    const perturbed = [...startArr];
    perturbed[d] =
      perturbed[d] + delta <= spec.max ? perturbed[d] + delta : perturbed[d] - delta;
    simplex.push(await evalFineArr(perturbed));
  }

  const alpha = 1.0;
  const gamma = 2.0;
  const rho = 0.5;
  const sigma = 0.5;

  while (fineEvalUsed < fineCount && simplex.length === n + 1) {
    simplex.sort((a, b) => a.loss - b.loss);
    const best = simplex[0];
    const secondWorst = simplex[n - 1];
    const worst = simplex[n];

    // Check simplex convergence span
    let maxSpan = 0;
    for (let d = 0; d < n; d++) {
      const span = Math.abs(worst.x[d] - best.x[d]) / (OPTIMIZABLE_PARAM_SPECS[d].max - OPTIMIZABLE_PARAM_SPECS[d].min);
      if (span > maxSpan) maxSpan = span;
    }
    if (maxSpan < 0.008) break;

    const centroid = new Array<number>(n).fill(0);
    for (let i = 0; i < n; i++) {
      for (let d = 0; d < n; d++) centroid[d] += simplex[i].x[d] / n;
    }

    const xr = centroid.map((c, d) => c + alpha * (c - worst.x[d]));
    const reflected = await evalFineArr(xr);
    if (fineEvalUsed >= fineCount) break;

    if (reflected.loss >= best.loss && reflected.loss < secondWorst.loss) {
      simplex[n] = reflected;
      continue;
    }

    if (reflected.loss < best.loss) {
      const xe = centroid.map((c, d) => c + gamma * (reflected.x[d] - c));
      const expanded = await evalFineArr(xe);
      simplex[n] = expanded.loss < reflected.loss ? expanded : reflected;
      continue;
    }

    const xc =
      reflected.loss < worst.loss
        ? centroid.map((c, d) => c + rho * (reflected.x[d] - c))
        : centroid.map((c, d) => c - rho * (c - worst.x[d]));
    const contracted = await evalFineArr(xc);
    if (contracted.loss < Math.min(reflected.loss, worst.loss)) {
      simplex[n] = contracted;
      continue;
    }

    // Shrink toward best vertex
    for (let i = 1; i <= n && fineEvalUsed < fineCount; i++) {
      const shrunk = best.x.map((bVal, d) => bVal + sigma * (simplex[i].x[d] - bVal));
      simplex[i] = await evalFineArr(shrunk);
    }
  }

  const finalBestLoss = Math.min(initialLoss, fineBestLoss);
  const finalBestParams = fineBestLoss <= initialLoss ? fineBestParams : clampedInit;
  const improvementPercent =
    initialLoss > 1e-6 ? ((initialLoss - finalBestLoss) / initialLoss) * 100 : 0;

  return {
    modeId,
    initialParams: clampedInit,
    bestParams: finalBestParams,
    initialLoss,
    bestLoss: finalBestLoss,
    improvementPercent,
    evaluations: evalCount,
  };
}

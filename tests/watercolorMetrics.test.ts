import { describe, expect, it } from 'vitest';
import {
  alignGoldenAndActual,
  buildErrorHeatmapRgba,
  ciede2000,
  evaluateWatercolorQuality,
  fitCenterCropRgba,
} from '../src/utils/watercolorMetrics';
import {
  generateLatinHypercubeSamples,
  OPTIMIZABLE_PARAM_SPECS,
  OptimizableParamVector,
  runHybridOptimization,
} from '../src/utils/watercolorOptimizer';

function makeStructuredTestImage(w: number, h: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const inShadowBox = x > w * 0.15 && x < w * 0.45 && y > h * 0.2 && y < h * 0.7;
      const inWarmCircle =
        Math.hypot(x - w * 0.72, y - h * 0.48) < Math.min(w, h) * 0.22;

      let r = 235 - Math.round((y / h) * 40);
      let g = 228 - Math.round((y / h) * 42);
      let b = 212 - Math.round((y / h) * 45);

      if (inShadowBox) {
        r = 22;
        g = 20;
        b = 18;
      } else if (inWarmCircle) {
        r = 210;
        g = 112;
        b = 58;
      }

      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = 255;
    }
  }
  return buf;
}

function boxBlur3x3(src: Uint8ClampedArray, w: number, h: number, passes = 4): Uint8ClampedArray {
  let cur = new Uint8ClampedArray(src);
  for (let p = 0; p < passes; p++) {
    const next = new Uint8ClampedArray(cur.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let r = 0, g = 0, b = 0, c = 0;
        for (let dy = -2; dy <= 2; dy++) {
          const yy = Math.max(0, Math.min(h - 1, y + dy));
          for (let dx = -2; dx <= 2; dx++) {
            const xx = Math.max(0, Math.min(w - 1, x + dx));
            const i = (yy * w + xx) * 4;
            r += cur[i];
            g += cur[i + 1];
            b += cur[i + 2];
            c++;
          }
        }
        const o = (y * w + x) * 4;
        next[o] = Math.round(r / c);
        next[o + 1] = Math.round(g / c);
        next[o + 2] = Math.round(b / c);
        next[o + 3] = 255;
      }
    }
    cur = next;
  }
  return cur;
}

describe('Watercolor Quality Metrics (CIEDE2000, MS-SSIM, DoG Edge, Tone EMD)', () => {
  it('computes accurate CIEDE2000 distances', () => {
    expect(ciede2000([50, 10, 20], [50, 10, 20])).toBeCloseTo(0, 6);
    expect(ciede2000([60, 0, 25], [60, 0, -25])).toBeGreaterThan(25);
  });

  it('produces zero loss when golden and actual match identically', () => {
    const w = 96;
    const h = 72;
    const img = makeStructuredTestImage(w, h);
    const res = evaluateWatercolorQuality(img, img, w, h, 'standard');
    expect(res.totalLoss).toBeCloseTo(0, 4);
    expect(res.diagnostics.msSsim).toBeGreaterThan(0.99);
    expect(res.diagnostics.edgeF1).toBeCloseTo(1, 3);
    expect(res.diagnostics.meanDeltaB).toBeCloseTo(0, 4);
    expect(res.diagnostics.darkP5Lift).toBeCloseTo(0, 4);
  });

  it('detects cold blue-cast regression via negative meanDeltaB and castPenalty', () => {
    const w = 96;
    const h = 72;
    const golden = makeStructuredTestImage(w, h);
    const blueCast = new Uint8ClampedArray(golden);
    for (let i = 0; i < blueCast.length; i += 4) {
      blueCast[i] = Math.max(0, blueCast[i] - 28);
      blueCast[i + 2] = Math.min(255, blueCast[i + 2] + 34);
    }

    const res = evaluateWatercolorQuality(golden, blueCast, w, h, 'landscape');
    expect(res.diagnostics.meanDeltaB).toBeLessThan(-10);
    expect(res.diagnostics.castPenalty).toBeGreaterThan(0.2);
    expect(res.colorLoss).toBeGreaterThan(0.4);
  });

  it('detects lifted muddy black point via darkP5Lift and toneLoss', () => {
    const w = 96;
    const h = 72;
    const golden = makeStructuredTestImage(w, h);
    const lifted = new Uint8ClampedArray(golden);
    for (let i = 0; i < lifted.length; i += 4) {
      lifted[i] = Math.max(92, lifted[i]);
      lifted[i + 1] = Math.max(96, lifted[i + 1]);
      lifted[i + 2] = Math.max(108, lifted[i + 2]);
    }

    const res = evaluateWatercolorQuality(golden, lifted, w, h, 'urban');
    expect(res.diagnostics.darkP5Lift).toBeGreaterThan(0.2);
    expect(res.toneLoss).toBeGreaterThan(0.5);
  });

  it('penalizes overly blurred output via structLoss and edgeLoss', () => {
    const w = 96;
    const h = 72;
    const golden = makeStructuredTestImage(w, h);
    const blurry = boxBlur3x3(golden, w, h, 4);

    const cleanRes = evaluateWatercolorQuality(golden, golden, w, h, 'urban');
    const blurRes = evaluateWatercolorQuality(golden, blurry, w, h, 'urban');
    expect(blurRes.structLoss).toBeGreaterThan(cleanRes.structLoss + 0.05);
    expect(blurRes.edgeLoss).toBeGreaterThan(cleanRes.edgeLoss + 0.08);
  });

  it('aligns mismatched resolutions/aspect ratios via center crop and builds valid heatmap', () => {
    const g = makeStructuredTestImage(120, 80);
    const a = fitCenterCropRgba(g, 120, 80, 90, 90);
    const aligned = alignGoldenAndActual(g, 120, 80, a, 90, 90, 64);
    expect(aligned.width).toBe(64);
    expect(aligned.height).toBe(64);

    const heatmap = buildErrorHeatmapRgba(aligned.golden, aligned.actual, aligned.width, aligned.height);
    expect(heatmap.length).toBe(64 * 64 * 4);
    expect(heatmap[3]).toBe(255);
  });
});

describe('Hybrid Watercolor Parameter Optimizer (LHS + Nelder-Mead)', () => {
  it('generates bounded Latin Hypercube samples within spec limits', () => {
    const samples = generateLatinHypercubeSamples(24, 42);
    expect(samples).toHaveLength(24);
    for (const s of samples) {
      for (const spec of OPTIMIZABLE_PARAM_SPECS) {
        expect(s[spec.key]).toBeGreaterThanOrEqual(spec.min);
        expect(s[spec.key]).toBeLessThanOrEqual(spec.max);
      }
    }
  });

  it('reduces loss on 7D synthetic objective via LHS + Nelder-Mead convergence', async () => {
    const target: OptimizableParamVector = {
      smoothRadiusPx: 6.2,
      edgeThreshold: 0.16,
      anisotropyStrength: 0.55,
      warpDisplacementPx: 2.4,
      wetEdgeStrength: 0.25,
      inkLineStrength: 0.35,
      saturationBoost: 1.08,
    };
    const initial: OptimizableParamVector = {
      smoothRadiusPx: 11.0,
      edgeThreshold: 0.32,
      anisotropyStrength: 0.05,
      warpDisplacementPx: 5.5,
      wetEdgeStrength: 0.58,
      inkLineStrength: 0.9,
      saturationBoost: 0.82,
    };

    const result = await runHybridOptimization({
      modeId: 'standard',
      initialParams: initial,
      coarseCount: 30,
      fineCount: 60,
      seed: 12345,
      evaluateFn: async (vec) => {
        let loss = 0;
        for (const spec of OPTIMIZABLE_PARAM_SPECS) {
          const norm = (vec[spec.key] - target[spec.key]) / (spec.max - spec.min);
          loss += norm * norm;
        }
        return loss;
      },
    });

    expect(result.bestLoss).toBeLessThan(result.initialLoss * 0.25);
    expect(result.improvementPercent).toBeGreaterThan(75);
  });
});

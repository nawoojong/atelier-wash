import { describe, expect, it } from 'vitest';
import { PALETTE_PRESETS, STANDARD_PIGMENTS } from '../src/data/pigments';
import {
  estimatePaperWhiteRgb,
  extractDominantColors,
  mixPigmentsSubtractive,
  quantizePigmentRatiosTo5Percent,
  sampleAreaTextureAware,
  srgbToOklab,
} from '../src/utils/colorScience';
import {
  analyzeOutOfGamutAndSuggest,
  buildPaletteGamutLut,
  renderLimitedPaletteBuffers,
  solveFastMixingRecipe,
} from '../src/utils/gamutLutBuilder';
import { renderQuickWashSketchPreview } from '../src/utils/quickWashPreview';
import { buildValueAndWashAnalysis } from '../src/utils/valueAnalyzer';

function getPigment(id: string) {
  const p = STANDARD_PIGMENTS.find((item) => item.id === id);
  if (!p) throw new Error(`Missing pigment: ${id}`);
  return p;
}

describe('Atelier Wash v3.0 — Color Science & Anti-Muddy Rules', () => {
  it('mixes Ultramarine (PB29) + Burnt Sienna (PBr7) into calm neutral gray', () => {
    const pb29 = getPigment('ultramarine');
    const pbr7 = getPigment('burnt-sienna');
    const mixed = mixPigmentsSubtractive(
      [
        { rgb: pb29.rgb, weight: 0.55, tintStrength: pb29.tintStrength },
        { rgb: pbr7.rgb, weight: 0.45, tintStrength: pbr7.tintStrength },
      ],
      0.15
    );
    const [L, a, b] = srgbToOklab(...mixed);
    const chroma = Math.hypot(a, b);
    expect(L).toBeLessThan(0.5);
    expect(chroma).toBeLessThan(0.055);
  });

  it('mixes Yellow + Blue into natural green (negative Oklab a)', () => {
    const py3 = getPigment('lemon-yellow');
    const pb15 = getPigment('phthalo-blue');
    const mixed = mixPigmentsSubtractive(
      [
        { rgb: py3.rgb, weight: 0.65, tintStrength: py3.tintStrength },
        { rgb: pb15.rgb, weight: 0.35, tintStrength: pb15.tintStrength },
      ],
      0.2
    );
    const [, a] = srgbToOklab(...mixed);
    expect(a).toBeLessThan(-0.04);
  });

  it('produces luminous high-key pale washes at 90-97% water dilution (bright sky test)', () => {
    const pb29 = getPigment('ultramarine');
    const paleWash = mixPigmentsSubtractive(
      [{ rgb: pb29.rgb, weight: 1, tintStrength: pb29.tintStrength }],
      0.94,
      [250, 249, 246]
    );
    const [L] = srgbToOklab(...paleWash);
    expect(L).toBeGreaterThan(0.88);
    expect(paleWash[2]).toBeGreaterThan(paleWash[0]);
  });

  it('enforces Anti-Muddy Rule: max 3 pigments quantized to 5% steps summing to 100%', () => {
    const quantized = quantizePigmentRatiosTo5Percent([
      { pigment: getPigment('ultramarine'), weight: 0.47 },
      { pigment: getPigment('burnt-sienna'), weight: 0.31 },
      { pigment: getPigment('hansa-yellow-medium'), weight: 0.14 },
      { pigment: getPigment('cadmium-red'), weight: 0.08 },
    ]);
    expect(quantized.length).toBe(3);
    const sum = quantized.reduce((acc, item) => acc + item.ratioPercent, 0);
    expect(sum).toBe(100);
    for (const item of quantized) {
      expect(item.ratioPercent % 5).toBe(0);
    }
  });

  it('estimates warm Paper White Point (W_paper) and ignores granulation outliers in area sampler', () => {
    const w = 32;
    const h = 32;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        if (y < 16) {
          rgba[idx] = 244;
          rgba[idx + 1] = 239;
          rgba[idx + 2] = 228;
        } else {
          const isSpeck = (x + y) % 9 === 0;
          const isGlint = (x * 3 + y) % 11 === 0;
          rgba[idx] = isSpeck ? 18 : isGlint ? 250 : 90;
          rgba[idx + 1] = isSpeck ? 25 : isGlint ? 248 : 135;
          rgba[idx + 2] = isSpeck ? 40 : isGlint ? 244 : 185;
        }
        rgba[idx + 3] = 255;
      }
    }

    const estPaper = estimatePaperWhiteRgb(rgba, w, h);
    expect(estPaper[0]).toBeGreaterThanOrEqual(235);
    expect(estPaper[2]).toBeGreaterThanOrEqual(218);

    const sampled = sampleAreaTextureAware(rgba, w, h, 0.5, 0.75, 11);
    expect(sampled[2]).toBeGreaterThan(140);
    expect(sampled[0]).toBeGreaterThan(55);
    expect(sampled[0]).toBeLessThan(145);
  });
});

describe('Atelier Wash v3.0 — Limited Palette 3D LUT & Bright Sky Accuracy', () => {
  it('treats calibrated paperWhiteRgb as 0-pigment paper reserve', () => {
    const urbanIds = PALETTE_PRESETS.find((p) => p.id === 'urban-trio')!.pigmentIds;
    const urbanPigments = STANDARD_PIGMENTS.filter((p) => urbanIds.includes(p.id));
    const warmPaper: [number, number, number] = [245, 240, 229];
    const lut = buildPaletteGamutLut(urbanPigments, warmPaper);

    expect(lut.rgbLut.length).toBe(32 * 32 * 32 * 3);
    const recipe = solveFastMixingRecipe(warmPaper, lut);
    expect(recipe.ingredients.length).toBe(0);
    expect(recipe.dilutionMetaphor).toBe('paper');
    expect(recipe.munsellValue).toBeGreaterThanOrEqual(8.5);
  });

  it('accurately represents pale bright sky blue using high water dilution without false out-of-gamut warning', () => {
    const urbanIds = PALETTE_PRESETS.find((p) => p.id === 'urban-trio')!.pigmentIds;
    const urbanPigments = STANDARD_PIGMENTS.filter((p) => urbanIds.includes(p.id));
    const lut = buildPaletteGamutLut(urbanPigments, [250, 249, 246]);

    const skyRgb: [number, number, number] = [212, 232, 248];
    const recipe = solveFastMixingRecipe(skyRgb, lut);
    expect(recipe.isOutOfGamut).toBe(false);
    expect(recipe.matchPercent).toBeGreaterThanOrEqual(85);
    expect(recipe.waterPercent).toBeGreaterThanOrEqual(82);
    expect(recipe.ingredients.length).toBeGreaterThanOrEqual(1);
    expect(recipe.achievedRgb[2]).toBeGreaterThan(recipe.achievedRgb[0]);

    // Check full image projection preserves pale sky brightness & blue tint
    const w = 16;
    const h = 16;
    const skyImg = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      skyImg[i * 4] = skyRgb[0];
      skyImg[i * 4 + 1] = skyRgb[1];
      skyImg[i * 4 + 2] = skyRgb[2];
      skyImg[i * 4 + 3] = 255;
    }
    const { limitedRgba } = renderLimitedPaletteBuffers(skyImg, w, h, lut, 1.0);
    const [outL] = srgbToOklab(limitedRgba[0], limitedRgba[1], limitedRgba[2]);
    expect(outL).toBeGreaterThan(0.86);
    expect(limitedRgba[2]).toBeGreaterThan(limitedRgba[0]);
  });

  it('suggests adding a rose/magenta pigment when vivid magenta lies outside Urban Sketch Trio gamut', () => {
    const urbanIds = PALETTE_PRESETS.find((p) => p.id === 'urban-trio')!.pigmentIds;
    const urbanPigments = STANDARD_PIGMENTS.filter((p) => urbanIds.includes(p.id));
    const lut = buildPaletteGamutLut(urbanPigments, [249, 247, 241]);

    const w = 40;
    const h = 40;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const idx = i * 4;
      if (i % 2 === 0) {
        rgba[idx] = 218;
        rgba[idx + 1] = 42;
        rgba[idx + 2] = 138;
      } else {
        rgba[idx] = 244;
        rgba[idx + 1] = 241;
        rgba[idx + 2] = 235;
      }
      rgba[idx + 3] = 255;
    }

    const summary = analyzeOutOfGamutAndSuggest(rgba, w, h, lut, STANDARD_PIGMENTS, urbanIds);
    expect(summary.outOfGamutPercent).toBeGreaterThan(20);
    expect(summary.suggestions.length).toBeGreaterThan(0);
    const suggestedIds = summary.suggestions.map((s) => s.pigment.id);
    expect(
      suggestedIds.some((id) =>
        ['quinacridone-rose', 'quinacridone-magenta', 'alizarin-crimson'].includes(id)
      )
    ).toBe(true);
  });
});

describe('Atelier Wash v3.0 — Value Study (Grayscale & Color Notan) & Wash Sequencer', () => {
  it('generates grayscale and color Notan maps, 4-stage wash masks, dominant swatches, and quick wash preview', () => {
    const urbanIds = PALETTE_PRESETS[0].pigmentIds;
    const urbanPigments = STANDARD_PIGMENTS.filter((p) => urbanIds.includes(p.id));
    const paper: [number, number, number] = [249, 247, 241];
    const lut = buildPaletteGamutLut(urbanPigments, paper);

    const w = 48;
    const h = 48;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const band = Math.floor((y / h) * 5);
        const colors: Array<[number, number, number]> = [
          [249, 247, 241],
          [212, 224, 238],
          [115, 165, 198],
          [148, 86, 48],
          [24, 30, 48],
        ];
        const [r, g, b] = colors[Math.min(4, band)];
        rgba[idx] = r;
        rgba[idx + 1] = g;
        rgba[idx + 2] = b;
        rgba[idx + 3] = 255;
      }
    }

    const analysis = buildValueAndWashAnalysis(rgba, w, h, paper, lut);
    const uniqueNotan3 = new Set<number>();
    const uniqueNotan5 = new Set<number>();
    for (let i = 0; i < w * h; i++) {
      uniqueNotan3.add(analysis.notan3Rgba[i * 4]);
      uniqueNotan5.add(analysis.notan5Rgba[i * 4]);
    }
    expect(uniqueNotan3.size).toBe(3);
    expect(uniqueNotan5.size).toBe(5);

    // Color Notan preserves warm ochre/blue chroma differences across bands
    const warmBandOffset = (Math.floor(h * 0.7) * w + 24) * 4;
    expect(analysis.notan5ColorRgba[warmBandOffset]).toBeGreaterThan(
      analysis.notan5ColorRgba[warmBandOffset + 2]
    );

    expect(analysis.washStages.length).toBe(4);
    expect(analysis.washStages[3].coveragePercent).toBeGreaterThanOrEqual(5);
    expect(analysis.washStages[3].coveragePercent).toBeLessThanOrEqual(25);

    const dominant = extractDominantColors(rgba, w, h, paper, 6);
    expect(dominant.length).toBeGreaterThanOrEqual(3);

    const quick = renderQuickWashSketchPreview(rgba, w, h, paper);
    expect(quick.length).toBe(rgba.length);
  });
});

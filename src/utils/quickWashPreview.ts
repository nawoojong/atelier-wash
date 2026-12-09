import { clamp255, DEFAULT_PAPER_WHITE_RGB } from './colorScience';

/**
 * Lightweight Quick Wash Sketch Preview (<= 10ms) for ordinary photo references (§2.2).
 * Single-pass edge-preserving bilateral smooth + highlight paper-white clip + subtle cold-press tooth multiply.
 */
export function renderQuickWashSketchPreview(
  srcRgba: Uint8ClampedArray,
  width: number,
  height: number,
  paperWhiteRgb: [number, number, number] = DEFAULT_PAPER_WHITE_RGB
): Uint8ClampedArray {
  const len = width * height * 4;
  const out = new Uint8ClampedArray(len);
  const paperR = paperWhiteRgb[0] / 255;
  const paperG = paperWhiteRgb[1] / 255;
  const paperB = paperWhiteRgb[2] / 255;

  // Fast 5-tap cross/box bilateral step (radius = 2 with step = 2 -> 9 samples/px, ultra-fast)
  const offsets = [-2, 0, 2];
  const invSigmaColorSq = 1 / (2 * 28 * 28);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cIdx = (y * width + x) * 4;
      const cr = srcRgba[cIdx];
      const cg = srcRgba[cIdx + 1];
      const cb = srcRgba[cIdx + 2];

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumW = 0;

      for (let oy = 0; oy < 3; oy++) {
        const ny = Math.max(0, Math.min(height - 1, y + offsets[oy]));
        for (let ox = 0; ox < 3; ox++) {
          const nx = Math.max(0, Math.min(width - 1, x + offsets[ox]));
          const nIdx = (ny * width + nx) * 4;
          const nr = srcRgba[nIdx];
          const ng = srcRgba[nIdx + 1];
          const nb = srcRgba[nIdx + 2];

          const dr = nr - cr;
          const dg = ng - cg;
          const db = nb - cb;
          const colorDistSq = dr * dr + dg * dg + db * db;
          const w = Math.exp(-colorDistSq * invSigmaColorSq);

          sumR += nr * w;
          sumG += ng * w;
          sumB += nb * w;
          sumW += w;
        }
      }

      let r = sumR / sumW;
      let g = sumG / sumW;
      let b = sumB / sumW;

      // Gentle watercolor highlight paper clip (lift top highlights into paper reserve)
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (luma > 214) {
        const t = Math.min(1, (luma - 214) / 36);
        const smoothT = t * t * (3 - 2 * t);
        r = r * (1 - smoothT) + paperWhiteRgb[0] * smoothT;
        g = g * (1 - smoothT) + paperWhiteRgb[1] * smoothT;
        b = b * (1 - smoothT) + paperWhiteRgb[2] * smoothT;
      }

      // Deterministic lightweight cold-press paper tooth multiply
      const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      const tooth = (hash - Math.floor(hash) - 0.5) * 0.045;
      const macroTooth = Math.sin(x * 0.24) * Math.cos(y * 0.21) * 0.015;
      const grain = 1 - Math.max(-0.04, Math.min(0.05, tooth + macroTooth));

      out[cIdx] = clamp255(r * paperR * grain * 1.02);
      out[cIdx + 1] = clamp255(g * paperG * grain * 1.02);
      out[cIdx + 2] = clamp255(b * paperB * grain * 1.02);
      out[cIdx + 3] = srcRgba[cIdx + 3];
    }
  }

  return out;
}

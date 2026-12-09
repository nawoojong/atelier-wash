import fs from 'fs';
import path from 'path';
import { PNG } from 'pngjs';
import { fitCenterCropRgba } from '../../src/utils/watercolorMetrics';

export function fileToDataUrl(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const mime =
    ext === '.png'
      ? 'image/png'
      : ext === '.webp'
      ? 'image/webp'
      : 'image/jpeg';
  const buf = fs.readFileSync(filePath);
  return `data:${mime};base64,${buf.toString('base64')}`;
}

export function encodeRgbaToPngBuffer(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): Buffer {
  const png = new PNG({ width, height });
  Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength).copy(png.data);
  return PNG.sync.write(png);
}

/**
 * Stitches [Original | Reference | Engine Output | Error Heatmap] into one 4-panel horizontal PNG.
 */
export function buildFourPanelCompositePng(params: {
  panelWidth?: number;
  panelHeight?: number;
  width: number;
  height: number;
  inputRgba: Uint8ClampedArray;
  referenceRgba: Uint8ClampedArray;
  actualRgba: Uint8ClampedArray;
  heatmapRgba: Uint8ClampedArray;
}): Buffer {
  const { width, height, inputRgba, referenceRgba, actualRgba, heatmapRgba } = params;
  const maxPanelLongSide = params.panelWidth ?? 360;
  const aspect = width / Math.max(1, height);
  const pW = aspect >= 1 ? maxPanelLongSide : Math.max(120, Math.round(maxPanelLongSide * aspect));
  const pH = aspect >= 1 ? Math.max(100, Math.round(maxPanelLongSide / aspect)) : maxPanelLongSide;
  const gap = 8;
  const totalW = pW * 4 + gap * 3;
  const totalH = pH;

  const panels = [
    fitCenterCropRgba(inputRgba, width, height, pW, pH),
    fitCenterCropRgba(referenceRgba, width, height, pW, pH),
    fitCenterCropRgba(actualRgba, width, height, pW, pH),
    fitCenterCropRgba(heatmapRgba, width, height, pW, pH),
  ];

  const out = new Uint8ClampedArray(totalW * totalH * 4);
  // Dark neutral slate separator background
  for (let i = 0; i < totalW * totalH; i++) {
    out[i * 4] = 24;
    out[i * 4 + 1] = 24;
    out[i * 4 + 2] = 27;
    out[i * 4 + 3] = 255;
  }

  for (let pIdx = 0; pIdx < 4; pIdx++) {
    const xOffset = pIdx * (pW + gap);
    const src = panels[pIdx];
    for (let y = 0; y < pH; y++) {
      for (let x = 0; x < pW; x++) {
        const s = (y * pW + x) * 4;
        const d = (y * totalW + (xOffset + x)) * 4;
        out[d] = src[s];
        out[d + 1] = src[s + 1];
        out[d + 2] = src[s + 2];
        out[d + 3] = 255;
      }
    }
  }

  return encodeRgbaToPngBuffer(out, totalW, totalH);
}

import { PALETTE_PRESETS, STANDARD_PIGMENTS } from './data/pigments';
import {
  ModeShaderConfig,
  WatercolorModeId,
  WatercolorSettings,
} from './types/studio';
import { buildPaletteGamutModel } from './utils/colorScience';
import { applyPreAdjustments } from './utils/watercolorEngine';
import { WebGLWatercolorEngine } from './utils/webglWatercolor';

export interface HarnessRenderRequest {
  imageDataUrl: string;
  modeId: WatercolorModeId;
  modeOverride?: Partial<ModeShaderConfig>;
  paletteRemapStrength?: number;
  pigmentLinerEnabled?: boolean;
  targetLongSide?: number;
  sourceKey?: string;
}

export interface HarnessRenderResponse {
  width: number;
  height: number;
  adjustedBase64: string;
  renderedBase64: string;
}

export interface HarnessDecodeResponse {
  width: number;
  height: number;
  rgbaBase64: string;
}

function uint8ToBase64(bytes: Uint8Array | Uint8ClampedArray): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    parts.push(String.fromCharCode.apply(null, Array.from(slice)));
  }
  return btoa(parts.join(''));
}

function loadImageAsRgba(
  dataUrl: string,
  targetLongSide = 1024
): Promise<{ width: number; height: number; data: Uint8ClampedArray }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = Math.max(img.naturalWidth, img.naturalHeight, 1);
      const scale = Math.min(1, targetLongSide / maxDim);
      const width = Math.max(32, Math.round(img.naturalWidth * scale));
      const height = Math.max(32, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('2D canvas context unavailable in harness'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const imgData = ctx.getImageData(0, 0, width, height);
      resolve({ width, height, data: imgData.data });
    };
    img.onerror = () => reject(new Error('Failed to decode imageDataUrl in browser harness'));
    img.src = dataUrl;
  });
}

const classic12Preset = PALETTE_PRESETS[0];
const classic12Pigments = STANDARD_PIGMENTS.filter((p) =>
  classic12Preset.pigmentIds.includes(p.id)
);
const defaultGamut = buildPaletteGamutModel(classic12Pigments);
const gamutKey = classic12Pigments.map((p) => `${p.id}:${p.hex}`).join('|');

let engineInstance: WebGLWatercolorEngine | null = null;
function getEngine(): WebGLWatercolorEngine {
  if (!engineInstance) {
    engineInstance = new WebGLWatercolorEngine();
  }
  return engineInstance;
}

const BASE_SETTINGS: WatercolorSettings = {
  stylePresetId: 'standard',
  paperPresetId: 'f4',
  paperWidthCm: 33.3,
  paperHeightCm: 24.2,
  aspectFitMode: 'original',
  cmGridStepCm: 2,
  simplificationPresetId: 'balanced',
  simplificationScale: 2,
  preExposure: 0,
  preContrast: 0,
  preWarmth: 0,
  preShadowLift: 28,
  preHighlightCompress: 24,
  preLocalContrast: 22,
  preAutoWhiteBalance: false,
  detailOffset: 0,
  brushOffset: 0,
  wetnessSpread: 50,
  washTransparency: 24,
  wetEdgeIntensity: 55,
  paperGrain: 45,
  inkLineStrength: 65,
  paletteRemapStrength: 0,
  pigmentLiner: {
    enabled: false,
    nibPreset: '0.3',
    shadowMode: 'contour-with-hatching',
    replaceDarkWashWithHatch: true,
  },
  debugPass: 4,
  valueSteps: 5,
  sketchSensitivity: 55,
  sketchSimplification: 52,
  sketchWeight: 74,
  sketchShadowBoundary: false,
  sketchPencilTexture: true,
};

declare global {
  interface Window {
    __WATERCOLOR_HARNESS__?: {
      ready: boolean;
      decodeImage: (dataUrl: string, targetLongSide?: number) => Promise<HarnessDecodeResponse>;
      render: (req: HarnessRenderRequest) => Promise<HarnessRenderResponse>;
    };
  }
}

window.__WATERCOLOR_HARNESS__ = {
  ready: true,
  async decodeImage(dataUrl: string, targetLongSide = 1024): Promise<HarnessDecodeResponse> {
    const decoded = await loadImageAsRgba(dataUrl, targetLongSide);
    return {
      width: decoded.width,
      height: decoded.height,
      rgbaBase64: uint8ToBase64(decoded.data),
    };
  },
  async render(req: HarnessRenderRequest): Promise<HarnessRenderResponse> {
    const targetLongSide = req.targetLongSide ?? 1024;
    const raw = await loadImageAsRgba(req.imageDataUrl, targetLongSide);
    const settings: WatercolorSettings = {
      ...BASE_SETTINGS,
      stylePresetId: req.modeId,
      paletteRemapStrength: req.paletteRemapStrength ?? 0,
      pigmentLiner: {
        ...BASE_SETTINGS.pigmentLiner,
        enabled: req.pigmentLinerEnabled ?? false,
      },
    };
    const adjusted = applyPreAdjustments(raw.data, raw.width, raw.height, settings);
    const rendered = getEngine().render(
      adjusted,
      {
        sourceKey: req.sourceKey ?? `harness-${targetLongSide}`,
        width: raw.width,
        height: raw.height,
        brushScaleRatio: 1.0,
        settings,
        modeOverride: req.modeOverride,
      },
      defaultGamut,
      gamutKey
    );

    return {
      width: raw.width,
      height: raw.height,
      adjustedBase64: uint8ToBase64(adjusted),
      renderedBase64: uint8ToBase64(rendered),
    };
  },
};

const statusEl = document.getElementById('qa-harness-status');
if (statusEl) {
  statusEl.textContent = 'WebGL2 QA Harness Ready';
}

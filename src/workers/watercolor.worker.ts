import { Pigment, WatercolorSettings } from '../types/studio';
import { buildPaletteGamutModel, PaletteGamutModel } from '../utils/colorScience';
import {
  RawPipelineResult,
  resizeRgba,
  runWatercolorPipelineRaw,
} from '../utils/watercolorEngine';

export interface WorkerRequest {
  jobId: number;
  sourceBuffer: ArrayBuffer;
  width: number;
  height: number;
  targetMaxDim: number;
  settings: WatercolorSettings;
  activePigments: Pigment[];
}

export interface WorkerResponse {
  jobId: number;
  result: RawPipelineResult;
}

let cachedPigmentSignature = '';
let cachedGamutModel: PaletteGamutModel | null = null;

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const { jobId, sourceBuffer, width, height, targetMaxDim, settings, activePigments } = e.data;

  const signature = activePigments.map((p) => `${p.id}:${p.hex}`).join('|');
  if (!cachedGamutModel || signature !== cachedPigmentSignature) {
    cachedGamutModel = buildPaletteGamutModel(activePigments);
    cachedPigmentSignature = signature;
  }

  const rawRgba = new Uint8ClampedArray(sourceBuffer);
  const resized = resizeRgba(rawRgba, width, height, targetMaxDim);

  const result = runWatercolorPipelineRaw(
    resized.data,
    resized.width,
    resized.height,
    settings,
    cachedGamutModel
  );

  const transferables: Transferable[] = [
    result.adjustedSourceBuffer.buffer,
    result.watercolorBuffer.buffer,
    result.valueBuffer.buffer,
    result.sketchBuffer.buffer,
    ...result.stepMaskBuffers.map((b) => b.buffer),
  ];

  const payload: WorkerResponse = { jobId, result };
  self.postMessage(payload, { transfer: transferables });
};

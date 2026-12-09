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
  precomputedAdjustedBuffer?: ArrayBuffer;
  precomputedWatercolorBuffer?: ArrayBuffer;
  precomputedSketchBuffer?: ArrayBuffer;
  precomputedLinerSheetBuffer?: ArrayBuffer;
}

export interface WorkerResponse {
  jobId: number;
  result: RawPipelineResult;
}

let cachedPigmentSignature = '';
let cachedGamutModel: PaletteGamutModel | null = null;

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const {
    jobId,
    sourceBuffer,
    width,
    height,
    targetMaxDim,
    settings,
    activePigments,
    precomputedAdjustedBuffer,
    precomputedWatercolorBuffer,
    precomputedSketchBuffer,
    precomputedLinerSheetBuffer,
  } = e.data;

  const signature = activePigments.map((p) => `${p.id}:${p.hex}`).join('|');
  if (!cachedGamutModel || signature !== cachedPigmentSignature) {
    cachedGamutModel = buildPaletteGamutModel(activePigments);
    cachedPigmentSignature = signature;
  }

  let workingData: Uint8ClampedArray;
  let workingW = width;
  let workingH = height;

  if (precomputedAdjustedBuffer && precomputedWatercolorBuffer) {
    workingData = new Uint8ClampedArray(precomputedAdjustedBuffer);
  } else {
    const rawRgba = new Uint8ClampedArray(sourceBuffer);
    const resized = resizeRgba(rawRgba, width, height, targetMaxDim);
    workingData = resized.data;
    workingW = resized.width;
    workingH = resized.height;
  }

  const result = runWatercolorPipelineRaw(
    workingData,
    workingW,
    workingH,
    settings,
    cachedGamutModel,
    precomputedAdjustedBuffer ? workingData : undefined,
    precomputedWatercolorBuffer ? new Uint8ClampedArray(precomputedWatercolorBuffer) : undefined,
    precomputedSketchBuffer ? new Uint8ClampedArray(precomputedSketchBuffer) : undefined,
    precomputedLinerSheetBuffer ? new Uint8ClampedArray(precomputedLinerSheetBuffer) : undefined
  );

  const transferables: Transferable[] = [
    result.adjustedSourceBuffer.buffer,
    result.watercolorBuffer.buffer,
    result.valueBuffer.buffer,
    result.sketchBuffer.buffer,
    ...result.stepMaskBuffers.map((b) => b.buffer),
    ...result.isolatedMaskBuffers.map((b) => b.buffer),
  ];
  if (result.linerSheetBuffer) {
    transferables.push(result.linerSheetBuffer.buffer);
  }

  const payload: WorkerResponse = { jobId, result };
  self.postMessage(payload, { transfer: transferables });
};

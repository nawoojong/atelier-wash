import { GamutAnalysisSummary, MixingRecipe, Pigment } from '../types/studio';
import { extractDominantColors } from '../utils/colorScience';
import {
  analyzeOutOfGamutAndSuggest,
  buildPaletteGamutLut,
  PaletteGamutLut,
  renderLimitedPaletteBuffers,
  solveFastMixingRecipe,
} from '../utils/gamutLutBuilder';
import { renderQuickWashSketchPreview } from '../utils/quickWashPreview';
import { buildValueAndWashAnalysis, ValueAndWashOutputs } from '../utils/valueAnalyzer';

export interface AnalysisWorkerRequest {
  jobId: number;
  sourceBuffer: ArrayBuffer;
  width: number;
  height: number;
  activePigments: Pigment[];
  allPigments: Pigment[];
  paperWhiteRgb: [number, number, number];
  quickWashPreviewEnabled: boolean;
  paletteBlendStrength: number;
}

export interface AnalysisWorkerResponse {
  jobId: number;
  width: number;
  height: number;
  lutModel: PaletteGamutLut;
  workingSourceBuffer: ArrayBuffer;
  limitedPaletteBuffer: ArrayBuffer;
  gamutWarningBuffer: ArrayBuffer;
  grayscaleBuffer: ArrayBuffer;
  notan3Buffer: ArrayBuffer;
  notan5Buffer: ArrayBuffer;
  notan3ColorBuffer: ArrayBuffer;
  notan5ColorBuffer: ArrayBuffer;
  wash1Buffer: ArrayBuffer;
  wash2Buffer: ArrayBuffer;
  wash3Buffer: ArrayBuffer;
  wash4Buffer: ArrayBuffer;
  washStages: ValueAndWashOutputs['washStages'];
  gamutSummary: GamutAnalysisSummary;
  dominantSwatches: Array<MixingRecipe & { coveragePercent: number }>;
}

export interface HydratedAnalysisOutputs {
  width: number;
  height: number;
  lutModel: PaletteGamutLut;
  workingSourceData: ImageData;
  limitedPaletteData: ImageData;
  gamutWarningData: ImageData;
  grayscaleData: ImageData;
  notan3Data: ImageData;
  notan5Data: ImageData;
  notan3ColorData: ImageData;
  notan5ColorData: ImageData;
  wash1Data: ImageData;
  wash2Data: ImageData;
  wash3Data: ImageData;
  wash4Data: ImageData;
  washStages: ValueAndWashOutputs['washStages'];
  gamutSummary: GamutAnalysisSummary;
  dominantSwatches: Array<MixingRecipe & { coveragePercent: number }>;
}

export function runAnalysisPipelineRaw(req: AnalysisWorkerRequest): AnalysisWorkerResponse {
  const rawSrc = new Uint8ClampedArray(req.sourceBuffer);
  const workingSrc = req.quickWashPreviewEnabled
    ? renderQuickWashSketchPreview(rawSrc, req.width, req.height, req.paperWhiteRgb)
    : rawSrc;

  const lutModel = buildPaletteGamutLut(req.activePigments, req.paperWhiteRgb);
  const { limitedRgba, gamutWarningRgba } = renderLimitedPaletteBuffers(
    workingSrc,
    req.width,
    req.height,
    lutModel,
    req.paletteBlendStrength
  );

  const valueAndWash = buildValueAndWashAnalysis(
    workingSrc,
    req.width,
    req.height,
    req.paperWhiteRgb,
    lutModel
  );

  const gamutSummary = analyzeOutOfGamutAndSuggest(
    workingSrc,
    req.width,
    req.height,
    lutModel,
    req.allPigments,
    req.activePigments.map((p) => p.id)
  );

  const dominantRaw = extractDominantColors(
    workingSrc,
    req.width,
    req.height,
    req.paperWhiteRgb,
    6
  );

  const dominantSwatches = dominantRaw.map((sw) => ({
    ...solveFastMixingRecipe(sw.rgb, lutModel),
    coveragePercent: sw.coveragePercent,
  }));

  const workingCopy = new Uint8ClampedArray(workingSrc).buffer;
  const limitedBuf = new Uint8ClampedArray(limitedRgba).buffer;
  const gamutBuf = new Uint8ClampedArray(gamutWarningRgba).buffer;
  const grayBuf = new Uint8ClampedArray(valueAndWash.grayscaleRgba).buffer;
  const n3Buf = new Uint8ClampedArray(valueAndWash.notan3Rgba).buffer;
  const n5Buf = new Uint8ClampedArray(valueAndWash.notan5Rgba).buffer;
  const n3ColorBuf = new Uint8ClampedArray(valueAndWash.notan3ColorRgba).buffer;
  const n5ColorBuf = new Uint8ClampedArray(valueAndWash.notan5ColorRgba).buffer;
  const w1Buf = new Uint8ClampedArray(valueAndWash.wash1ReserveRgba).buffer;
  const w2Buf = new Uint8ClampedArray(valueAndWash.wash2FirstWashRgba).buffer;
  const w3Buf = new Uint8ClampedArray(valueAndWash.wash3MidtoneRgba).buffer;
  const w4Buf = new Uint8ClampedArray(valueAndWash.wash4DarkAccentRgba).buffer;

  return {
    jobId: req.jobId,
    width: req.width,
    height: req.height,
    lutModel,
    workingSourceBuffer: workingCopy,
    limitedPaletteBuffer: limitedBuf,
    gamutWarningBuffer: gamutBuf,
    grayscaleBuffer: grayBuf,
    notan3Buffer: n3Buf,
    notan5Buffer: n5Buf,
    notan3ColorBuffer: n3ColorBuf,
    notan5ColorBuffer: n5ColorBuf,
    wash1Buffer: w1Buf,
    wash2Buffer: w2Buf,
    wash3Buffer: w3Buf,
    wash4Buffer: w4Buf,
    washStages: valueAndWash.washStages,
    gamutSummary,
    dominantSwatches,
  };
}

export function hydrateAnalysisOutputs(res: AnalysisWorkerResponse): HydratedAnalysisOutputs {
  const wrap = (buf: ArrayBuffer) =>
    new ImageData(new Uint8ClampedArray(buf), res.width, res.height);

  return {
    width: res.width,
    height: res.height,
    lutModel: res.lutModel,
    workingSourceData: wrap(res.workingSourceBuffer),
    limitedPaletteData: wrap(res.limitedPaletteBuffer),
    gamutWarningData: wrap(res.gamutWarningBuffer),
    grayscaleData: wrap(res.grayscaleBuffer),
    notan3Data: wrap(res.notan3Buffer),
    notan5Data: wrap(res.notan5Buffer),
    notan3ColorData: wrap(res.notan3ColorBuffer),
    notan5ColorData: wrap(res.notan5ColorBuffer),
    wash1Data: wrap(res.wash1Buffer),
    wash2Data: wrap(res.wash2Buffer),
    wash3Data: wrap(res.wash3Buffer),
    wash4Data: wrap(res.wash4Buffer),
    washStages: res.washStages,
    gamutSummary: res.gamutSummary,
    dominantSwatches: res.dominantSwatches,
  };
}

if (typeof self !== 'undefined' && typeof (self as unknown as Worker).postMessage === 'function') {
  self.onmessage = (e: MessageEvent<AnalysisWorkerRequest>) => {
    const res = runAnalysisPipelineRaw(e.data);
    const transfers: Transferable[] = [
      res.workingSourceBuffer,
      res.limitedPaletteBuffer,
      res.gamutWarningBuffer,
      res.grayscaleBuffer,
      res.notan3Buffer,
      res.notan5Buffer,
      res.notan3ColorBuffer,
      res.notan5ColorBuffer,
      res.wash1Buffer,
      res.wash2Buffer,
      res.wash3Buffer,
      res.wash4Buffer,
    ];
    (self as unknown as Worker).postMessage(res, transfers);
  };
}

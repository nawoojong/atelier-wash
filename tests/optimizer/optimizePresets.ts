import fs from 'fs';
import path from 'path';
import { ModeShaderConfig, WatercolorModeId } from '../../src/types/studio';
import {
  alignGoldenAndActual,
  buildErrorHeatmapRgba,
  evaluateWatercolorQuality,
  fitCenterCropRgba,
} from '../../src/utils/watercolorMetrics';
import {
  OptimizableParamVector,
  runHybridOptimization,
} from '../../src/utils/watercolorOptimizer';
import { evaluateCompositeWithGemini } from './../harness/aiJudge';
import { WatercolorBrowserClient } from './../harness/browserClient';
import { buildFourPanelCompositePng } from './../harness/pngIo';
import { ReportEntry, writeRegressionHtmlReport } from './../harness/reportHtml';

const ALL_MODES: WatercolorModeId[] = [
  'standard',
  'landscape',
  'portrait',
  'botanical',
  'food',
  'urban',
];

const PRESETS_PATH = path.resolve(process.cwd(), 'src/config/mode_presets.json');
const FIXTURES_DIR = path.resolve(process.cwd(), 'tests/fixtures/watercolor');
const INPUTS_DIR = path.join(FIXTURES_DIR, 'inputs');
const GOLDEN_DIR = path.join(FIXTURES_DIR, 'golden');
const REPORT_HTML_PATH = path.resolve(process.cwd(), 'tests/reports/index.html');

function parseArgs() {
  const args = process.argv.slice(2);
  let targetMode: WatercolorModeId = 'standard';
  let aiJudge = false;
  let allowSelfRef = false;
  let coarseCount = 80;
  let fineCount = 120;

  for (const arg of args) {
    if (arg.startsWith('--mode=')) {
      const m = arg.slice('--mode='.length) as WatercolorModeId;
      if (ALL_MODES.includes(m)) targetMode = m;
    } else if (arg === '--ai-judge') {
      aiJudge = true;
    } else if (arg === '--allow-self-ref') {
      allowSelfRef = true;
    } else if (arg.startsWith('--coarse=')) {
      coarseCount = Math.max(8, Number(arg.slice('--coarse='.length)) || 80);
    } else if (arg.startsWith('--fine=')) {
      fineCount = Math.max(8, Number(arg.slice('--fine='.length)) || 120);
    }
  }
  return { targetMode, aiJudge, allowSelfRef, coarseCount, fineCount };
}

function listInputFiles(): string[] {
  if (!fs.existsSync(INPUTS_DIR)) return [];
  return fs
    .readdirSync(INPUTS_DIR)
    .filter((f) => /\.(png|jpe?g|webp)$/i.test(f))
    .sort();
}

function findMatchingGolden(modeDir: string, inputFile: string): string | null {
  const stem = path.parse(inputFile).name;
  for (const candidateStem of [stem, `${stem}_golden`]) {
    for (const ext of ['.png', '.PNG', '.jpg', '.jpeg', '.webp']) {
      const p = path.join(modeDir, `${candidateStem}${ext}`);
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

function pickVector(cfg: Record<string, number>): OptimizableParamVector {
  return {
    smoothRadiusPx: cfg.smoothRadiusPx,
    edgeThreshold: cfg.edgeThreshold,
    anisotropyStrength: cfg.anisotropyStrength,
    warpDisplacementPx: cfg.warpDisplacementPx,
    wetEdgeStrength: cfg.wetEdgeStrength,
    inkLineStrength: cfg.inkLineStrength,
    saturationBoost: cfg.saturationBoost,
  };
}

async function main() {
  const { targetMode, aiJudge, allowSelfRef, coarseCount, fineCount } = parseArgs();
  const inputFiles = listInputFiles();
  if (inputFiles.length === 0) {
    console.error(`[optimize:watercolor] No inputs found in ${INPUTS_DIR}`);
    process.exit(1);
  }

  const modeGoldenDir = path.join(GOLDEN_DIR, targetMode);
  const allPairs = inputFiles.map((fileName) => ({
    fileName,
    inputPath: path.join(INPUTS_DIR, fileName),
    goldenPath: findMatchingGolden(modeGoldenDir, fileName),
  }));

  const goldenPairs = allPairs.filter((p) => p.goldenPath !== null);
  if (goldenPairs.length === 0 && !allowSelfRef) {
    console.warn(
      `[optimize:watercolor] No AI golden reference PNGs found in ${modeGoldenDir}.\n` +
        `Drop sample_02.png / sample_03.png into tests/fixtures/watercolor/golden/${targetMode}/, ` +
        `or pass --allow-self-ref to benchmark against pre-adjusted input.`
    );
    process.exit(1);
  }

  const pairs = goldenPairs.length > 0 ? goldenPairs : allPairs;
  console.log(
    `[optimize:watercolor] Mode="${targetMode}" using ${pairs.length} pair(s): ${pairs
      .map((p) => p.fileName)
      .join(', ')}`
  );

  const presetsJson = JSON.parse(fs.readFileSync(PRESETS_PATH, 'utf8')) as Record<
    WatercolorModeId,
    Record<string, number>
  >;
  const initialVec = pickVector(presetsJson[targetMode]);

  const client = new WatercolorBrowserClient();
  await client.start();

  try {
    const goldenCache = new Map<string, { width: number; height: number; data: Uint8ClampedArray }>();
    for (const pair of pairs) {
      if (pair.goldenPath) {
        goldenCache.set(pair.goldenPath, await client.decodeFile(pair.goldenPath, 1024));
      }
    }

    const evaluateSet = async (
      vec: OptimizableParamVector,
      stage: 'coarse' | 'fine'
    ): Promise<number> => {
      const targetLongSide = stage === 'coarse' ? 512 : 1024;
      let sumLoss = 0;

      for (const pair of pairs) {
        const rendered = await client.renderFile(pair.inputPath, {
          modeId: targetMode,
          modeOverride: vec as Partial<ModeShaderConfig>,
          paletteRemapStrength: 0,
          pigmentLinerEnabled: targetMode === 'urban',
          targetLongSide,
          sourceKey: `opt-${targetLongSide}-${pair.fileName}`,
        });

        const ref = pair.goldenPath
          ? goldenCache.get(pair.goldenPath)!
          : { width: rendered.width, height: rendered.height, data: rendered.adjusted };

        const aligned = alignGoldenAndActual(
          ref.data,
          ref.width,
          ref.height,
          rendered.rendered,
          rendered.width,
          rendered.height,
          targetLongSide
        );

        const res = evaluateWatercolorQuality(
          aligned.golden,
          aligned.actual,
          aligned.width,
          aligned.height,
          targetMode
        );
        sumLoss += res.totalLoss;
      }

      return sumLoss / pairs.length;
    };

    console.log(
      `[optimize:watercolor] Optimizing mode="${targetMode}" (LHS=${coarseCount}, Nelder-Mead=${fineCount})...`
    );

    const optResult = await runHybridOptimization({
      modeId: targetMode,
      initialParams: initialVec,
      coarseCount,
      fineCount,
      evaluateFn: evaluateSet,
      onProgress: (p) => {
        if (p.step % 20 === 0 || p.step === p.totalSteps) {
          console.log(
            `  [${p.phase}] step ${p.step}/${p.totalSteps} · best=${p.bestLoss.toFixed(4)}`
          );
        }
      },
    });

    console.log(
      `[optimize:watercolor] Result for "${targetMode}": ${optResult.initialLoss.toFixed(
        4
      )} -> ${optResult.bestLoss.toFixed(4)} (${optResult.improvementPercent.toFixed(1)}% improvement)`
    );

    if (optResult.bestLoss < optResult.initialLoss) {
      presetsJson[targetMode] = {
        ...presetsJson[targetMode],
        ...optResult.bestParams,
      };
      fs.writeFileSync(PRESETS_PATH, JSON.stringify(presetsJson, null, 2) + '\n', 'utf8');
      console.log(`[optimize:watercolor] Updated ${PRESETS_PATH}`);
    }

    // Generate 4-panel HTML report for optimized mode
    const reportEntries: ReportEntry[] = [];
    for (const pair of pairs) {
      const rendered = await client.renderFile(pair.inputPath, {
        modeId: targetMode,
        modeOverride: optResult.bestParams as Partial<ModeShaderConfig>,
        paletteRemapStrength: 0,
        pigmentLinerEnabled: targetMode === 'urban',
        targetLongSide: 1024,
        sourceKey: `final-${pair.fileName}`,
      });
      const ref = pair.goldenPath
        ? goldenCache.get(pair.goldenPath)!
        : { width: rendered.width, height: rendered.height, data: rendered.adjusted };
      const aligned = alignGoldenAndActual(
        ref.data,
        ref.width,
        ref.height,
        rendered.rendered,
        rendered.width,
        rendered.height,
        1024
      );
      const alignedInput = fitCenterCropRgba(
        rendered.adjusted,
        rendered.width,
        rendered.height,
        aligned.width,
        aligned.height
      );
      const evalRes = evaluateWatercolorQuality(
        aligned.golden,
        aligned.actual,
        aligned.width,
        aligned.height,
        targetMode
      );
      const heatmap = buildErrorHeatmapRgba(
        aligned.golden,
        aligned.actual,
        aligned.width,
        aligned.height
      );
      const composite = buildFourPanelCompositePng({
        width: aligned.width,
        height: aligned.height,
        inputRgba: alignedInput,
        referenceRgba: aligned.golden,
        actualRgba: aligned.actual,
        heatmapRgba: heatmap,
      });

      const aiCritique =
        aiJudge && pair.fileName === pairs[0].fileName
          ? await evaluateCompositeWithGemini({
              compositePngBuffer: composite,
              modeId: targetMode,
              hasGoldenReference: Boolean(pair.goldenPath),
            })
          : null;

      reportEntries.push({
        modeId: targetMode,
        sampleName: pair.fileName,
        hasGoldenReference: Boolean(pair.goldenPath),
        paletteStrength: 0,
        evalResult: evalRes,
        passed: true,
        failureReasons: [],
        compositePngBase64: composite.toString('base64'),
        aiCritique,
      });
    }

    writeRegressionHtmlReport(REPORT_HTML_PATH, reportEntries);
    console.log(`[optimize:watercolor] Report written to ${REPORT_HTML_PATH}`);
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error('[optimize:watercolor] Fatal error:', err);
  process.exit(1);
});

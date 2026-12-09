import fs from 'fs';
import path from 'path';
import { WatercolorModeId } from '../../src/types/studio';
import {
  alignGoldenAndActual,
  buildErrorHeatmapRgba,
  evaluateWatercolorQuality,
  fitCenterCropRgba,
} from '../../src/utils/watercolorMetrics';
import { AiCritiqueResult, evaluateCompositeWithGemini } from './aiJudge';
import { WatercolorBrowserClient } from './browserClient';
import { buildFourPanelCompositePng } from './pngIo';
import { ReportEntry, writeRegressionHtmlReport } from './reportHtml';

const ALL_MODES: WatercolorModeId[] = [
  'standard',
  'landscape',
  'portrait',
  'botanical',
  'food',
  'urban',
];

const FIXTURES_DIR = path.resolve(process.cwd(), 'tests/fixtures/watercolor');
const INPUTS_DIR = path.join(FIXTURES_DIR, 'inputs');
const GOLDEN_DIR = path.join(FIXTURES_DIR, 'golden');
const BASELINE_PATH = path.join(FIXTURES_DIR, 'baseline_scores.json');
const REPORT_HTML_PATH = path.resolve(process.cwd(), 'tests/reports/index.html');

interface BaselineConfig {
  version: number;
  maxRegressionRatio: number;
  guardrails: {
    minMeanDeltaB: number;
    maxDarkP5Lift: number;
  };
  modes: Record<string, Record<string, number>>;
}

function parseCliArgs() {
  const args = process.argv.slice(2);
  let modeFilter: WatercolorModeId | null = null;
  let aiJudge = false;
  let updateBaseline = false;
  let goldenOnly = false;

  for (const arg of args) {
    if (arg.startsWith('--mode=')) {
      const m = arg.slice('--mode='.length) as WatercolorModeId;
      if (ALL_MODES.includes(m)) modeFilter = m;
    } else if (arg === '--ai-judge') {
      aiJudge = true;
    } else if (arg === '--update-baseline') {
      updateBaseline = true;
    } else if (arg === '--golden-only') {
      goldenOnly = true;
    }
  }
  return { modeFilter, aiJudge, updateBaseline, goldenOnly };
}

function listImageFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => /\.(png|jpe?g|webp)$/i.test(name))
    .sort();
}

function findMatchingGolden(modeDir: string, inputFileName: string): string | null {
  const stem = path.parse(inputFileName).name;
  for (const candidateStem of [stem, `${stem}_golden`]) {
    for (const ext of ['.png', '.PNG', '.jpg', '.jpeg', '.webp']) {
      const candidate = path.join(modeDir, `${candidateStem}${ext}`);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return null;
}

async function main() {
  const { modeFilter, aiJudge, updateBaseline, goldenOnly } = parseCliArgs();
  const targetModes = modeFilter ? [modeFilter] : ALL_MODES;

  const inputFiles = listImageFiles(INPUTS_DIR);
  if (inputFiles.length === 0) {
    console.error(`[test:watercolor] No input images found in ${INPUTS_DIR}`);
    process.exit(1);
  }

  const baseline: BaselineConfig = fs.existsSync(BASELINE_PATH)
    ? JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'))
    : {
        version: 1,
        maxRegressionRatio: 0.05,
        guardrails: { minMeanDeltaB: -1.8, maxDarkP5Lift: 0.045 },
        modes: {},
      };

  const client = new WatercolorBrowserClient();
  const entries: ReportEntry[] = [];
  let hasFailures = false;

  console.log(
    `[test:watercolor] Launching headless WebGL2 harness (${targetModes.length} modes × ${inputFiles.length} samples${goldenOnly ? ', golden-only' : ''})...`
  );
  await client.start();

  try {
    for (const modeId of targetModes) {
      const modeGoldenDir = path.join(GOLDEN_DIR, modeId);
      const goldenCache = new Map<string, { width: number; height: number; data: Uint8ClampedArray }>();

      for (const fileName of inputFiles) {
        const inputPath = path.join(INPUTS_DIR, fileName);
        const goldenPath = findMatchingGolden(modeGoldenDir, fileName);
        const hasGoldenReference = Boolean(goldenPath);
        if (goldenOnly && !hasGoldenReference) continue;

        const rendered = await client.renderFile(inputPath, {
          modeId,
          paletteRemapStrength: 0,
          pigmentLinerEnabled: modeId === 'urban',
          targetLongSide: 1024,
          sourceKey: `reg-${fileName}`,
        });

        let refBuf = {
          width: rendered.width,
          height: rendered.height,
          data: rendered.adjusted,
        };

        if (goldenPath) {
          let cached = goldenCache.get(goldenPath);
          if (!cached) {
            cached = await client.decodeFile(goldenPath, 1024);
            goldenCache.set(goldenPath, cached);
          }
          refBuf = cached;
        }

        const aligned = alignGoldenAndActual(
          refBuf.data,
          refBuf.width,
          refBuf.height,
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

        const evalResult = evaluateWatercolorQuality(
          aligned.golden,
          aligned.actual,
          aligned.width,
          aligned.height,
          modeId
        );
        const heatmap = buildErrorHeatmapRgba(
          aligned.golden,
          aligned.actual,
          aligned.width,
          aligned.height
        );

        const compositePng = buildFourPanelCompositePng({
          width: aligned.width,
          height: aligned.height,
          inputRgba: alignedInput,
          referenceRgba: aligned.golden,
          actualRgba: aligned.actual,
          heatmapRgba: heatmap,
        });

        const baselineKey = `${fileName}:p0`;
        const prevScore = baseline.modes[modeId]?.[baselineKey];
        const deltaPercent =
          prevScore !== undefined && prevScore > 1e-6
            ? ((evalResult.totalLoss - prevScore) / prevScore) * 100
            : undefined;

        const failureReasons: string[] = [];
        if (
          prevScore !== undefined &&
          evalResult.totalLoss > prevScore * (1 + baseline.maxRegressionRatio)
        ) {
          failureReasons.push(
            `회귀 임계 초과: ${evalResult.totalLoss.toFixed(4)} > 기준 ${prevScore.toFixed(4)} (+${(
              baseline.maxRegressionRatio * 100
            ).toFixed(0)}%)`
          );
        }

        const minDeltaB = baseline.guardrails?.minMeanDeltaB ?? -1.8;
        if (evalResult.diagnostics.meanDeltaB < minDeltaB) {
          failureReasons.push(
            `블루 캐스트 가드레일 위반: Δb* = ${evalResult.diagnostics.meanDeltaB.toFixed(2)} (< ${minDeltaB})`
          );
        }

        const maxDarkLift = baseline.guardrails?.maxDarkP5Lift ?? 0.045;
        if (evalResult.diagnostics.darkP5Lift > maxDarkLift) {
          failureReasons.push(
            `암부 들뜸 가드레일 위반: P5 Lift = +${evalResult.diagnostics.darkP5Lift.toFixed(3)} (> ${maxDarkLift})`
          );
        }

        const passed = failureReasons.length === 0;
        if (!passed) hasFailures = true;

        let aiCritique: AiCritiqueResult | null = null;
        if (aiJudge && fileName === inputFiles[0]) {
          aiCritique = await evaluateCompositeWithGemini({
            compositePngBuffer: compositePng,
            modeId,
            hasGoldenReference,
          });
        }

        entries.push({
          modeId,
          sampleName: fileName,
          hasGoldenReference,
          paletteStrength: 0,
          evalResult,
          baselineLoss: prevScore,
          deltaPercent,
          passed,
          failureReasons,
          compositePngBase64: compositePng.toString('base64'),
          aiCritique,
        });

        if (updateBaseline || prevScore === undefined) {
          if (!baseline.modes[modeId]) baseline.modes[modeId] = {};
          baseline.modes[modeId][baselineKey] = Number(evalResult.totalLoss.toFixed(5));
        }

        console.log(
          `  [${passed ? 'PASS' : 'FAIL'}] ${modeId}/${fileName} · loss=${evalResult.totalLoss.toFixed(
            4
          )} · ΔE00=${evalResult.diagnostics.blockDeltaE00.toFixed(2)} · Δb*=${evalResult.diagnostics.meanDeltaB.toFixed(
            2
          )} · P5Lift=+${evalResult.diagnostics.darkP5Lift.toFixed(3)}`
        );
      }
    }

    // Palette-58% Classic-12 color-cast sanity check on sample_01
    const sample1 = path.join(INPUTS_DIR, inputFiles[0]);
    const palRendered = await client.renderFile(sample1, {
      modeId: 'standard',
      paletteRemapStrength: 58,
      pigmentLinerEnabled: false,
      targetLongSide: 1024,
      sourceKey: `reg-pal58-${inputFiles[0]}`,
    });
    const palEval = evaluateWatercolorQuality(
      palRendered.adjusted,
      palRendered.rendered,
      palRendered.width,
      palRendered.height,
      'standard'
    );
    const palHeatmap = buildErrorHeatmapRgba(
      palRendered.adjusted,
      palRendered.rendered,
      palRendered.width,
      palRendered.height
    );
    const palComposite = buildFourPanelCompositePng({
      width: palRendered.width,
      height: palRendered.height,
      inputRgba: palRendered.adjusted,
      referenceRgba: palRendered.adjusted,
      actualRgba: palRendered.rendered,
      heatmapRgba: palHeatmap,
    });
    const palFailures: string[] = [];
    if (palEval.diagnostics.meanDeltaB < (baseline.guardrails?.minMeanDeltaB ?? -1.8)) {
      palFailures.push(
        `Classic-12 (58%) 블루 캐스트 감지: Δb* = ${palEval.diagnostics.meanDeltaB.toFixed(2)}`
      );
      hasFailures = true;
    }
    entries.push({
      modeId: 'standard',
      sampleName: `${inputFiles[0]} (Classic-12 58% 팔레트)`,
      hasGoldenReference: false,
      paletteStrength: 58,
      evalResult: palEval,
      passed: palFailures.length === 0,
      failureReasons: palFailures,
      compositePngBase64: palComposite.toString('base64'),
    });

    writeRegressionHtmlReport(REPORT_HTML_PATH, entries);
    console.log(`[test:watercolor] 4-panel HTML report written to ${REPORT_HTML_PATH}`);

    if (updateBaseline || Object.keys(baseline.modes).length > 0) {
      fs.writeFileSync(BASELINE_PATH, JSON.stringify(baseline, null, 2) + '\n', 'utf8');
    }
  } finally {
    await client.close();
  }

  if (hasFailures) {
    console.error('[test:watercolor] Regression / guardrail check FAILED.');
    process.exit(1);
  }
  console.log('[test:watercolor] All checks PASSED.');
}

main().catch((err) => {
  console.error('[test:watercolor] Fatal error:', err);
  process.exit(1);
});

import fs from 'fs';
import path from 'path';
import { WatercolorModeId } from '../../src/types/studio';
import { WatercolorEvalResult } from '../../src/utils/watercolorMetrics';
import { AiCritiqueResult } from './aiJudge';

export interface ReportEntry {
  modeId: WatercolorModeId;
  sampleName: string;
  hasGoldenReference: boolean;
  paletteStrength: number;
  evalResult: WatercolorEvalResult;
  baselineLoss?: number;
  deltaPercent?: number;
  passed: boolean;
  failureReasons: string[];
  compositePngBase64: string;
  aiCritique?: AiCritiqueResult | null;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function writeRegressionHtmlReport(
  outputHtmlPath: string,
  entries: ReportEntry[],
  generatedAt = new Date().toISOString()
): void {
  fs.mkdirSync(path.dirname(outputHtmlPath), { recursive: true });

  const passCount = entries.filter((e) => e.passed).length;
  const failCount = entries.length - passCount;

  const cardsHtml = entries
    .map((entry) => {
      const { evalResult, diagnostics } = {
        evalResult: entry.evalResult,
        diagnostics: entry.evalResult.diagnostics,
      };
      const statusBadge = entry.passed
        ? '<span class="badge pass">PASS</span>'
        : '<span class="badge fail">FAIL</span>';
      const refBadge = entry.hasGoldenReference
        ? '<span class="badge ref">Golden 비교</span>'
        : '<span class="badge self">자가 가드레일 점검 (Golden 미등록)</span>';
      const aiHtml = entry.aiCritique
        ? `
          <div class="ai-box">
            <strong>Gemini Vision 시각 비평 (점수 ${entry.aiCritique.overallScore.toFixed(1)}/10 · 붓터치 ${entry.aiCritique.brushworkNaturalness.toFixed(1)}/10)</strong>
            <div>블루 캐스트 위험: <code>${escapeHtml(entry.aiCritique.blueCastRisk)}</code> · 암부 들뜸 위험: <code>${escapeHtml(entry.aiCritique.darkLiftRisk)}</code></div>
            <p>${escapeHtml(entry.aiCritique.summaryKo)}</p>
            <p class="hint">권장 조정: ${escapeHtml(entry.aiCritique.suggestedAdjustmentKo)}</p>
          </div>
        `
        : '';

      const failuresHtml =
        entry.failureReasons.length > 0
          ? `<div class="fail-box">${entry.failureReasons.map(escapeHtml).join('<br/>')}</div>`
          : '';

      return `
        <section class="card">
          <header class="card-head">
            <div>
              <h2>${escapeHtml(entry.modeId)} · ${escapeHtml(entry.sampleName)}</h2>
              <div class="meta">팔레트 매핑 ${entry.paletteStrength}% ${refBadge}</div>
            </div>
            <div class="right">
              <span class="loss">Total Loss ${evalResult.totalLoss.toFixed(4)}</span>
              ${statusBadge}
            </div>
          </header>
          <div class="strip-wrap">
            <img src="data:image/png;base64,${entry.compositePngBase64}" alt="4-panel comparison" />
            <div class="strip-labels">
              <span>1. 원본 (전처리)</span>
              <span>${entry.hasGoldenReference ? '2. AI 정답지' : '2. 비교 기준'}</span>
              <span>3. 현재 WebGL2 엔진</span>
              <span>4. 오차 히트맵</span>
            </div>
          </div>
          <table>
            <thead>
              <tr>
                <th>L_color</th>
                <th>블록 ΔE00</th>
                <th>Δb* (블루 편향)</th>
                <th>L_struct</th>
                <th>MS-SSIM</th>
                <th>L_edge</th>
                <th>DoG F1</th>
                <th>L_tone</th>
                <th>암부 P5 Lift</th>
                <th>기준선 대비</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>${evalResult.colorLoss.toFixed(3)}</td>
                <td>${diagnostics.blockDeltaE00.toFixed(2)}</td>
                <td>${diagnostics.meanDeltaB >= 0 ? '+' : ''}${diagnostics.meanDeltaB.toFixed(2)}</td>
                <td>${evalResult.structLoss.toFixed(3)}</td>
                <td>${diagnostics.msSsim.toFixed(3)}</td>
                <td>${evalResult.edgeLoss.toFixed(3)}</td>
                <td>${diagnostics.edgeF1.toFixed(3)}</td>
                <td>${evalResult.toneLoss.toFixed(3)}</td>
                <td>+${diagnostics.darkP5Lift.toFixed(3)}</td>
                <td>${entry.deltaPercent !== undefined ? `${entry.deltaPercent >= 0 ? '+' : ''}${entry.deltaPercent.toFixed(1)}%` : '신규 기준'}</td>
              </tr>
            </tbody>
          </table>
          ${failuresHtml}
          ${aiHtml}
        </section>
      `;
    })
    .join('\n');

  const html = `<!doctype html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <title>Atelier Wash — 수채화 엔진 회귀 테스트 리포트</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 24px; }
    .container { max-width: 1280px; margin: 0 auto; }
    h1 { font-size: 20px; margin: 0 0 6px; }
    .summary { color: #475569; font-size: 13px; margin-bottom: 20px; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; margin-bottom: 20px; }
    .card-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 12px; }
    .card-head h2 { font-size: 15px; margin: 0; }
    .meta { font-size: 12px; color: #64748b; margin-top: 4px; }
    .right { display: flex; align-items: center; gap: 10px; }
    .loss { font-family: ui-monospace, monospace; font-weight: 700; font-size: 14px; }
    .badge { padding: 3px 8px; border-radius: 6px; font-size: 11px; font-weight: 700; }
    .badge.pass { background: #dcfce7; color: #166534; }
    .badge.fail { background: #fee2e2; color: #991b1b; }
    .badge.ref { background: #dbeafe; color: #1e40af; }
    .badge.self { background: #f1f5f9; color: #475569; }
    .strip-wrap img { width: 100%; border-radius: 8px; display: block; border: 1px solid #e2e8f0; }
    .strip-labels { display: grid; grid-template-columns: repeat(4, 1fr); text-align: center; font-size: 11px; color: #475569; margin-top: 6px; font-weight: 600; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 12px; font-variant-numeric: tabular-nums; }
    th, td { border: 1px solid #e2e8f0; padding: 6px 8px; text-align: right; }
    th { background: #f8fafc; font-weight: 600; color: #334155; }
    .fail-box { margin-top: 10px; padding: 10px; border-radius: 8px; background: #fef2f2; color: #991b1b; font-size: 12px; }
    .ai-box { margin-top: 10px; padding: 12px; border-radius: 8px; background: #eff6ff; border: 1px solid #bfdbfe; font-size: 12px; }
    .ai-box p { margin: 6px 0 0; }
    .ai-box .hint { color: #1e40af; font-weight: 600; }
  </style>
</head>
<body>
  <div class="container">
    <h1>Atelier Wash 수채화 엔진 품질 · 회귀 비교 리포트</h1>
    <div class="summary">
      생성 시각: ${escapeHtml(generatedAt)} · 총 ${entries.length}건 · PASS ${passCount} · FAIL ${failCount}
    </div>
    ${cardsHtml}
  </div>
</body>
</html>
`;

  fs.writeFileSync(outputHtmlPath, html, 'utf8');
}

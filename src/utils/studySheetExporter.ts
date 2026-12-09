import {
  GridOverlayMode,
  Pigment,
  PinnedColorSample,
} from '../types/studio';
import { HydratedAnalysisOutputs } from '../workers/analysis.worker';

export interface StudySheetOptions {
  outputs: HydratedAnalysisOutputs;
  activePigments: Pigment[];
  activePaletteLabel: string;
  pinnedSamples: PinnedColorSample[];
  paperWidthCm: number;
  paperHeightCm: number;
  cmGridStepCm: 1 | 2 | 5;
  gridMode: GridOverlayMode;
  includeGrid: boolean;
}

function drawGridOnCtx(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  options: Pick<StudySheetOptions, 'gridMode' | 'includeGrid' | 'paperWidthCm' | 'paperHeightCm' | 'cmGridStepCm'>
) {
  if (!options.includeGrid || options.gridMode === 'none') return;
  ctx.save();
  ctx.strokeStyle = 'rgba(17, 24, 39, 0.42)';
  ctx.lineWidth = Math.max(1, Math.round(w / 620));

  if (options.gridMode === 'thirds') {
    [1 / 3, 2 / 3].forEach((r) => {
      ctx.beginPath();
      ctx.moveTo(w * r, 0);
      ctx.lineTo(w * r, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, h * r);
      ctx.lineTo(w, h * r);
      ctx.stroke();
    });
  } else if (options.gridMode === 'golden') {
    [0.382, 0.618].forEach((r) => {
      ctx.beginPath();
      ctx.moveTo(w * r, 0);
      ctx.lineTo(w * r, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, h * r);
      ctx.lineTo(w, h * r);
      ctx.stroke();
    });
  } else if (options.gridMode === 'grid3' || options.gridMode === 'grid4') {
    const divs = options.gridMode === 'grid3' ? 3 : 4;
    for (let i = 1; i < divs; i++) {
      ctx.beginPath();
      ctx.moveTo((w * i) / divs, 0);
      ctx.lineTo((w * i) / divs, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, (h * i) / divs);
      ctx.lineTo(w, (h * i) / divs);
      ctx.stroke();
    }
  } else if (options.gridMode === 'cm') {
    const wCm = Math.max(5, options.paperWidthCm);
    const hCm = Math.max(5, options.paperHeightCm);
    const stepCm = options.cmGridStepCm;
    for (let x = stepCm; x < wCm; x += stepCm) {
      const px = (x / wCm) * w;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
      ctx.stroke();
    }
    for (let y = stepCm; y < hCm; y += stepCm) {
      const py = (y / hCm) * h;
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(w, py);
      ctx.stroke();
    }
  }

  ctx.restore();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (ctx.measureText(word).width > maxWidth) {
        let chunk = '';
        for (const ch of word) {
          if (ctx.measureText(chunk + ch).width <= maxWidth) {
            chunk += ch;
          } else {
            if (chunk) lines.push(chunk);
            chunk = ch;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

export function downloadImageDataPng(
  data: ImageData,
  filename: string,
  gridOpts?: Pick<StudySheetOptions, 'gridMode' | 'includeGrid' | 'paperWidthCm' | 'paperHeightCm' | 'cmGridStepCm'>
) {
  const canvas = document.createElement('canvas');
  canvas.width = data.width;
  canvas.height = data.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.putImageData(data, 0, 0);
  if (gridOpts) {
    drawGridOnCtx(ctx, data.width, data.height, gridOpts);
  }
  const link = document.createElement('a');
  link.download = filename;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

/**
 * Synthesize high-resolution single-page Study Sheet PNG (§3.4):
 * [Limited Palette Simulation] + [5-Step Grayscale Value Thumbnail + Rubylith Reserve Thumbnail]
 * + [Active Pigment List] + [Pinned & Dominant Swatch Mixing Recipe Cards]
 */
export function exportStudySheetPng(options: StudySheetOptions) {
  const { outputs, activePigments, activePaletteLabel, pinnedSamples } = options;
  const mainImg = outputs.limitedPaletteData;

  const pad = 40;
  const contentW = Math.max(920, Math.min(1160, mainImg.width));
  const mainW = Math.min(contentW, mainImg.width);
  const mainH = Math.round((mainImg.height / mainImg.width) * mainW);
  const mainX = pad + Math.round((contentW - mainW) / 2);

  const thumbGap = 20;
  const thumbW = Math.round((contentW - thumbGap) / 2);
  const thumbH = Math.round((mainImg.height / mainImg.width) * thumbW);

  // Active pigment chips layout
  const pigmentRows = Math.ceil(activePigments.length / 4);
  const pigmentStripH = pigmentRows * 34 + 34;

  // Combine user pinned colors + extracted dominant swatches (up to 6 total)
  const recipesToShow = [
    ...pinnedSamples.map((p) => ({
      badge: `핀 #${p.index}`,
      recipe: p.recipe,
    })),
    ...outputs.dominantSwatches.map((sw, idx) => ({
      badge: `주요색 ${idx + 1} (${sw.coveragePercent}%)`,
      recipe: sw,
    })),
  ].slice(0, 6);

  const colGap = 16;
  const colW = Math.floor((contentW - colGap) / 2);
  const cardPad = 14;
  const swatchSize = 46;
  const maxTextW = colW - cardPad * 2 - swatchSize - 14;

  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) return;

  const preparedCards = recipesToShow.map(({ badge, recipe }) => {
    const mixLabel =
      recipe.ingredients.length > 0
        ? recipe.ingredients
            .map((ing) => `${ing.pigment.nameKo}(${ing.pigment.code}) ${ing.ratioPercent}%`)
            .join(' + ')
        : '종이 여백 (칠하지 않음)';
    const subLabel = `${badge} · ${recipe.dilutionLabelKo} · 명도 ${recipe.munsellValue}/9 · 일치율 ${recipe.matchPercent}%`;

    mctx.font = 'bold 13px sans-serif';
    const titleLines = wrapTextLines(mctx, mixLabel, maxTextW);
    mctx.font = '11.5px sans-serif';
    const subLines = wrapTextLines(mctx, subLabel, maxTextW);

    const textH = titleLines.length * 18 + 4 + subLines.length * 16;
    const cardH = Math.max(swatchSize + cardPad * 2, textH + cardPad * 2);

    return { recipe, titleLines, subLines, cardH };
  });

  const rowCount = Math.ceil(preparedCards.length / 2);
  const rowHeights: number[] = [];
  for (let r = 0; r < rowCount; r++) {
    const l = preparedCards[r * 2];
    const ri = preparedCards[r * 2 + 1];
    rowHeights.push(Math.max(l?.cardH ?? 0, ri?.cardH ?? 0));
  }
  const rowGap = 14;
  const recipesTotalH =
    rowHeights.reduce((acc, h) => acc + h, 0) + Math.max(0, rowCount - 1) * rowGap;

  const headerH = 68;
  const mainY = pad + headerH;
  const thumbsY = mainY + mainH + 34;
  const pigmentsY = thumbsY + thumbH + 32;
  const recipesTitleY = pigmentsY + pigmentStripH + 22;
  const recipesStartY = recipesTitleY + 16;

  const boardW = contentW + pad * 2;
  const boardH = recipesStartY + recipesTotalH + pad;

  const board = document.createElement('canvas');
  board.width = boardW;
  board.height = boardH;
  const ctx = board.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#FAFAFA';
  ctx.fillRect(0, 0, boardW, boardH);

  // Header
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText('Atelier Wash — 수채화 작화 레퍼런스 시트', pad, pad + 26);
  ctx.fillStyle = '#52525B';
  ctx.font = '13.5px sans-serif';
  ctx.fillText(
    `적용 팔레트: ${activePaletteLabel} (${activePigments.length}색) · 화지 비율 ${options.paperWidthCm.toFixed(1)}×${options.paperHeightCm.toFixed(1)}cm · 색역 일치율 ${outputs.gamutSummary.inGamutPercent}%`,
    pad,
    pad + 50
  );

  // Main Limited Palette simulation
  const tmpMain = document.createElement('canvas');
  tmpMain.width = mainImg.width;
  tmpMain.height = mainImg.height;
  tmpMain.getContext('2d')?.putImageData(mainImg, 0, 0);
  ctx.drawImage(tmpMain, mainX, mainY, mainW, mainH);
  ctx.strokeStyle = '#D4D4D8';
  ctx.strokeRect(mainX, mainY, mainW, mainH);

  ctx.save();
  ctx.translate(mainX, mainY);
  drawGridOnCtx(ctx, mainW, mainH, options);
  ctx.restore();

  // Draw pinned markers onto study sheet if present
  for (const pin of pinnedSamples) {
    const px = mainX + pin.normX * mainW;
    const py = mainY + pin.normY * mainH;
    ctx.save();
    ctx.beginPath();
    ctx.arc(px, py, 11, 0, Math.PI * 2);
    ctx.fillStyle = '#1D4ED8';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(pin.index), px, py + 0.5);
    ctx.restore();
  }

  // Sub-thumbnails: 5-step Value Map & Rubylith Paper Reserve
  const drawThumb = (imgData: ImageData, x: number, label: string) => {
    const c = document.createElement('canvas');
    c.width = imgData.width;
    c.height = imgData.height;
    c.getContext('2d')?.putImageData(imgData, 0, 0);
    ctx.drawImage(c, x, thumbsY, thumbW, thumbH);
    ctx.strokeStyle = '#E4E4E7';
    ctx.strokeRect(x, thumbsY, thumbW, thumbH);
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(label, x, thumbsY - 8);
  };

  drawThumb(outputs.notan5Data, pad, '5단계 명암 계조 (Notan Value Map)');
  drawThumb(outputs.wash1Data, pad + thumbW + thumbGap, '1단계 종이 여백 보존 마스크 (Rubylith)');

  // Active Pigment Swatch Table
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText(`사용 물감 목록 (${activePigments.length}색)`, pad, pigmentsY);

  const chipW = Math.floor((contentW - 3 * 12) / 4);
  activePigments.forEach((p, idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const x = pad + col * (chipW + 12);
    const y = pigmentsY + 14 + row * 34;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x, y, chipW, 28);
    ctx.strokeStyle = '#E4E4E7';
    ctx.strokeRect(x, y, chipW, 28);

    ctx.fillStyle = p.hex;
    ctx.fillRect(x + 6, y + 6, 16, 16);
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.strokeRect(x + 6, y + 6, 16, 16);

    ctx.fillStyle = '#111827';
    ctx.font = '12px sans-serif';
    ctx.fillText(`${p.nameKo} (${p.code})`, x + 28, y + 18);
  });

  // Swatch Recipes Grid
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText('핵심 색상 조색 비율표 (최대 3색 · 물 농도 포함)', pad, recipesTitleY);

  let currY = recipesStartY;
  for (let r = 0; r < rowCount; r++) {
    const rowH = rowHeights[r];
    for (let col = 0; col < 2; col++) {
      const card = preparedCards[r * 2 + col];
      if (!card) continue;

      const cx = pad + col * (colW + colGap);
      const cy = currY;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(cx, cy, colW, rowH);
      ctx.strokeStyle = '#E4E4E7';
      ctx.strokeRect(cx, cy, colW, rowH);

      // Split Target vs Achieved swatch
      const sx = cx + cardPad;
      const sy = cy + cardPad;
      ctx.fillStyle = card.recipe.targetHex;
      ctx.fillRect(sx, sy, swatchSize / 2, swatchSize);
      ctx.fillStyle = card.recipe.achievedHex;
      ctx.fillRect(sx + swatchSize / 2, sy, swatchSize / 2, swatchSize);
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.strokeRect(sx, sy, swatchSize, swatchSize);

      const tx = sx + swatchSize + 14;
      let ty = sy + 14;
      ctx.fillStyle = '#111827';
      ctx.font = 'bold 13px sans-serif';
      for (const line of card.titleLines) {
        ctx.fillText(line, tx, ty);
        ty += 18;
      }
      ty += 2;
      ctx.fillStyle = '#52525B';
      ctx.font = '11.5px sans-serif';
      for (const line of card.subLines) {
        ctx.fillText(line, tx, ty);
        ty += 16;
      }
    }
    currY += rowH + rowGap;
  }

  const link = document.createElement('a');
  link.download = `atelier-wash-study-sheet-${activePigments.length}colors.png`;
  link.href = board.toDataURL('image/png');
  link.click();
}

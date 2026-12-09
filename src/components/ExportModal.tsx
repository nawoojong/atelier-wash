import React, { useState } from 'react';
import { Download, FileImage, LayoutGrid, X } from 'lucide-react';
import { GridOverlayMode, WatercolorSettings } from '../types/studio';
import { PipelineOutputs } from '../utils/watercolorEngine';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  outputs: PipelineOutputs | null;
  settings: WatercolorSettings;
  gridMode: GridOverlayMode;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  outputs,
  settings,
  gridMode,
}) => {
  const [includeGrid, setIncludeGrid] = useState(true);

  if (!isOpen || !outputs) return null;

  const drawGridOnCtx = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    if (!includeGrid || gridMode === 'none') return;
    ctx.save();
    ctx.strokeStyle = 'rgba(17, 24, 39, 0.45)';
    ctx.lineWidth = Math.max(1, Math.round(w / 600));

    if (gridMode === 'thirds') {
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
    } else if (gridMode === 'golden') {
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
    } else if (gridMode === 'grid3' || gridMode === 'grid4') {
      const divs = gridMode === 'grid3' ? 3 : 4;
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
    } else if (gridMode === 'cm') {
      const wCm = Math.max(5, settings.paperWidthCm);
      const hCm = Math.max(5, settings.paperHeightCm);
      const stepCm = settings.cmGridStepCm;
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
  };

  const downloadImageData = (data: ImageData, filename: string, withGrid = true) => {
    const canvas = document.createElement('canvas');
    canvas.width = data.width;
    canvas.height = data.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.putImageData(data, 0, 0);
    if (withGrid) {
      drawGridOnCtx(ctx, data.width, data.height);
    }
    const link = document.createElement('a');
    link.download = filename;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const wrapTextLines = (
    ctx: CanvasRenderingContext2D,
    text: string,
    maxWidth: number
  ): string[] => {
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
  };

  const downloadReferenceBoard = () => {
    const wc = outputs.watercolorData;
    const pad = 40;
    const mainW = wc.width;
    const mainH = wc.height;
    const contentW = Math.max(840, mainW);
    const mainX = pad + Math.round((contentW - mainW) / 2);

    const subGap = 20;
    const subW = Math.round((contentW - subGap) / 2);
    const subH = Math.round((mainH / mainW) * subW);

    const swatches = outputs.dominantSwatches.slice(0, 6);
    const colGap = 16;
    const colW = Math.floor((contentW - colGap) / 2);
    const cardPad = 14;
    const swatchBoxSize = 44;
    const maxTextW = colW - cardPad * 2 - swatchBoxSize - 14;

    const measureCanvas = document.createElement('canvas');
    const mctx = measureCanvas.getContext('2d');
    if (!mctx) return;

    const preparedCards = swatches.map((sw) => {
      const mixLabel =
        sw.ingredients.length > 0
          ? sw.ingredients.map((ing) => `${ing.pigment.nameKo} ${ing.ratioPercent}%`).join(' + ')
          : '종이 흰 여백 유지';
      const gamutTag = sw.isOutOfGamut ? ' · 색역 대체' : '';
      const subLabel = `${sw.dilutionStage} · ${sw.paperWetness}${gamutTag}`;

      mctx.font = 'bold 13px sans-serif';
      const titleLines = wrapTextLines(mctx, mixLabel, maxTextW);
      mctx.font = '12px sans-serif';
      const subLines = wrapTextLines(mctx, subLabel, maxTextW);

      const textHeight = titleLines.length * 18 + 4 + subLines.length * 16;
      const cardHeight = Math.max(swatchBoxSize + cardPad * 2, textHeight + cardPad * 2);

      return { sw, titleLines, subLines, cardHeight };
    });

    // Group into 2-column rows and compute dynamic height per row
    const rowCount = Math.ceil(preparedCards.length / 2);
    const rowHeights: number[] = [];
    for (let r = 0; r < rowCount; r++) {
      const left = preparedCards[r * 2];
      const right = preparedCards[r * 2 + 1];
      rowHeights.push(Math.max(left?.cardHeight ?? 0, right?.cardHeight ?? 0));
    }

    const rowGap = 14;
    const recipesTotalH =
      rowHeights.reduce((sum, h) => sum + h, 0) + Math.max(0, rowCount - 1) * rowGap;

    const headerH = 68;
    const mainY = pad + headerH;
    const subY = mainY + mainH + 34;
    const swatchTitleY = subY + subH + 40;
    const recipesStartY = swatchTitleY + 18;

    const boardW = contentW + pad * 2;
    const boardH = recipesStartY + recipesTotalH + pad;

    const board = document.createElement('canvas');
    board.width = boardW;
    board.height = boardH;
    const ctx = board.getContext('2d');
    if (!ctx) return;

    // Background
    ctx.fillStyle = '#FAFAFA';
    ctx.fillRect(0, 0, boardW, boardH);

    // Header
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText('Atelier Wash — 페인팅 레퍼런스 보드', pad, pad + 26);
    ctx.fillStyle = '#52525B';
    ctx.font = '14px sans-serif';
    ctx.fillText(
      `화지 규격: ${settings.paperWidthCm.toFixed(1)} × ${settings.paperHeightCm.toFixed(1)} cm · ${outputs.sizeMetrics.simplificationLabelKo}`,
      pad,
      pad + 50
    );

    // Main watercolor image + properly aligned grid translated to (mainX, mainY)
    const tmpMain = document.createElement('canvas');
    tmpMain.width = mainW;
    tmpMain.height = mainH;
    tmpMain.getContext('2d')?.putImageData(wc, 0, 0);
    ctx.drawImage(tmpMain, mainX, mainY);
    ctx.strokeStyle = '#D4D4D8';
    ctx.strokeRect(mainX, mainY, mainW, mainH);

    ctx.save();
    ctx.translate(mainX, mainY);
    drawGridOnCtx(ctx, mainW, mainH);
    ctx.restore();

    // Value Map & Sketch side-by-side
    const drawThumb = (imgData: ImageData, x: number, label: string) => {
      const c = document.createElement('canvas');
      c.width = imgData.width;
      c.height = imgData.height;
      c.getContext('2d')?.putImageData(imgData, 0, 0);
      ctx.drawImage(c, x, subY, subW, subH);
      ctx.strokeStyle = '#E4E4E7';
      ctx.strokeRect(x, subY, subW, subH);
      ctx.fillStyle = '#111827';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText(label, x, subY - 8);
    };

    drawThumb(outputs.valueData, pad, `명암 밸류 맵 (${settings.valueSteps}단계)`);
    drawThumb(outputs.sketchData, pad + subW + subGap, '밑그림 윤곽선');

    // Dominant Swatches & Mixing Guide
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText('주요 색채 조색 레시피 (보유 팔레트 기준)', pad, swatchTitleY);

    let currentY = recipesStartY;
    for (let r = 0; r < rowCount; r++) {
      const rowH = rowHeights[r];
      for (let col = 0; col < 2; col++) {
        const card = preparedCards[r * 2 + col];
        if (!card) continue;

        const cx = pad + col * (colW + colGap);
        const cy = currentY;

        // Crisp card background & hairline border
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(cx, cy, colW, rowH);
        ctx.strokeStyle = '#E4E4E7';
        ctx.strokeRect(cx, cy, colW, rowH);

        // Swatch box
        const sx = cx + cardPad;
        const sy = cy + cardPad;
        ctx.fillStyle = card.sw.achievedHex;
        ctx.fillRect(sx, sy, swatchBoxSize, swatchBoxSize);
        ctx.strokeStyle = 'rgba(0,0,0,0.15)';
        ctx.strokeRect(sx, sy, swatchBoxSize, swatchBoxSize);

        // Wrapped title lines
        const tx = sx + swatchBoxSize + 14;
        let ty = sy + 14;
        ctx.fillStyle = '#111827';
        ctx.font = 'bold 13px sans-serif';
        for (const line of card.titleLines) {
          ctx.fillText(line, tx, ty);
          ty += 18;
        }

        // Wrapped dilution / hex subtitle lines
        ty += 2;
        ctx.fillStyle = '#52525B';
        ctx.font = '12px sans-serif';
        for (const line of card.subLines) {
          ctx.fillText(line, tx, ty);
          ty += 16;
        }
      }
      currentY += rowH + rowGap;
    }

    const link = document.createElement('a');
    link.download = `atelier-wash-board-${settings.paperWidthCm}x${settings.paperHeightCm}cm.png`;
    link.href = board.toDataURL('image/png');
    link.click();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="레퍼런스 이미지 내보내기"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3.5">
          <span className="text-sm font-semibold text-zinc-900">레퍼런스 이미지 저장</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col gap-3 p-5">
          <label className="flex items-center justify-between rounded-xl border border-zinc-200 bg-[#F4F5F7] px-3.5 py-2.5 text-xs">
            <span className="font-medium text-zinc-800">현재 구도/cm 격자 포함해 저장</span>
            <input
              type="checkbox"
              checked={includeGrid}
              onChange={(e) => setIncludeGrid(e.target.checked)}
              className="h-4 w-4 accent-[#1D4ED8]"
            />
          </label>

          <button
            type="button"
            onClick={downloadReferenceBoard}
            className="flex items-center justify-between rounded-xl bg-[#1D4ED8] px-4 py-3 text-left text-white transition-colors hover:bg-[#1E40AF]"
          >
            <div className="flex items-center gap-3">
              <LayoutGrid className="h-5 w-5 shrink-0" />
              <div>
                <p className="text-xs font-semibold">종합 페인팅 레퍼런스 보드 (추천)</p>
                <p className="text-[11px] text-blue-100">
                  수채화 + 명암 맵 + 밑그림 + 조색 비율표 한 장으로 저장
                </p>
              </div>
            </div>
            <Download className="h-4 w-4 shrink-0" />
          </button>

          <div className="grid grid-cols-1 gap-2 pt-1">
            <button
              type="button"
              onClick={() => downloadImageData(outputs.watercolorData, 'watercolor-reference.png')}
              className="flex items-center justify-between rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
            >
              <span className="flex items-center gap-2">
                <FileImage className="h-4 w-4 text-zinc-500" />
                {settings.pigmentLiner.enabled
                  ? '수채화 + 피그먼트 라이너 완성본 저장'
                  : '수채화 변환 이미지만 저장'}
              </span>
              <Download className="h-4 w-4 text-zinc-400" />
            </button>

            <button
              type="button"
              onClick={() => downloadImageData(outputs.valueData, 'tonal-value-map.png')}
              className="flex items-center justify-between rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
            >
              <span className="flex items-center gap-2">
                <FileImage className="h-4 w-4 text-zinc-500" />
                명암 밸류 맵 ({settings.valueSteps}단계) 저장
              </span>
              <Download className="h-4 w-4 text-zinc-400" />
            </button>

            <button
              type="button"
              onClick={() => downloadImageData(outputs.sketchData, 'sketch-underdrawing.png')}
              className="flex items-center justify-between rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
            >
              <span className="flex items-center gap-2">
                <FileImage className="h-4 w-4 text-zinc-500" />
                밑그림 윤곽선 저장
              </span>
              <Download className="h-4 w-4 text-zinc-400" />
            </button>

            {settings.pigmentLiner.enabled && outputs.linerSheetData && (
              <button
                type="button"
                onClick={() =>
                  downloadImageData(outputs.linerSheetData!, 'pigment-liner-sheet.png')
                }
                className="flex items-center justify-between rounded-xl border border-[#1D4ED8]/30 bg-[#1D4ED8]/5 px-4 py-2.5 text-xs font-semibold text-[#1D4ED8] hover:bg-[#1D4ED8]/10"
              >
                <span className="flex items-center gap-2">
                  <FileImage className="h-4 w-4 text-[#1D4ED8]" />
                  피그먼트 잉크 선화 & 해칭 전용 시트 (흰 배경)
                </span>
                <Download className="h-4 w-4 text-[#1D4ED8]" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

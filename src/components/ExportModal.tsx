import React, { useState } from 'react';
import { Download, FileImage, LayoutGrid, X } from 'lucide-react';
import { GridOverlayMode, Pigment, PinnedColorSample } from '../types/studio';
import { downloadImageDataPng, exportStudySheetPng } from '../utils/studySheetExporter';
import { HydratedAnalysisOutputs } from '../workers/analysis.worker';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  outputs: HydratedAnalysisOutputs | null;
  activePigments: Pigment[];
  activePaletteLabel: string;
  pinnedSamples: PinnedColorSample[];
  paperWidthCm: number;
  paperHeightCm: number;
  cmGridStepCm: 1 | 2 | 5;
  gridMode: GridOverlayMode;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  outputs,
  activePigments,
  activePaletteLabel,
  pinnedSamples,
  paperWidthCm,
  paperHeightCm,
  cmGridStepCm,
  gridMode,
}) => {
  const [includeGrid, setIncludeGrid] = useState(true);

  if (!isOpen || !outputs) return null;

  const gridOpts = {
    gridMode,
    includeGrid,
    paperWidthCm,
    paperHeightCm,
    cmGridStepCm,
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="작화 레퍼런스 시트 저장"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3.5">
          <span className="text-sm font-semibold text-zinc-900">작화 레퍼런스 시트 저장</span>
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
            onClick={() =>
              exportStudySheetPng({
                outputs,
                activePigments,
                activePaletteLabel,
                pinnedSamples,
                paperWidthCm,
                paperHeightCm,
                cmGridStepCm,
                gridMode,
                includeGrid,
              })
            }
            className="flex items-center justify-between rounded-xl bg-[#1D4ED8] px-4 py-3 text-left text-white transition-colors hover:bg-[#1E40AF]"
          >
            <div className="flex items-center gap-3">
              <LayoutGrid className="h-5 w-5 shrink-0" />
              <div>
                <p className="text-xs font-semibold">종합 작화 스터디 시트 PNG (추천)</p>
                <p className="text-[11px] text-blue-100">
                  제한 팔레트 시뮬레이션 + 5단 계조 + 여백 마스크 + 물감 조색표 1장 합성
                </p>
              </div>
            </div>
            <Download className="h-4 w-4 shrink-0" />
          </button>

          <div className="grid grid-cols-1 gap-2 pt-1">
            <button
              type="button"
              onClick={() =>
                downloadImageDataPng(
                  outputs.limitedPaletteData,
                  'atelier-limited-palette.png',
                  gridOpts
                )
              }
              className="flex items-center justify-between rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
            >
              <span className="flex items-center gap-2">
                <FileImage className="h-4 w-4 text-zinc-500" />
                제한 팔레트 시뮬레이션 이미지 저장
              </span>
              <Download className="h-4 w-4 text-zinc-400" />
            </button>

            <button
              type="button"
              onClick={() =>
                downloadImageDataPng(outputs.notan5Data, 'atelier-notan-5step.png', gridOpts)
              }
              className="flex items-center justify-between rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
            >
              <span className="flex items-center gap-2">
                <FileImage className="h-4 w-4 text-zinc-500" />
                5단계 명암 계조 (Notan) 맵 저장
              </span>
              <Download className="h-4 w-4 text-zinc-400" />
            </button>

            <button
              type="button"
              onClick={() =>
                downloadImageDataPng(outputs.wash1Data, 'atelier-paper-reserve.png', gridOpts)
              }
              className="flex items-center justify-between rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
            >
              <span className="flex items-center gap-2">
                <FileImage className="h-4 w-4 text-zinc-500" />
                1단계 여백 보존 (Rubylith) 마스크 저장
              </span>
              <Download className="h-4 w-4 text-zinc-400" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

import React from 'react';
import { ArrowLeftRight, Brush, Crop, Ruler, SlidersHorizontal, Sun } from 'lucide-react';
import { BRUSH_PRESETS, PAPER_SIZE_PRESETS } from '../data/pigments';
import { PaperAspectFitMode, SizeMetrics, WatercolorSettings } from '../types/studio';

interface SizeBrushPanelProps {
  settings: WatercolorSettings;
  sizeMetrics: SizeMetrics | null;
  onUpdate: (patch: Partial<WatercolorSettings>) => void;
}

const ASPECT_MODES: Array<{ id: PaperAspectFitMode; label: string }> = [
  { id: 'original', label: '사진 비율' },
  { id: 'crop', label: '화지 채우기(크롭)' },
  { id: 'fit', label: '화지 맞춤(여백)' },
];

export const SizeBrushPanel: React.FC<SizeBrushPanelProps> = ({
  settings,
  sizeMetrics,
  onUpdate,
}) => {
  const handleSelectPaper = (id: string) => {
    const preset = PAPER_SIZE_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    onUpdate({
      paperPresetId: preset.id,
      paperWidthCm: preset.widthCm,
      paperHeightCm: preset.heightCm,
    });
  };

  const handleSelectBrush = (id: string) => {
    const preset = BRUSH_PRESETS.find((b) => b.id === id);
    if (!preset) return;
    onUpdate({
      brushPresetId: preset.id,
      brushTipMm: preset.tipWidthMm,
    });
  };

  const handleSwapOrientation = () => {
    onUpdate({
      paperPresetId: 'custom',
      paperWidthCm: settings.paperHeightCm,
      paperHeightCm: settings.paperWidthCm,
    });
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Paper Size Section */}
      <div>
        <div className="mb-2.5 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-zinc-900">
            <Ruler className="h-4 w-4 text-[#1D4ED8]" />
            <span>그릴 그림 사이즈 (종이 규격)</span>
          </div>
          <button
            type="button"
            onClick={handleSwapOrientation}
            className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50 whitespace-nowrap shrink-0"
          >
            <ArrowLeftRight className="h-3 w-3" />
            <span>가로·세로 전환</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {PAPER_SIZE_PRESETS.map((paper) => {
            const active = settings.paperPresetId === paper.id;
            return (
              <button
                key={paper.id}
                type="button"
                onClick={() => handleSelectPaper(paper.id)}
                className={`flex items-center justify-between rounded-lg border px-2.5 py-2 text-left transition-colors ${
                  active
                    ? 'border-[#1D4ED8] bg-[#1D4ED8]/6 text-[#1D4ED8]'
                    : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                <span className="truncate text-xs font-medium">{paper.name}</span>
                <span className="ml-1.5 font-mono text-[11px] text-zinc-500 tabular-nums shrink-0">
                  {paper.widthCm}×{paper.heightCm}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-xs text-zinc-600">
            <span>가로 폭 (cm)</span>
            <input
              type="number"
              min={5}
              max={150}
              step={0.5}
              value={settings.paperWidthCm}
              onChange={(e) =>
                onUpdate({
                  paperPresetId: 'custom',
                  paperWidthCm: Math.max(5, Math.min(150, Number(e.target.value) || 10)),
                })
              }
              className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 tabular-nums focus:border-[#1D4ED8] focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-zinc-600">
            <span>세로 높이 (cm)</span>
            <input
              type="number"
              min={5}
              max={150}
              step={0.5}
              value={settings.paperHeightCm}
              onChange={(e) =>
                onUpdate({
                  paperPresetId: 'custom',
                  paperHeightCm: Math.max(5, Math.min(150, Number(e.target.value) || 10)),
                })
              }
              className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 tabular-nums focus:border-[#1D4ED8] focus:outline-none"
            />
          </label>
        </div>

        {/* Aspect Ratio Framing Mode */}
        <div className="mt-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-700">
            <Crop className="h-3.5 w-3.5 text-zinc-500" />
            <span>화지 비율 맞춤 방식</span>
          </div>
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-zinc-100 p-1">
            {ASPECT_MODES.map((mode) => {
              const active = settings.aspectFitMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => onUpdate({ aspectFitMode: mode.id })}
                  className={`rounded-md py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white text-[#111827] shadow-xs'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <hr className="border-zinc-200" />

      {/* Brush Size Section */}
      <div>
        <div className="mb-2.5 flex items-center gap-1.5 text-sm font-semibold text-zinc-900">
          <Brush className="h-4 w-4 text-[#1D4ED8]" />
          <span>주력 붓 크기 선택</span>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {BRUSH_PRESETS.map((brush) => {
            const active = settings.brushPresetId === brush.id;
            return (
              <button
                key={brush.id}
                type="button"
                onClick={() => handleSelectBrush(brush.id)}
                className={`flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-colors ${
                  active
                    ? 'border-[#1D4ED8] bg-[#1D4ED8]/6 text-[#1D4ED8]'
                    : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <span className="text-xs font-semibold">{brush.name}</span>
                  <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                    {brush.sizeLabel}
                  </span>
                </div>
                <span className="mt-0.5 text-[11px] text-zinc-500 line-clamp-1">
                  {brush.description}
                </span>
              </button>
            );
          })}
        </div>

        {sizeMetrics && (
          <div className="mt-3 rounded-xl border border-zinc-200 bg-[#F4F5F7] p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-zinc-900">
                {sizeMetrics.simplificationLabelKo}
              </span>
              <span className="font-mono text-[11px] text-zinc-600 tabular-nums">
                화지 대비 붓 폭 {sizeMetrics.strokeToPaperPercent}%
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-zinc-600">
              {sizeMetrics.recommendationKo}
            </p>
          </div>
        )}
      </div>

      <hr className="border-zinc-200" />

      {/* Pre-Adjustment Controls */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-zinc-900">
            <Sun className="h-4 w-4 text-[#1D4ED8]" />
            <span>변환 전 사진 보정</span>
          </div>
          <button
            type="button"
            onClick={() => onUpdate({ preExposure: 0, preContrast: 0, preWarmth: 0 })}
            className="text-[11px] font-medium text-[#1D4ED8] hover:underline"
          >
            보정 초기화
          </button>
        </div>

        <SliderRow
          label="노출 (밝기)"
          valueLabel={`${settings.preExposure > 0 ? '+' : ''}${settings.preExposure}`}
          min={-40}
          max={40}
          value={settings.preExposure}
          onChange={(v) => onUpdate({ preExposure: v })}
        />

        <SliderRow
          label="명암 대비"
          valueLabel={`${settings.preContrast > 0 ? '+' : ''}${settings.preContrast}`}
          min={-40}
          max={40}
          value={settings.preContrast}
          onChange={(v) => onUpdate({ preContrast: v })}
        />

        <SliderRow
          label="색온도 (차갑게 ↔ 따뜻하게)"
          valueLabel={`${settings.preWarmth > 0 ? '+' : ''}${settings.preWarmth}`}
          min={-40}
          max={40}
          value={settings.preWarmth}
          onChange={(v) => onUpdate({ preWarmth: v })}
        />
      </div>

      <hr className="border-zinc-200" />

      {/* Fine Sliders */}
      <div className="flex flex-col gap-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-zinc-900">
            <SlidersHorizontal className="h-4 w-4 text-[#1D4ED8]" />
            <span>붓터치 및 수채 질감 조절</span>
          </div>
          <button
            type="button"
            onClick={() =>
              onUpdate({
                detailOffset: 0,
                brushOffset: 0,
                washTransparency: 28,
                wetEdgeIntensity: 55,
                paperGrain: 45,
              })
            }
            className="text-[11px] font-medium text-[#1D4ED8] hover:underline"
          >
            자동 기준 초기화
          </button>
        </div>

        <SliderRow
          label="디테일 보존도"
          valueLabel={`${settings.detailOffset > 0 ? '+' : ''}${settings.detailOffset}`}
          min={-50}
          max={50}
          value={settings.detailOffset}
          onChange={(v) => onUpdate({ detailOffset: v })}
          hint="낮을수록 작은 사물을 과감히 생략하고 높일수록 세밀한 선을 살립니다."
        />

        <SliderRow
          label="붓터치 크기 보정"
          valueLabel={`${settings.brushOffset > 0 ? '+' : ''}${settings.brushOffset}`}
          min={-50}
          max={50}
          value={settings.brushOffset}
          onChange={(v) => onUpdate({ brushOffset: v })}
          hint="종이 크기 기반 자동 계산값에 더해 터치 덩어리 크기를 조절합니다."
        />

        <SliderRow
          label="물 희석 투명도 (Paper Lift)"
          valueLabel={`${settings.washTransparency}%`}
          min={0}
          max={75}
          value={settings.washTransparency}
          onChange={(v) => onUpdate({ washTransparency: v })}
        />

        <SliderRow
          label="물감 경계 응집 (Wet-Edge)"
          valueLabel={`${settings.wetEdgeIntensity}%`}
          min={0}
          max={100}
          value={settings.wetEdgeIntensity}
          onChange={(v) => onUpdate({ wetEdgeIntensity: v })}
        />

        <SliderRow
          label="수채화지 질감 & 과립화"
          valueLabel={`${settings.paperGrain}%`}
          min={0}
          max={100}
          value={settings.paperGrain}
          onChange={(v) => onUpdate({ paperGrain: v })}
        />
      </div>
    </div>
  );
};

interface SliderRowProps {
  label: string;
  valueLabel: string;
  min: number;
  max: number;
  value: number;
  onChange: (val: number) => void;
  hint?: string;
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  valueLabel,
  min,
  max,
  value,
  onChange,
  hint,
}) => (
  <label className="flex flex-col gap-1.5">
    <div className="flex items-center justify-between text-xs">
      <span className="font-medium text-zinc-700">{label}</span>
      <span className="font-mono text-zinc-600 tabular-nums">{valueLabel}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="studio-slider w-full"
    />
    {hint && <span className="text-[11px] text-zinc-400">{hint}</span>}
  </label>
);

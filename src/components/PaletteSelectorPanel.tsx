import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Dices,
  Pipette,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { PALETTE_PRESETS } from '../data/pigments';
import { GamutAnalysisSummary, Pigment } from '../types/studio';
import { rgbToHex } from '../utils/colorScience';

interface PaletteSelectorPanelProps {
  allPigments: Pigment[];
  activePigmentIds: string[];
  activePresetId: string;
  paletteBlendPercent: number;
  onChangePaletteBlend: (val: number) => void;
  showGamutWarning: boolean;
  onToggleGamutWarning: () => void;
  gamutSummary: GamutAnalysisSummary | null;
  paperWhiteRgb: [number, number, number];
  isPickingPaperWhite: boolean;
  onTogglePickPaperWhite: () => void;
  onResetAutoPaperWhite: () => void;
  onSelectPreset: (presetId: string) => void;
  onRollRandomTriad: (includeBlack: boolean) => void;
  includeBlackInChallenge: boolean;
  onToggleIncludeBlackInChallenge: () => void;
  onTogglePigment: (pigmentId: string) => void;
  onAddCustomPigment: (nameKo: string, hex: string) => void;
  onRemoveCustomPigment: (pigmentId: string) => void;
  onSelectAllPigments: () => void;
}

export const PaletteSelectorPanel: React.FC<PaletteSelectorPanelProps> = ({
  allPigments,
  activePigmentIds,
  activePresetId,
  paletteBlendPercent,
  onChangePaletteBlend,
  showGamutWarning,
  onToggleGamutWarning,
  gamutSummary,
  paperWhiteRgb,
  isPickingPaperWhite,
  onTogglePickPaperWhite,
  onResetAutoPaperWhite,
  onSelectPreset,
  onRollRandomTriad,
  includeBlackInChallenge,
  onToggleIncludeBlackInChallenge,
  onTogglePigment,
  onAddCustomPigment,
  onRemoveCustomPigment,
  onSelectAllPigments,
}) => {
  const [customName, setCustomName] = useState('');
  const [customHex, setCustomHex] = useState('#3B6EA5');

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customName.trim();
    if (!trimmed) return;
    onAddCustomPigment(trimmed, customHex);
    setCustomName('');
  };

  const paperHex = rgbToHex(...paperWhiteRgb);
  const pigmentMap = new Map<string, Pigment>(allPigments.map((p) => [p.id, p]));

  return (
    <div className="flex flex-col gap-5">
      {/* Recommended Limited Palette Presets with Color Swatches */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            추천 팔레트 프리셋
          </h3>
          <button
            type="button"
            onClick={onSelectAllPigments}
            className="text-xs font-medium text-[#1D4ED8] hover:underline"
          >
            전체 선택 ({allPigments.length})
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {PALETTE_PRESETS.map((preset) => {
            const active = activePresetId === preset.id;
            const chips = preset.pigmentIds
              .map((id) => pigmentMap.get(id))
              .filter((p): p is Pigment => Boolean(p));

            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectPreset(preset.id)}
                className={`flex flex-col items-start gap-1.5 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                  active
                    ? 'border-[#1D4ED8] bg-[#1D4ED8]/6 text-[#111827]'
                    : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-1">
                  <span
                    className={`truncate text-xs font-semibold ${
                      active ? 'text-[#1D4ED8]' : 'text-zinc-900'
                    }`}
                  >
                    {preset.badgeKo}
                  </span>
                  <span className="font-mono text-[10px] text-zinc-400 tabular-nums shrink-0">
                    {preset.pigmentIds.length}색
                  </span>
                </div>

                {/* Swatch strip showing actual colors inside preset button */}
                <div className="flex flex-wrap items-center gap-1">
                  {chips.map((pig) => (
                    <span
                      key={pig.id}
                      title={`${pig.nameKo} (${pig.code})`}
                      className="h-3 w-3 rounded-[3px] border border-black/20"
                      style={{ backgroundColor: pig.hex }}
                    />
                  ))}
                </div>
              </button>
            );
          })}
        </div>

        {activePresetId !== 'custom' &&
          activePresetId !== 'all' &&
          activePresetId !== 'random-challenge' && (
            <p className="text-[11px] leading-relaxed text-zinc-600">
              {PALETTE_PRESETS.find((p) => p.id === activePresetId)?.description}
            </p>
          )}
      </section>

      {/* Fun Feature: Random 3-Color Challenge */}
      <section className="flex flex-col gap-2.5 rounded-xl border border-zinc-200 bg-white p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-zinc-900">랜덤 3색 챌린지</h3>
            <p className="text-[11px] text-zinc-500">
              누를 때마다 조화로운 임의의 3색 팔레트를 뽑아 실험합니다
            </p>
          </div>
          <button
            type="button"
            onClick={() => onRollRandomTriad(includeBlackInChallenge)}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1E40AF] whitespace-nowrap shrink-0"
          >
            <Dices className="h-3.5 w-3.5" />
            <span>랜덤 뽑기</span>
          </button>
        </div>

        <label className="flex items-center justify-between gap-2 border-t border-zinc-100 pt-2 text-[11px] cursor-pointer">
          <span className="text-zinc-700">
            라인·강한 암부용 검정(뉴트럴 틴트) +1색 함께 넣기
          </span>
          <input
            type="checkbox"
            checked={includeBlackInChallenge}
            onChange={onToggleIncludeBlackInChallenge}
            className="h-3.5 w-3.5 accent-[#1D4ED8]"
          />
        </label>

        {activePresetId === 'random-challenge' && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-100 pt-2">
            {activePigmentIds.map((id) => {
              const p = pigmentMap.get(id);
              if (!p) return null;
              return (
                <div
                  key={p.id}
                  className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-[#FAFAFA] px-2 py-1"
                >
                  <span
                    className="h-3 w-3 rounded-[2px] border border-black/20 shrink-0"
                    style={{ backgroundColor: p.hex }}
                  />
                  <span className="text-[11px] font-medium text-zinc-800">{p.nameKo}</span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Gamut Simulation Strength & Out-of-Gamut Warning */}
      <section className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-[#F8F9FA] p-3.5">
        <label className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-zinc-900">제한 팔레트 반영 강도</span>
            <span className="font-mono text-xs font-semibold text-[#1D4ED8] tabular-nums">
              {paletteBlendPercent}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={paletteBlendPercent}
            onChange={(e) => onChangePaletteBlend(Number(e.target.value))}
            className="studio-slider w-full"
          />
        </label>

        <div className="flex items-center justify-between gap-2 border-t border-zinc-200 pt-2.5">
          <div>
            <p className="text-xs font-semibold text-zinc-900">색역 외 경고 히트맵</p>
            <p className="text-[11px] text-zinc-500">
              현재 팔레트로 채도 재현이 어려운 영역 표시
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleGamutWarning}
            className={`min-h-[34px] rounded-lg border px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              showGamutWarning
                ? 'border-[#E11D48] bg-[#E11D48] text-white'
                : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
            }`}
          >
            {showGamutWarning ? '경고 ON' : '경고 OFF'}
          </button>
        </div>

        {gamutSummary && (
          <div className="flex flex-col gap-2 border-t border-zinc-200 pt-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-600">팔레트 색역 커버리지</span>
              <span className="font-mono font-semibold text-zinc-900 tabular-nums">
                {gamutSummary.inGamutPercent}% 일치 (평균 ΔE {gamutSummary.meanDeltaE})
              </span>
            </div>

            {gamutSummary.outOfGamutPercent > 4 && gamutSummary.suggestions.length > 0 && (
              <div className="flex flex-col gap-1.5 rounded-lg border border-amber-200 bg-amber-50/70 p-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-900">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                  <span>
                    색역 외 {gamutSummary.outOfGamutPercent}% — 1색 추가로 채도 손실을 줄여보세요
                  </span>
                </div>
                {gamutSummary.suggestions.map((sug) => (
                  <div
                    key={sug.pigment.id}
                    className="flex items-center justify-between gap-2 pt-1"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-4 w-4 rounded border border-black/15 shrink-0"
                        style={{ backgroundColor: sug.pigment.hex }}
                      />
                      <span className="truncate text-[11px] font-medium text-zinc-800">
                        {sug.pigment.nameKo} ({sug.pigment.code})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onTogglePigment(sug.pigment.id)}
                      className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>팔레트 추가</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Paper White Calibration (W_paper) */}
      <section className="flex flex-col gap-2 rounded-xl border border-zinc-200 bg-white p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="h-6 w-6 rounded-md border border-zinc-300 shrink-0"
              style={{ backgroundColor: paperHex }}
              title={`기준 종이 백색 ${paperHex}`}
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-zinc-900">종이 백색점 보정 (W_paper)</p>
              <p className="font-mono text-[11px] text-zinc-500 tabular-nums">{paperHex}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onTogglePickPaperWhite}
              className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                isPickingPaperWhite
                  ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                  : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
              }`}
            >
              <Pipette className="h-3 w-3" />
              <span>{isPickingPaperWhite ? '여백 찍는 중' : '여백 찍기'}</span>
            </button>
            <button
              type="button"
              onClick={onResetAutoPaperWhite}
              title="P98 자동 종이 백색점 복원"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        <p className="text-[11px] text-zinc-500">
          종이 바탕색을 기준으로 물 희석도를 계산해 빈 여백에 불필요한 물감 처방을 막습니다.
        </p>
      </section>

      {/* Active Pigment Selection Grid */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            내 보유 물감 ({activePigmentIds.length}색 활성)
          </h3>
          <span className="text-[11px] text-zinc-500">체크 시 LUT 즉시 재계산</span>
        </div>

        <div className="grid grid-cols-1 gap-1.5 max-h-[290px] overflow-y-auto pr-0.5">
          {allPigments.map((p) => {
            const checked = activePigmentIds.includes(p.id);
            return (
              <div
                key={p.id}
                className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 transition-colors ${
                  checked
                    ? 'border-[#1D4ED8]/45 bg-[#1D4ED8]/[0.03]'
                    : 'border-zinc-200 bg-white hover:bg-zinc-50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onTogglePigment(p.id)}
                  className="flex flex-1 items-center gap-2.5 text-left min-w-0"
                >
                  <span
                    className={`flex h-4 w-4 items-center justify-center rounded border shrink-0 ${
                      checked
                        ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                        : 'border-zinc-300 bg-white'
                    }`}
                  >
                    {checked && <Check className="h-3 w-3" />}
                  </span>
                  <span
                    className="h-5 w-5 rounded border border-black/15 shrink-0"
                    style={{ backgroundColor: p.hex }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-zinc-900">{p.nameKo}</p>
                    <p className="truncate font-mono text-[10.5px] text-zinc-500">
                      {p.code} · {p.temperature === 'warm' ? 'Warm' : p.temperature === 'cool' ? 'Cool' : 'Neutral'}
                      {p.granulating ? ' · 과립성' : ''}
                    </p>
                  </div>
                </button>

                {p.isCustom && (
                  <button
                    type="button"
                    onClick={() => onRemoveCustomPigment(p.id)}
                    aria-label={`${p.nameKo} 삭제`}
                    className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Add Custom Pigment */}
        <form onSubmit={handleAdd} className="mt-1 flex items-center gap-1.5">
          <input
            type="color"
            value={customHex}
            onChange={(e) => setCustomHex(e.target.value)}
            aria-label="커스텀 물감 색상"
            className="h-9 w-9 cursor-pointer rounded-lg border border-zinc-200 bg-white p-0.5 shrink-0"
          />
          <input
            type="text"
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            placeholder="보유 물감 추가 (예: 셸 핑크)"
            className="min-w-0 flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-[#1D4ED8] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!customName.trim()}
            className="inline-flex h-9 items-center gap-1 rounded-lg bg-[#111827] px-3 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>추가</span>
          </button>
        </form>
      </section>
    </div>
  );
};

import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Droplets,
  Palette,
  Pipette,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { PALETTE_PRESETS } from '../data/pigments';
import { MixingRecipe, Pigment } from '../types/studio';

interface PaletteMixingPanelProps {
  allPigments: Pigment[];
  activePigmentIds: string[];
  activePresetId: string;
  remapStrength: number;
  onChangeRemapStrength: (val: number) => void;
  onSelectPreset: (presetId: string) => void;
  onTogglePigment: (pigmentId: string) => void;
  onAddCustomPigment: (nameKo: string, hex: string) => void;
  onRemoveCustomPigment: (pigmentId: string) => void;
  onSelectAllPigments: () => void;
  pickedRecipe: MixingRecipe | null;
  isEyedropperEnabled: boolean;
  onToggleEyedropper: () => void;
  onClearPickedColor: () => void;
  dominantSwatches: MixingRecipe[];
}

export const PaletteMixingPanel: React.FC<PaletteMixingPanelProps> = ({
  allPigments,
  activePigmentIds,
  activePresetId,
  remapStrength,
  onChangeRemapStrength,
  onSelectPreset,
  onTogglePigment,
  onAddCustomPigment,
  onRemoveCustomPigment,
  onSelectAllPigments,
  pickedRecipe,
  isEyedropperEnabled,
  onToggleEyedropper,
  onClearPickedColor,
  dominantSwatches,
}) => {
  const [customName, setCustomName] = useState('');
  const [customHex, setCustomHex] = useState('#3B82F6');
  const [showAddForm, setShowAddForm] = useState(false);

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customName.trim() || `내 물감 ${customHex.toUpperCase()}`;
    onAddCustomPigment(trimmed, customHex);
    setCustomName('');
    setShowAddForm(false);
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Eyedropper Live Mixing Recipe */}
      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-zinc-900">
            <Pipette className="h-4 w-4 text-[#1D4ED8]" />
            <span>스포이드 조색 레시피</span>
          </div>
          <div className="flex items-center gap-1.5">
            {pickedRecipe && (
              <button
                type="button"
                onClick={onClearPickedColor}
                className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              >
                <X className="h-3 w-3" />
                <span>타겟 해제</span>
              </button>
            )}
            <button
              type="button"
              onClick={onToggleEyedropper}
              className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                isEyedropperEnabled
                  ? 'border-[#1D4ED8]/35 bg-[#1D4ED8]/8 text-[#1D4ED8]'
                  : 'border-zinc-200 bg-zinc-50 text-zinc-500 hover:text-zinc-800'
              }`}
            >
              {isEyedropperEnabled ? '켜짐' : '꺼짐'}
            </button>
          </div>
        </div>

        {pickedRecipe ? (
          <RecipeCard recipe={pickedRecipe} highlighted />
        ) : (
          <div className="rounded-xl border border-dashed border-zinc-300 bg-[#F4F5F7] px-3.5 py-4 text-center text-xs text-zinc-500">
            {isEyedropperEnabled
              ? '왼쪽 그림에서 알고 싶은 색상을 클릭하면 현재 팔레트 기준의 조색 비율과 농도를 알려드립니다.'
              : '스포이드가 꺼져 있습니다. 위 켜짐 버튼을 누르면 캔버스에서 색상을 추출할 수 있습니다.'}
          </div>
        )}
      </div>

      <hr className="border-zinc-200" />

      {/* Palette Presets */}
      <div>
        <div className="mb-2.5 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-zinc-900">
            <Palette className="h-4 w-4 text-[#1D4ED8]" />
            <span>팔레트 프리셋 & 색채 재매핑</span>
          </div>
          <span className="font-mono text-xs text-zinc-600 tabular-nums">
            {activePigmentIds.length}색 사용 중
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          {PALETTE_PRESETS.map((preset) => {
            const active = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectPreset(preset.id)}
                className={`flex flex-col items-start rounded-lg border px-3 py-2 text-left transition-colors ${
                  active
                    ? 'border-[#1D4ED8] bg-[#1D4ED8]/6 text-[#111827]'
                    : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <span className="text-xs font-semibold">{preset.name}</span>
                  <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                    {preset.pigmentIds.length}색
                  </span>
                </div>
                <span className="mt-0.5 text-[11px] text-zinc-500">{preset.description}</span>
              </button>
            );
          })}
        </div>

        <label className="mt-3 flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-zinc-700">내 팔레트 색채 반영 강도</span>
            <span className="font-mono text-zinc-600 tabular-nums">{remapStrength}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={remapStrength}
            onChange={(e) => onChangeRemapStrength(Number(e.target.value))}
            className="studio-slider w-full"
          />
          <span className="text-[11px] text-zinc-400">
            100%일 때 보유한 물감들의 혼합 범위 안에서만 그림 전체 색채가 재구성됩니다.
          </span>
        </label>
      </div>

      <hr className="border-zinc-200" />

      {/* Individual Pigment Pans Toggle */}
      <div>
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-zinc-900">내 팔레트 물감 직접 선택</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onSelectAllPigments}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-600 hover:text-zinc-900"
            >
              <RotateCcw className="h-3 w-3" />
              <span>전체 켜기</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-[#1D4ED8] hover:bg-zinc-50"
            >
              <Plus className="h-3 w-3" />
              <span>색상 추가</span>
            </button>
          </div>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleAddSubmit}
            className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-zinc-200 bg-[#F4F5F7] p-2.5"
          >
            <input
              type="color"
              value={customHex}
              onChange={(e) => setCustomHex(e.target.value)}
              aria-label="커스텀 물감 색상"
              className="h-9 w-10 cursor-pointer rounded border border-zinc-300 bg-white p-0.5"
            />
            <input
              type="text"
              placeholder="예: 터콰이즈 블루"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 focus:border-[#1D4ED8] focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1E40AF] whitespace-nowrap"
            >
              팔레트 추가
            </button>
          </form>
        )}

        <div className="grid grid-cols-2 gap-1.5">
          {allPigments.map((pigment) => {
            const isSelected = activePigmentIds.includes(pigment.id);
            const canDisable = !isSelected || activePigmentIds.length > 1;
            return (
              <div
                key={pigment.id}
                className={`group flex items-center gap-2 rounded-lg border p-1.5 transition-colors ${
                  isSelected
                    ? 'border-zinc-300 bg-white text-zinc-900'
                    : 'border-zinc-200/70 bg-zinc-50/70 text-zinc-400 opacity-65'
                }`}
              >
                <button
                  type="button"
                  disabled={!canDisable}
                  onClick={() => onTogglePigment(pigment.id)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <span
                    className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-black/10"
                    style={{ backgroundColor: pigment.hex }}
                  >
                    {isSelected && (
                      <Check className="h-3.5 w-3.5 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] font-semibold leading-tight">
                      {pigment.nameKo}
                    </p>
                    <p className="truncate font-mono text-[10px] text-zinc-400">
                      {pigment.code}
                      {pigment.granulating ? ' · 과립' : ''}
                    </p>
                  </div>
                </button>
                {pigment.isCustom && (
                  <button
                    type="button"
                    onClick={() => onRemoveCustomPigment(pigment.id)}
                    aria-label={`${pigment.nameKo} 삭제`}
                    className="p-1 text-zinc-400 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <hr className="border-zinc-200" />

      {/* Top Dominant Swatches & Mixing Guide */}
      <div>
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-sm font-semibold text-zinc-900">그림 주요 색채 조색표</span>
          <span className="text-[11px] text-zinc-500">대표 6색 자동 추출</span>
        </div>

        <div className="flex flex-col gap-2">
          {dominantSwatches.map((recipe, idx) => (
            <RecipeCard key={`${recipe.achievedHex}-${idx}`} recipe={recipe} />
          ))}
        </div>
      </div>
    </div>
  );
};

export const RecipeCard: React.FC<{ recipe: MixingRecipe; highlighted?: boolean }> = ({
  recipe,
  highlighted = false,
}) => (
  <div
    className={`rounded-xl border p-2.5 ${
      highlighted ? 'border-[#1D4ED8]/40 bg-[#1D4ED8]/[0.03]' : 'border-zinc-200 bg-white'
    }`}
  >
    <div className="flex items-start gap-2.5">
      <div className="flex shrink-0 flex-col items-center gap-1">
        <div
          className="h-9 w-9 rounded-lg border border-black/10 shadow-xs"
          style={{ backgroundColor: recipe.achievedHex }}
          title={`조색 결과 ${recipe.achievedHex}`}
        />
        <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
          {recipe.achievedHex}
        </span>
      </div>

      <div className="min-w-0 flex-1">
        {recipe.ingredients.length > 0 ? (
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-semibold text-zinc-900">
              {recipe.ingredients.map((ing, idx) => (
                <span key={ing.pigment.id} className="inline-flex items-center gap-1">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-sm border border-black/15"
                    style={{ backgroundColor: ing.pigment.hex }}
                  />
                  <span>{ing.pigment.nameKo}</span>
                  <span className="font-mono text-[#1D4ED8] tabular-nums">
                    {ing.ratioPercent}%
                  </span>
                  {idx < recipe.ingredients.length - 1 && (
                    <span className="text-zinc-400">+</span>
                  )}
                </span>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-zinc-600">
              <Droplets className="h-3 w-3 text-sky-600 shrink-0" />
              <span className="font-medium text-zinc-800">{recipe.dilutionStage}</span>
              <span aria-hidden="true">·</span>
              <span className="text-zinc-600">{recipe.paperWetness}</span>
            </div>

            {recipe.isOutOfGamut && (
              <div className="mt-0.5 flex items-center gap-1 text-[11px] font-medium text-amber-700">
                <AlertTriangle className="h-3 w-3 shrink-0" />
                <span>보유 팔레트 색역 한계로 채도가 조정된 대체 조합</span>
              </div>
            )}
          </div>
        ) : (
          <div className="text-xs text-zinc-700">
            <p className="font-semibold">종이 흰 여백 (Paper White)</p>
            <p className="mt-0.5 text-[11px] text-zinc-500">{recipe.noteKo}</p>
          </div>
        )}
      </div>
    </div>
  </div>
);

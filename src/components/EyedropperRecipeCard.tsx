import React from 'react';
import { AlertCircle, Droplets, Pipette, Pin, Trash2 } from 'lucide-react';
import {
  EyedropperSampleRadius,
  MixingRecipe,
  PinnedColorSample,
} from '../types/studio';

interface EyedropperRecipeCardProps {
  hoveredRecipe: MixingRecipe | null;
  pinnedSamples: PinnedColorSample[];
  selectedPinId: string | null;
  onSelectPin: (id: string | null) => void;
  onRemovePin: (id: string) => void;
  onClearAllPins: () => void;
  sampleRadius: EyedropperSampleRadius;
  onChangeSampleRadius: (radius: EyedropperSampleRadius) => void;
  isEyedropperEnabled: boolean;
  onToggleEyedropper: () => void;
  dominantSwatches: Array<MixingRecipe & { coveragePercent: number }>;
  onInspectDominantSwatch: (recipe: MixingRecipe) => void;
  inspectedOverride: MixingRecipe | null;
}

const VALUE_SCALE_STEPS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export const EyedropperRecipeCard: React.FC<EyedropperRecipeCardProps> = ({
  hoveredRecipe,
  pinnedSamples,
  selectedPinId,
  onSelectPin,
  onRemovePin,
  onClearAllPins,
  sampleRadius,
  onChangeSampleRadius,
  isEyedropperEnabled,
  onToggleEyedropper,
  dominantSwatches,
  onInspectDominantSwatch,
  inspectedOverride,
}) => {
  const activePin = pinnedSamples.find((p) => p.id === selectedPinId) ?? null;
  const activeRecipe = hoveredRecipe ?? inspectedOverride ?? activePin?.recipe ?? dominantSwatches[0] ?? null;

  const activeContextLabel = hoveredRecipe
    ? `실시간 커서 미리보기 (${sampleRadius}×${sampleRadius}px 평균)`
    : inspectedOverride
    ? '주요 추출 색상 레시피'
    : activePin
    ? `고정 핀 #${activePin.index} 조색 레시피`
    : '대표 색상 레시피';

  const getMetaphorBadge = (recipe: MixingRecipe) => {
    if (recipe.dilutionMetaphor === 'paper') {
      return { title: 'Paper Reserve (여백)', desc: '물감 없이 종이 유지', barPct: 4 };
    }
    if (recipe.dilutionMetaphor === 'tea') {
      return { title: 'Tea (묽은 워시)', desc: `물 ${recipe.waterPercent}% · 투명 초벌`, barPct: 25 };
    }
    if (recipe.dilutionMetaphor === 'milk') {
      return { title: 'Milk (중간 농도)', desc: `물 ${recipe.waterPercent}% · 표준 중벌`, barPct: 58 };
    }
    return { title: 'Cream / Butter (진함)', desc: `물 ${recipe.waterPercent}% · 암부·악센트`, barPct: 90 };
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Eyedropper Sampling Size & Control */}
      <section className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Pipette className="h-3.5 w-3.5 text-[#1D4ED8]" />
            <h3 className="text-xs font-semibold text-zinc-900">과립 보정 영역 스포이드</h3>
          </div>
          <button
            type="button"
            onClick={onToggleEyedropper}
            className={`min-h-[30px] rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
              isEyedropperEnabled
                ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
            }`}
          >
            {isEyedropperEnabled ? '스포이드 활성' : '스포이드 켜기'}
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-[#F8F9FA] px-3 py-2">
          <span className="text-[11px] font-medium text-zinc-600">영역 샘플 크기</span>
          <div className="flex items-center gap-1">
            {([7, 11, 15] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => onChangeSampleRadius(r)}
                className={`rounded-md px-2 py-1 font-mono text-[11px] font-medium tabular-nums transition-colors ${
                  sampleRadius === r
                    ? 'bg-white text-[#1D4ED8] border border-zinc-200'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {r}×{r}px
              </button>
            ))}
          </div>
        </div>

        {/* Up to 5 Color Pins Strip */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-zinc-500">
            캔버스 고정 핀 ({pinnedSamples.length}/5) — 캔버스 클릭 시 핀 고정
          </span>
          {pinnedSamples.length > 0 && (
            <button
              type="button"
              onClick={onClearAllPins}
              className="text-[11px] font-medium text-zinc-500 hover:text-zinc-900"
            >
              전체 해제
            </button>
          )}
        </div>

        {pinnedSamples.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {pinnedSamples.map((pin) => {
              const isSel = selectedPinId === pin.id && !hoveredRecipe;
              return (
                <div
                  key={pin.id}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 transition-colors ${
                    isSel
                      ? 'border-[#1D4ED8] bg-[#1D4ED8]/8'
                      : 'border-zinc-200 bg-white hover:bg-zinc-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectPin(pin.id)}
                    className="inline-flex items-center gap-1.5 text-left"
                  >
                    <span
                      className="flex h-4 w-4 items-center justify-center rounded-sm text-[10px] font-bold text-white border border-black/15"
                      style={{
                        backgroundColor: pin.recipe.targetHex,
                        textShadow: '0 1px 2px rgba(0,0,0,0.65)',
                      }}
                    >
                      {pin.index}
                    </span>
                    <span className="font-mono text-[11px] font-medium text-zinc-800 tabular-nums">
                      {pin.recipe.matchPercent}%
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemovePin(pin.id)}
                    aria-label={`핀 ${pin.index} 삭제`}
                    className="text-zinc-400 hover:text-zinc-700"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Main Active Mixing Recipe Inspector Card */}
      {activeRecipe && (
        <section className="flex flex-col gap-3.5 rounded-xl border border-zinc-200 bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-zinc-500">{activeContextLabel}</span>
            <span
              className={`font-mono text-xs font-bold tabular-nums ${
                activeRecipe.isOutOfGamut ? 'text-[#E11D48]' : 'text-[#1D4ED8]'
              }`}
            >
              Match {activeRecipe.matchPercent}%
            </span>
          </div>

          {/* Split Target vs Achieved Swatch */}
          <div className="flex items-center gap-3">
            <div
              className="flex h-14 w-20 overflow-hidden rounded-lg border border-zinc-300 shrink-0"
              title="좌: 원본 스포이드 색 / 우: 내 제한 팔레트 근사 조색"
            >
              <div
                className="h-full w-1/2"
                style={{ backgroundColor: activeRecipe.targetHex }}
              />
              <div
                className="h-full w-1/2 border-l border-white/40"
                style={{ backgroundColor: activeRecipe.achievedHex }}
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
                <span className="font-semibold text-zinc-900">목표 {activeRecipe.targetHex}</span>
                <span className="text-zinc-400">→</span>
                <span className="font-semibold text-[#1D4ED8]">조색 {activeRecipe.achievedHex}</span>
              </div>
              <p className="mt-1 text-[11px] text-zinc-500">
                색차 ΔE {activeRecipe.deltaE} · {activeRecipe.paperWetness}
              </p>
              {activeRecipe.isOutOfGamut && (
                <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-[#E11D48]">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>현재 팔레트 색역 밖 — 채도가 다소 차분하게 표현됩니다</span>
                </p>
              )}
            </div>
          </div>

          {/* Max 1..3 Pigment Proportions (Anti-Muddy 5% step rounded) */}
          <div className="flex flex-col gap-2 border-t border-zinc-200 pt-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-zinc-900">물감 배합 비율 (최대 3색 제한)</span>
              <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                {activeRecipe.ingredients.length > 0
                  ? `${activeRecipe.ingredients.length}색 혼합`
                  : '0색 (종이 여백)'}
              </span>
            </div>

            {activeRecipe.ingredients.length > 0 ? (
              <>
                {/* Proportional bar */}
                <div className="flex h-3 w-full overflow-hidden rounded border border-zinc-200">
                  {activeRecipe.ingredients.map((ing) => (
                    <div
                      key={ing.pigment.id}
                      style={{
                        width: `${ing.ratioPercent}%`,
                        backgroundColor: ing.pigment.hex,
                      }}
                      title={`${ing.pigment.nameKo} ${ing.ratioPercent}%`}
                    />
                  ))}
                </div>

                <div className="flex flex-col gap-1.5">
                  {activeRecipe.ingredients.map((ing) => (
                    <div
                      key={ing.pigment.id}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-3.5 w-3.5 rounded-sm border border-black/15 shrink-0"
                          style={{ backgroundColor: ing.pigment.hex }}
                        />
                        <span className="truncate font-medium text-zinc-900">
                          {ing.pigment.nameKo}
                        </span>
                        <span className="font-mono text-[10.5px] text-zinc-400 shrink-0">
                          {ing.pigment.code}
                        </span>
                      </div>
                      <span className="font-mono text-xs font-bold text-zinc-900 tabular-nums shrink-0">
                        {ing.ratioPercent}%
                      </span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="text-xs text-zinc-600">
                보정된 종이 백색점과 일치하는 하이라이트입니다. 칠하지 않고 종이 여백을 남기세요.
              </p>
            )}
          </div>

          {/* Water Dilution Metaphor (Tea / Milk / Cream) */}
          {(() => {
            const meta = getMetaphorBadge(activeRecipe);
            return (
              <div className="flex flex-col gap-1.5 border-t border-zinc-200 pt-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-900">
                    <Droplets className="h-3.5 w-3.5 text-[#1D4ED8]" />
                    <span>물 농도 · {meta.title}</span>
                  </span>
                  <span className="font-mono text-[11px] font-medium text-zinc-600 tabular-nums">
                    {meta.desc}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1 text-center font-mono text-[10px] text-zinc-500">
                  <div
                    className={`rounded py-1 border ${
                      activeRecipe.dilutionMetaphor === 'tea'
                        ? 'border-[#1D4ED8] bg-[#1D4ED8]/8 font-semibold text-[#1D4ED8]'
                        : 'border-zinc-200 bg-zinc-50'
                    }`}
                  >
                    Tea (물 80%+)
                  </div>
                  <div
                    className={`rounded py-1 border ${
                      activeRecipe.dilutionMetaphor === 'milk'
                        ? 'border-[#1D4ED8] bg-[#1D4ED8]/8 font-semibold text-[#1D4ED8]'
                        : 'border-zinc-200 bg-zinc-50'
                    }`}
                  >
                    Milk (40~79%)
                  </div>
                  <div
                    className={`rounded py-1 border ${
                      activeRecipe.dilutionMetaphor === 'cream'
                        ? 'border-[#1D4ED8] bg-[#1D4ED8]/8 font-semibold text-[#1D4ED8]'
                        : 'border-zinc-200 bg-zinc-50'
                    }`}
                  >
                    Cream (10~39%)
                  </div>
                </div>
              </div>
            );
          })()}

          {/* 1..9 Munsell / Drawing Value Scale Bar */}
          <div className="flex flex-col gap-1.5 border-t border-zinc-200 pt-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-zinc-900">명도 밸류 스케일 (1~9단계)</span>
              <span className="font-mono text-xs font-bold text-zinc-900 tabular-nums">
                Value {activeRecipe.munsellValue.toFixed(1)} / 9
              </span>
            </div>

            <div className="relative pt-1 pb-4">
              <div className="grid grid-cols-9 overflow-hidden rounded border border-zinc-300 h-5">
                {VALUE_SCALE_STEPS.map((step) => {
                  const gray = Math.round(((step - 1) / 8) * 235 + 18);
                  return (
                    <div
                      key={step}
                      style={{ backgroundColor: `rgb(${gray},${gray},${gray})` }}
                      className="flex items-center justify-center font-mono text-[9.5px] font-semibold"
                    >
                      <span className={step <= 4 ? 'text-white/85' : 'text-zinc-900/80'}>
                        {step}
                      </span>
                    </div>
                  );
                })}
              </div>
              {/* Marker triangle */}
              <div
                className="absolute bottom-0.5 -translate-x-1/2 flex flex-col items-center"
                style={{
                  left: `${((activeRecipe.munsellValue - 1) / 8) * 88.9 + 5.55}%`,
                }}
              >
                <div className="h-2.5 w-0.5 bg-[#1D4ED8]" />
                <div className="h-2 w-2 rotate-45 bg-[#1D4ED8]" />
              </div>
            </div>

            <p className="text-[11px] leading-relaxed text-zinc-600">{activeRecipe.noteKo}</p>
          </div>
        </section>
      )}

      {/* Auto-Extracted Dominant Swatches (5-7 Key Colors) */}
      {dominantSwatches.length > 0 && (
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
              자동 추출 주요 색채 ({dominantSwatches.length}종)
            </h3>
            <span className="text-[11px] text-zinc-400">클릭하여 레시피 확인</span>
          </div>

          <div className="flex flex-col gap-1.5">
            {dominantSwatches.map((sw, idx) => (
              <button
                key={`${sw.targetHex}-${idx}`}
                type="button"
                onClick={() => onInspectDominantSwatch(sw)}
                className="flex items-center justify-between gap-2.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-left transition-colors hover:border-zinc-300 hover:bg-zinc-50"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="flex h-7 w-9 overflow-hidden rounded border border-zinc-300 shrink-0">
                    <div className="h-full w-1/2" style={{ backgroundColor: sw.targetHex }} />
                    <div className="h-full w-1/2" style={{ backgroundColor: sw.achievedHex }} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-zinc-900">
                      {sw.ingredients.length > 0
                        ? sw.ingredients
                            .map((ing) => `${ing.pigment.nameKo} ${ing.ratioPercent}%`)
                            .join(' + ')
                        : '종이 여백'}
                    </p>
                    <p className="font-mono text-[10.5px] text-zinc-500 tabular-nums">
                      비중 {sw.coveragePercent}% · 명도 {sw.munsellValue.toFixed(1)} · 일치 {sw.matchPercent}%
                    </p>
                  </div>
                </div>
                <Pin className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

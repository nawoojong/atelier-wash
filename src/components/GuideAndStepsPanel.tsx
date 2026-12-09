import React from 'react';
import { Contrast, Info, Layers, Pencil } from 'lucide-react';
import { STYLE_PRESETS } from '../data/pigments';
import { StudioViewMode, WashStepGuide, WatercolorSettings } from '../types/studio';

interface GuideAndStepsPanelProps {
  settings: WatercolorSettings;
  onUpdate: (patch: Partial<WatercolorSettings>) => void;
  washSteps: WashStepGuide[];
  activeStepIndex: number;
  onSelectStep: (idx: number) => void;
  stepMaskMode: 'cumulative' | 'isolated';
  onChangeStepMaskMode: (mode: 'cumulative' | 'isolated') => void;
  onSwitchViewMode: (mode: StudioViewMode) => void;
}

export const GuideAndStepsPanel: React.FC<GuideAndStepsPanelProps> = ({
  settings,
  onUpdate,
  washSteps,
  activeStepIndex,
  onSelectStep,
  stepMaskMode,
  onChangeStepMaskMode,
  onSwitchViewMode,
}) => {
  const activeStyle =
    STYLE_PRESETS.find((p) => p.id === settings.stylePresetId) ?? STYLE_PRESETS[0];

  return (
    <div className="flex flex-col gap-5">
      {/* Value Map Controls */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-zinc-900">
            <Contrast className="h-4 w-4 text-[#1D4ED8]" />
            <span>명암 밸류 맵 (Notan)</span>
          </div>
          <button
            type="button"
            onClick={() => onSwitchViewMode('value')}
            className="text-xs font-medium text-[#1D4ED8] hover:underline"
          >
            명암 뷰로 보기
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {([3, 5, 7] as const).map((steps) => {
            const active = settings.valueSteps === steps;
            return (
              <button
                key={steps}
                type="button"
                onClick={() => {
                  onUpdate({ valueSteps: steps });
                  onSwitchViewMode('value');
                }}
                className={`rounded-lg border py-2 text-xs font-medium transition-colors tabular-nums ${
                  active
                    ? 'border-[#1D4ED8] bg-[#1D4ED8]/6 text-[#1D4ED8]'
                    : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                {steps}단계 분리
              </button>
            );
          })}
        </div>
        <p className="mt-1.5 text-[11px] text-zinc-500">
          3단계는 큰 빛과 그림자 구조 파악에, 5~7단계는 입체감 묘사에 적합합니다.
        </p>
      </div>

      <hr className="border-zinc-200" />

      {/* Underdrawing / XDoG Pencil Sketch Controls */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-zinc-900">
            <Pencil className="h-4 w-4 text-[#1D4ED8]" />
            <span>수채화 전용 연필 밑그림</span>
          </div>
          <button
            type="button"
            onClick={() => onSwitchViewMode('sketch')}
            className="text-xs font-medium text-[#1D4ED8] hover:underline"
          >
            선화 뷰로 보기
          </button>
        </div>

        <label className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-zinc-700">디테일 단순화 (큰 윤곽만 ↔ 세밀하게)</span>
            <span className="font-mono text-zinc-600 tabular-nums">
              {settings.sketchSimplification}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={settings.sketchSimplification}
            onChange={(e) => onUpdate({ sketchSimplification: Number(e.target.value) })}
            className="studio-slider w-full"
          />
          <span className="text-[11px] text-zinc-400">
            올릴수록 벽돌·잔잎 질감은 지우고 큰 형태 경계만 남깁니다. (화지 크기에 자동 연동)
          </span>
        </label>

        <label className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-zinc-700">연필 진하기 (B~4B)</span>
            <span className="font-mono text-zinc-600 tabular-nums">{settings.sketchWeight}%</span>
          </div>
          <input
            type="range"
            min={20}
            max={100}
            value={settings.sketchWeight}
            onChange={(e) => onUpdate({ sketchWeight: Number(e.target.value) })}
            className="studio-slider w-full"
          />
        </label>

        <label className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs">
          <div>
            <p className="font-medium text-zinc-800">그림자 경계선 표시</p>
            <p className="text-[11px] text-zinc-500">
              빛과 그림자가 나뉘는 명암 구역 경계를 점선으로 표시합니다.
            </p>
          </div>
          <input
            type="checkbox"
            checked={settings.sketchShadowBoundary}
            onChange={(e) => onUpdate({ sketchShadowBoundary: e.target.checked })}
            className="h-4 w-4 accent-[#1D4ED8] shrink-0"
          />
        </label>

        <div className="grid grid-cols-2 gap-1 rounded-lg bg-zinc-100 p-1">
          <button
            type="button"
            onClick={() => onUpdate({ sketchPencilTexture: true })}
            className={`rounded-md py-1.5 text-[11px] font-medium transition-colors ${
              settings.sketchPencilTexture
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            연필 질감 (종이 결)
          </button>
          <button
            type="button"
            onClick={() => onUpdate({ sketchPencilTexture: false })}
            className={`rounded-md py-1.5 text-[11px] font-medium transition-colors ${
              !settings.sketchPencilTexture
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            깔끔한 선화 (트레이싱)
          </button>
        </div>

        <label className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-zinc-700">윤곽선 검출 민감도</span>
            <span className="font-mono text-zinc-600 tabular-nums">
              {settings.sketchSensitivity}%
            </span>
          </div>
          <input
            type="range"
            min={10}
            max={95}
            value={settings.sketchSensitivity}
            onChange={(e) => onUpdate({ sketchSensitivity: Number(e.target.value) })}
            className="studio-slider w-full"
          />
        </label>
      </div>

      <hr className="border-zinc-200" />

      {/* Tonal Layer Breakdown & Synchronized Watercolor Technique Guide */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-zinc-900">
            <Layers className="h-4 w-4 text-[#1D4ED8]" />
            <span>명도 구간별 레이어 & 기법 가이드</span>
          </div>
          <button
            type="button"
            onClick={() => onSwitchViewMode('steps')}
            className="text-xs font-medium text-[#1D4ED8] hover:underline"
          >
            레이어 뷰
          </button>
        </div>

        {/* Honest Painter Note acknowledging Glazing, Lifting & Negative Painting */}
        <div className="mb-3 rounded-xl border border-zinc-200 bg-[#F4F5F7] p-3 text-[11px] leading-relaxed text-zinc-600">
          <div className="mb-1 flex items-center gap-1.5 font-semibold text-zinc-900">
            <Info className="h-3.5 w-3.5 text-[#1D4ED8] shrink-0" />
            <span>선택 화풍({activeStyle.label}) 기법 포인트</span>
          </div>
          <p className="text-zinc-700">{activeStyle.guideHintKo}</p>
          <p className="mt-1.5 text-zinc-500">
            수채화는 마른 뒤 겹쳐 칠하기(Glazing), 젖은 상태에서 닦아내기(Lifting), 주변을 어둡게 눌러 빛을 남기기 등 순서가 유동적입니다. 아래 4구간을 절대 순서가 아닌{' '}
            <strong className="font-medium text-zinc-700">명도별 색채·위치 참고 레이어</strong>로 활용하세요.
          </p>
        </div>

        {/* Toggle Cumulative vs Isolated Zone */}
        <div className="mb-2.5 grid grid-cols-2 gap-1 rounded-lg bg-zinc-100 p-1">
          <button
            type="button"
            onClick={() => {
              onChangeStepMaskMode('cumulative');
              onSwitchViewMode('steps');
            }}
            className={`rounded-md py-1.5 text-[11px] font-medium transition-colors ${
              stepMaskMode === 'cumulative'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            누적 레이어 (빛→어둠)
          </button>
          <button
            type="button"
            onClick={() => {
              onChangeStepMaskMode('isolated');
              onSwitchViewMode('steps');
            }}
            className={`rounded-md py-1.5 text-[11px] font-medium transition-colors ${
              stepMaskMode === 'isolated'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            이 명도 구간만 보기
          </button>
        </div>

        <div className="flex flex-col gap-2.5">
          {washSteps.map((step, idx) => {
            const active = activeStepIndex === idx;
            return (
              <div
                key={step.stepNumber}
                className={`rounded-xl border transition-colors ${
                  active ? 'border-[#1D4ED8] bg-[#1D4ED8]/[0.03]' : 'border-zinc-200 bg-white'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectStep(idx);
                    onSwitchViewMode('steps');
                  }}
                  className="flex w-full items-start justify-between gap-2 p-3 text-left"
                >
                  <div>
                    <p
                      className={`text-xs font-semibold ${
                        active ? 'text-[#1D4ED8]' : 'text-zinc-900'
                      }`}
                    >
                      {step.titleKo}
                    </p>
                    <p className="mt-0.5 text-[11px] text-zinc-500">{step.subtitleKo}</p>
                  </div>
                  <span className="font-mono text-[11px] font-medium text-zinc-500 tabular-nums shrink-0">
                    면적 {step.coveragePercent}%
                  </span>
                </button>

                {active && (
                  <div className="border-t border-zinc-200/80 px-3 pb-3 pt-2.5 text-xs">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-zinc-600">
                      <span>{step.valueRange}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-[#1D4ED8]">{step.paperConditionKo}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-zinc-800">{step.dilutionGuide}</span>
                      <span aria-hidden="true">·</span>
                      <span>{step.brushRecommendation}</span>
                    </div>

                    <p className="mt-2 text-xs leading-relaxed text-zinc-700">{step.tipsKo}</p>

                    {step.swatches.length > 0 && (
                      <div className="mt-2.5 flex flex-col gap-1.5">
                        <span className="text-[11px] font-semibold text-zinc-500">
                          이 명도 구간 주요 색채
                        </span>
                        {step.swatches.map((sw, sIdx) => (
                          <div
                            key={`${sw.achievedHex}-${sIdx}`}
                            className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-[11px]"
                          >
                            <span
                              className="h-4 w-4 rounded border border-black/15 shrink-0"
                              style={{ backgroundColor: sw.achievedHex }}
                            />
                            <span className="truncate font-medium text-zinc-800">
                              {sw.ingredients.length > 0
                                ? sw.ingredients
                                    .map((ing) => `${ing.pigment.nameKo} ${ing.ratioPercent}%`)
                                    .join(' + ')
                                : '종이 여백 유지'}
                            </span>
                            <span className="ml-auto text-[10px] text-zinc-500 whitespace-nowrap shrink-0">
                              {sw.dilutionStage.split(' ')[0]}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

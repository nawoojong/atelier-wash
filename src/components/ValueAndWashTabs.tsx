import React from 'react';
import { Contrast, Layers, RotateCcw } from 'lucide-react';
import { CanvasViewMode, WashStageMetadata } from '../types/studio';

interface ValueAndWashTabsProps {
  viewMode: CanvasViewMode;
  onChangeViewMode: (mode: CanvasViewMode) => void;
  notanColorMode: 'grayscale' | 'color';
  onChangeNotanColorMode: (mode: 'grayscale' | 'color') => void;
  washStages: WashStageMetadata[];
}

const VALUE_MODES: Array<{
  id: 'grayscale' | 'notan3' | 'notan5';
  titleKo: string;
  descKo: string;
}> = [
  {
    id: 'grayscale',
    titleKo: '연속 흑백 (Oklab L)',
    descKo: '채도를 완전히 제거해 순수한 지각 명암 대비와 그라데이션을 점검합니다.',
  },
  {
    id: 'notan3',
    titleKo: '3단계 덩어리 계조',
    descKo: '밝은 여백/초벌 · 중간 톤 덩어리 · 핵심 암부 3단으로 큼직하게 단순화합니다.',
  },
  {
    id: 'notan5',
    titleKo: '5단계 계조 맵',
    descKo: '하이라이트부터 최심부 어둠까지 붓질 단위의 5개 명도 그룹으로 나눕니다.',
  },
];

export const ValueAndWashTabs: React.FC<ValueAndWashTabsProps> = ({
  viewMode,
  onChangeViewMode,
  notanColorMode,
  onChangeNotanColorMode,
  washStages,
}) => {
  const isAnalyzingOverlay =
    viewMode === 'grayscale' ||
    viewMode === 'notan3' ||
    viewMode === 'notan5' ||
    viewMode === 'wash1' ||
    viewMode === 'wash2' ||
    viewMode === 'wash3' ||
    viewMode === 'wash4';

  return (
    <div className="flex flex-col gap-5">
      {/* Clear Reset / Return to Normal Simulation Bar */}
      <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-[#F8F9FA] px-3 py-2.5">
        <span className="text-[11px] font-medium text-zinc-700">
          {isAnalyzingOverlay
            ? '현재 계조/워시 단계 미리보기 중'
            : '원하는 계조나 워시 단계를 눌러 확인하세요'}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onChangeViewMode('original')}
            className={`inline-flex min-h-[30px] items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
              viewMode === 'original'
                ? 'border-[#111827] bg-[#111827] text-white'
                : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
            }`}
          >
            원본 보기
          </button>
          <button
            type="button"
            onClick={() => onChangeViewMode('limited')}
            className={`inline-flex min-h-[30px] items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
              viewMode === 'limited'
                ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                : 'border-[#1D4ED8]/35 bg-[#1D4ED8]/8 text-[#1D4ED8] hover:bg-[#1D4ED8]/15'
            }`}
          >
            <RotateCcw className="h-3 w-3" />
            <span>기본 화면 복귀</span>
          </button>
        </div>
      </div>

      {/* Perceptual Value Study (Continuous, 3-step & 5-step Notan with Grayscale / Color Toggle) */}
      <section className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Contrast className="h-3.5 w-3.5 text-[#1D4ED8]" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
              명암 계조 분석 (3·5단)
            </h3>
          </div>

          <div className="flex items-center rounded-lg border border-zinc-200 bg-zinc-100 p-0.5">
            <button
              type="button"
              onClick={() => onChangeNotanColorMode('grayscale')}
              className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                notanColorMode === 'grayscale'
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              흑백 계조
            </button>
            <button
              type="button"
              onClick={() => onChangeNotanColorMode('color')}
              className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                notanColorMode === 'color'
                  ? 'bg-white text-[#1D4ED8] font-semibold shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              컬러 계조
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          {VALUE_MODES.map((m) => {
            const active = viewMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onChangeViewMode(active ? 'limited' : m.id)}
                className={`flex flex-col items-start rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                  active
                    ? 'border-[#1D4ED8] bg-[#1D4ED8]/6'
                    : 'border-zinc-200 bg-white hover:bg-zinc-50'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span
                    className={`text-xs font-semibold ${
                      active ? 'text-[#1D4ED8]' : 'text-zinc-900'
                    }`}
                  >
                    {m.titleKo}
                    {m.id !== 'grayscale'
                      ? notanColorMode === 'color'
                        ? ' · 컬러'
                        : ' · 흑백'
                      : ''}
                  </span>
                  {active && (
                    <span className="text-[10.5px] font-medium text-[#1D4ED8]">
                      다시 눌러 해제
                    </span>
                  )}
                </div>
                <span className="mt-0.5 text-[11px] leading-relaxed text-zinc-600">{m.descKo}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4-Stage Wash Sequencer */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center gap-1.5">
          <Layers className="h-3.5 w-3.5 text-[#1D4ED8]" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            4단계 워시 작화 순서 (Light → Dark)
          </h3>
        </div>

        <div className="flex flex-col gap-2">
          {washStages.map((stage) => {
            const active = viewMode === stage.viewMode;
            return (
              <div
                key={stage.stepNumber}
                className={`overflow-hidden rounded-xl border transition-colors ${
                  active ? 'border-[#1D4ED8] bg-[#1D4ED8]/[0.03]' : 'border-zinc-200 bg-white'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onChangeViewMode(active ? 'limited' : stage.viewMode)}
                  className="flex w-full items-start justify-between gap-2 p-3 text-left hover:bg-zinc-50/80"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-xs font-semibold ${
                          active ? 'text-[#1D4ED8]' : 'text-zinc-900'
                        }`}
                      >
                        {stage.titleKo}
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-zinc-600 tabular-nums shrink-0">
                        면적 {stage.coveragePercent}%
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-zinc-500">{stage.subtitleKo}</p>
                    <p className="mt-1 font-mono text-[10.5px] text-zinc-600">
                      {stage.dilutionGuideKo} · {stage.paperConditionKo}
                    </p>
                  </div>
                </button>

                {active && (
                  <div className="border-t border-zinc-200/80 bg-white px-3 py-2.5">
                    <p className="text-[11px] leading-relaxed text-zinc-700">{stage.tipsKo}</p>

                    {stage.recommendedRecipes.length > 0 && (
                      <div className="mt-2.5 flex flex-col gap-1.5 border-t border-zinc-100 pt-2">
                        <span className="text-[10.5px] font-semibold text-zinc-500">
                          이 단계 추천 조색 레시피
                        </span>
                        {stage.recommendedRecipes.map((rec, idx) => (
                          <div
                            key={`${rec.achievedHex}-${idx}`}
                            className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-[#FAFAFA] px-2.5 py-1.5"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="h-4 w-4 rounded-sm border border-black/15 shrink-0"
                                style={{ backgroundColor: rec.achievedHex }}
                              />
                              <span className="truncate text-[11px] font-medium text-zinc-900">
                                {rec.ingredients
                                  .map((ing) => `${ing.pigment.nameKo} ${ing.ratioPercent}%`)
                                  .join(' + ')}
                              </span>
                            </div>
                            <span className="font-mono text-[10px] text-zinc-500 tabular-nums shrink-0">
                              물 {rec.waterPercent}%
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
      </section>
    </div>
  );
};

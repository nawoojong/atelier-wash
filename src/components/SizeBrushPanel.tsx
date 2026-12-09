import React from 'react';
import {
  ArrowLeftRight,
  Bug,
  ChevronDown,
  Crop,
  Layers,
  PenTool,
  Ruler,
  SlidersHorizontal,
  Sparkles,
  Sun,
} from 'lucide-react';
import {
  MODE_SHADER_CONFIGS,
  PAPER_SIZE_PRESETS,
  SIMPLIFICATION_PRESETS,
} from '../data/pigments';
import {
  LinerNibPreset,
  LinerShadowMode,
  PaperAspectFitMode,
  SimplificationPresetId,
  SizeMetrics,
  StylePresetId,
  WatercolorSettings,
} from '../types/studio';

interface SizeBrushPanelProps {
  settings: WatercolorSettings;
  sizeMetrics: SizeMetrics | null;
  recommendedStyleId: StylePresetId | null;
  isDebugQuery?: boolean;
  onSelectStylePreset: (id: StylePresetId) => void;
  onUpdate: (patch: Partial<WatercolorSettings>) => void;
}

const ASPECT_MODES: Array<{ id: PaperAspectFitMode; label: string }> = [
  { id: 'original', label: '사진 비율' },
  { id: 'crop', label: '화지 채우기(크롭)' },
  { id: 'fit', label: '화지 맞춤(여백)' },
];

const DEBUG_PASS_OPTIONS: Array<{ pass: 1 | 2 | 3 | 4; label: string; desc: string }> = [
  { pass: 1, label: 'Pass 1', desc: '붓결 색면' },
  { pass: 2, label: 'Pass 2', desc: '번짐 · 웻엣지' },
  { pass: 3, label: 'Pass 3', desc: '선화 · 팔레트' },
  { pass: 4, label: 'Pass 4', desc: '최종 종이질감' },
];

export const SizeBrushPanel: React.FC<SizeBrushPanelProps> = ({
  settings,
  sizeMetrics,
  recommendedStyleId,
  isDebugQuery = false,
  onSelectStylePreset,
  onUpdate,
}) => {
  const activeStyle =
    MODE_SHADER_CONFIGS.find((p) => p.id === settings.stylePresetId) ?? MODE_SHADER_CONFIGS[0];

  const handleSelectPaper = (id: string) => {
    const preset = PAPER_SIZE_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    onUpdate({
      paperPresetId: preset.id,
      paperWidthCm: preset.widthCm,
      paperHeightCm: preset.heightCm,
    });
  };

  const handleSelectSimplification = (id: SimplificationPresetId) => {
    const preset = SIMPLIFICATION_PRESETS.find((s) => s.id === id);
    if (!preset) return;
    onUpdate({
      simplificationPresetId: preset.id,
      simplificationScale: preset.abstractionLevel,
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
      {/* 1. 6 Subject-Adaptive Watercolor Modes + 3 Core Intuitive Sliders */}
      <div className="flex flex-col gap-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-zinc-900">
            <Sparkles className="h-4 w-4 text-[#1D4ED8]" />
            <span>피사체별 수채화 모드 (6종)</span>
          </div>
          <button
            type="button"
            onClick={() =>
              onUpdate({
                detailOffset: 0,
                brushOffset: 0,
                wetnessSpread: 50,
                washTransparency: 24,
                wetEdgeIntensity: 55,
                paperGrain: 45,
                inkLineStrength: 65,
                paletteRemapStrength: 58,
                debugPass: 4,
              })
            }
            className="text-[11px] font-medium text-[#1D4ED8] hover:underline"
          >
            기본 수치 복원
          </button>
        </div>

        <div className="grid grid-cols-1 gap-1.5">
          {MODE_SHADER_CONFIGS.map((preset) => {
            const active = settings.stylePresetId === preset.id;
            const isRec = recommendedStyleId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectStylePreset(preset.id)}
                className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                  active
                    ? 'border-[#1D4ED8] bg-[#1D4ED8]/6 text-[#111827]'
                    : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`text-xs font-semibold ${
                        active ? 'text-[#1D4ED8]' : 'text-zinc-900'
                      }`}
                    >
                      {preset.label}
                    </span>
                    {isRec && (
                      <span className="text-[10px] font-medium text-[#1D4ED8]">· 사진 추천</span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-zinc-500">{preset.subtitle}</p>
                </div>
                <span className="text-[10px] text-zinc-400 whitespace-nowrap shrink-0">
                  {preset.recommendTag}
                </span>
              </button>
            );
          })}
        </div>

        {/* Progressive Disclosure: Waterproof Pigment Liner & Cross-Hatching */}
        <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <PenTool className="h-3.5 w-3.5 text-[#1D4ED8]" />
              <span className="text-xs font-semibold text-zinc-900">
                피그먼트 라이너 (방수 펜화)
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.pigmentLiner.enabled}
              onClick={() =>
                onUpdate({
                  pigmentLiner: {
                    ...settings.pigmentLiner,
                    enabled: !settings.pigmentLiner.enabled,
                  },
                })
              }
              className={`inline-flex min-w-[54px] items-center justify-center rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                settings.pigmentLiner.enabled
                  ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                  : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100'
              }`}
            >
              {settings.pigmentLiner.enabled ? 'ON' : 'OFF'}
            </button>
          </div>

          {settings.pigmentLiner.enabled && (
            <div className="mt-3 flex flex-col gap-3 border-t border-zinc-200/80 pt-3">
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[11px]">
                  <span className="font-medium text-zinc-700">펜촉 굵기</span>
                  <span className="font-mono text-zinc-500 tabular-nums">
                    {settings.pigmentLiner.nibPreset}mm
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {([
                    { id: '0.1', label: '0.1 세필' },
                    { id: '0.3', label: '0.3 표준' },
                    { id: '0.5', label: '0.5 굵게' },
                  ] as Array<{ id: LinerNibPreset; label: string }>).map((nib) => {
                    const active = settings.pigmentLiner.nibPreset === nib.id;
                    return (
                      <button
                        key={nib.id}
                        type="button"
                        onClick={() =>
                          onUpdate({
                            pigmentLiner: {
                              ...settings.pigmentLiner,
                              nibPreset: nib.id,
                            },
                          })
                        }
                        className={`rounded-lg border py-1.5 text-[11px] font-medium transition-colors tabular-nums ${
                          active
                            ? 'border-[#1D4ED8] bg-white text-[#1D4ED8] shadow-xs'
                            : 'border-zinc-200 bg-white/70 text-zinc-600 hover:bg-white'
                        }`}
                      >
                        {nib.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-[11px] font-medium text-zinc-700">
                  음영 표현
                </span>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-zinc-200/70 p-0.5">
                  {([
                    { id: 'contour-only', label: '외곽선만' },
                    { id: 'contour-with-hatching', label: '암부 해칭 포함' },
                  ] as Array<{ id: LinerShadowMode; label: string }>).map((opt) => {
                    const active = settings.pigmentLiner.shadowMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          onUpdate({
                            pigmentLiner: {
                              ...settings.pigmentLiner,
                              shadowMode: opt.id,
                            },
                          })
                        }
                        className={`rounded-md py-1.5 text-[11px] font-medium transition-colors ${
                          active
                            ? 'bg-white text-zinc-900 shadow-xs'
                            : 'text-zinc-600 hover:text-zinc-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {settings.pigmentLiner.shadowMode === 'contour-with-hatching' && (
                <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-[11px] text-zinc-700">
                  <input
                    type="checkbox"
                    checked={settings.pigmentLiner.replaceDarkWashWithHatch}
                    onChange={(e) =>
                      onUpdate({
                        pigmentLiner: {
                          ...settings.pigmentLiner,
                          replaceDarkWashWithHatch: e.target.checked,
                        },
                      })
                    }
                    className="mt-0.5 h-3.5 w-3.5 accent-[#1D4ED8] shrink-0"
                  />
                  <span>어두운 곳은 짙은 물감 대신 펜 해칭으로 대체</span>
                </label>
              )}
            </div>
          )}
        </div>

        {/* Core 3 Sliders Always Visible */}
        <div className="flex flex-col gap-3 pt-1">
          <SliderRow
            label="화풍 강도 · 붓터치 크기"
            valueLabel={
              sizeMetrics
                ? `${sizeMetrics.brushScaleRatio.toFixed(2)}× (${settings.brushOffset > 0 ? '+' : ''}${settings.brushOffset})`
                : `${settings.brushOffset > 0 ? '+' : ''}${settings.brushOffset}`
            }
            min={-50}
            max={50}
            value={settings.brushOffset}
            onChange={(v) => onUpdate({ brushOffset: v })}
            hint="오른쪽으로 올릴수록 넓은 붓결로 큰 색면이 시원하게 정리됩니다."
          />

          <SliderRow
            label="물 번짐 정도 (Wetness)"
            valueLabel={`${settings.wetnessSpread}%`}
            min={0}
            max={100}
            value={settings.wetnessSpread}
            onChange={(v) => onUpdate({ wetnessSpread: v })}
            hint="높을수록 색면 경계가 물결처럼 자연스럽게 번집니다."
          />

          <SliderRow
            label="팔레트 반영도 (색온도 균형)"
            valueLabel={`${settings.paletteRemapStrength}%`}
            min={0}
            max={100}
            value={settings.paletteRemapStrength}
            onChange={(v) => onUpdate({ paletteRemapStrength: v })}
            hint="0%는 사진 본연의 색감을 유지하고, 높일수록 보유 팔레트 물감 색채로 맞춥니다."
          />
        </div>
      </div>

      <hr className="border-zinc-200" />

      {/* 2. Painter Simplification Level */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-zinc-900">
            <Layers className="h-4 w-4 text-[#1D4ED8]" />
            <span>묘사 밀도 & 단순화</span>
          </div>
          <span className="text-[11px] text-zinc-500">화지 크기 자동 연동</span>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {SIMPLIFICATION_PRESETS.map((item) => {
            const active = settings.simplificationPresetId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectSimplification(item.id)}
                className={`flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-colors ${
                  active
                    ? 'border-[#1D4ED8] bg-[#1D4ED8]/6 text-[#1D4ED8]'
                    : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-1">
                  <span className="text-xs font-semibold">{item.name}</span>
                  <span className="text-[10px] text-zinc-500">{item.badgeLabel}</span>
                </div>
                <span className="mt-0.5 line-clamp-1 text-[10px] text-zinc-500">
                  {item.description}
                </span>
              </button>
            );
          })}
        </div>

        {sizeMetrics && (
          <div className="mt-2.5 rounded-xl border border-zinc-200 bg-[#F4F5F7] p-3">
            <p className="text-xs font-semibold text-zinc-900">
              {sizeMetrics.simplificationLabelKo}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-zinc-600">
              {sizeMetrics.recommendationKo}
            </p>
            <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">
              {sizeMetrics.multiBrushNoteKo}
            </p>
          </div>
        )}
      </div>

      <hr className="border-zinc-200" />

      {/* 3. Paper Size & Aspect Ratio */}
      <div>
        <div className="mb-2.5 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-zinc-900">
            <Ruler className="h-4 w-4 text-[#1D4ED8]" />
            <span>그릴 화지 규격 (종이 크기)</span>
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

      {/* 4. Progressive Disclosure: Fine Texture, Pre-Adjustment & 4-Pass Debug Inspector */}
      <details open={isDebugQuery} className="group rounded-xl border border-zinc-200 bg-white">
        <summary className="flex cursor-pointer list-none items-center justify-between px-3.5 py-2.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-50">
          <span className="flex items-center gap-1.5">
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#1D4ED8]" />
            <span>고급 조절 (종이 질감 · 사진 보정 · 단계 검증)</span>
          </span>
          <ChevronDown className="h-4 w-4 text-zinc-400 transition-transform group-open:rotate-180" />
        </summary>

        <div className="flex flex-col gap-3.5 border-t border-zinc-200 px-3.5 py-3.5">
          <SliderRow
            label="세부 윤곽 보존 ↔ 큰 면 정리"
            valueLabel={`${settings.detailOffset > 0 ? '+' : ''}${settings.detailOffset}`}
            min={-50}
            max={50}
            value={settings.detailOffset}
            onChange={(v) => onUpdate({ detailOffset: v })}
          />

          <SliderRow
            label="수채화지 요철 (Paper Tooth)"
            valueLabel={`${settings.paperGrain}%`}
            min={0}
            max={100}
            value={settings.paperGrain}
            onChange={(v) => onUpdate({ paperGrain: v })}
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

          {!settings.pigmentLiner.enabled && activeStyle.inkLineStrength > 0 && (
            <SliderRow
              label="잉크 / 밑그림 선 강도 (DoG)"
              valueLabel={`${settings.inkLineStrength}%`}
              min={0}
              max={100}
              value={settings.inkLineStrength}
              onChange={(v) => onUpdate({ inkLineStrength: v })}
            />
          )}

          <div className="border-t border-zinc-100 pt-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800">
                <Sun className="h-3.5 w-3.5 text-[#1D4ED8]" />
                <span>사진 전처리 및 보정</span>
              </span>
              <button
                type="button"
                onClick={() =>
                  onUpdate({
                    preExposure: 0,
                    preContrast: 0,
                    preWarmth: 0,
                    preShadowLift: 28,
                    preHighlightCompress: 24,
                    preLocalContrast: 22,
                    preAutoWhiteBalance: false,
                  })
                }
                className="text-[11px] font-medium text-[#1D4ED8] hover:underline"
              >
                전처리 초기화
              </button>
            </div>

            <div className="flex flex-col gap-3">
              <label className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-2 text-xs">
                <span className="font-medium text-zinc-700">자동 화이트밸런스 (색온도 중화)</span>
                <input
                  type="checkbox"
                  checked={settings.preAutoWhiteBalance}
                  onChange={(e) => onUpdate({ preAutoWhiteBalance: e.target.checked })}
                  className="h-4 w-4 accent-[#1D4ED8]"
                />
              </label>

              <SliderRow
                label="국소 암부 복원 (Shadow Lift)"
                valueLabel={`${settings.preShadowLift}%`}
                min={0}
                max={100}
                value={settings.preShadowLift}
                onChange={(v) => onUpdate({ preShadowLift: v })}
                hint="하늘은 날리지 않고 처마·골목 등 어두운 영역의 형태만 살립니다."
              />

              <SliderRow
                label="하이라이트 여백 압축"
                valueLabel={`${settings.preHighlightCompress}%`}
                min={0}
                max={100}
                value={settings.preHighlightCompress}
                onChange={(v) => onUpdate({ preHighlightCompress: v })}
              />

              <SliderRow
                label="로컬 명암 대비 (빛·그림자 분리)"
                valueLabel={`${settings.preLocalContrast}%`}
                min={0}
                max={100}
                value={settings.preLocalContrast}
                onChange={(v) => onUpdate({ preLocalContrast: v })}
              />

              <SliderRow
                label="전체 노출 (밝기)"
                valueLabel={`${settings.preExposure > 0 ? '+' : ''}${settings.preExposure}`}
                min={-40}
                max={40}
                value={settings.preExposure}
                onChange={(v) => onUpdate({ preExposure: v })}
              />

              <SliderRow
                label="전체 명암 대비"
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
          </div>

          <div className="border-t border-zinc-100 pt-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800">
                <Bug className="h-3.5 w-3.5 text-[#1D4ED8]" />
                <span>4-Pass 파이프라인 단계 검증</span>
              </span>
              {settings.debugPass < 4 && (
                <button
                  type="button"
                  onClick={() => onUpdate({ debugPass: 4 })}
                  className="text-[11px] font-medium text-amber-700 hover:underline"
                >
                  최종(Pass 4) 복귀
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {DEBUG_PASS_OPTIONS.map((item) => {
                const active = settings.debugPass === item.pass;
                return (
                  <button
                    key={item.pass}
                    type="button"
                    onClick={() => onUpdate({ debugPass: item.pass })}
                    className={`flex flex-col items-start rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                      active
                        ? 'border-[#1D4ED8] bg-[#1D4ED8]/6 text-[#1D4ED8]'
                        : 'border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100'
                    }`}
                  >
                    <span className="font-mono text-[11px] font-semibold">{item.label}</span>
                    <span className="text-[10px] text-zinc-500">{item.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </details>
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

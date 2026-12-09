export type PigmentOpacity = 'transparent' | 'semi-transparent' | 'semi-opaque';
export type PigmentTemperature = 'warm' | 'cool' | 'neutral';

export interface Pigment {
  id: string;
  code: string;
  nameKo: string;
  nameEn: string;
  hex: string;
  rgb: [number, number, number];
  opacity: PigmentOpacity;
  granulating: boolean;
  temperature: PigmentTemperature;
  isCustom?: boolean;
}

export interface PalettePreset {
  id: string;
  name: string;
  description: string;
  pigmentIds: string[];
}

export interface PaperSizePreset {
  id: string;
  name: string;
  category: string;
  widthCm: number;
  heightCm: number;
}

export type SimplificationPresetId = 'fine' | 'balanced' | 'broad' | 'impressionist';

export interface SimplificationPreset {
  id: SimplificationPresetId;
  name: string;
  badgeLabel: string;
  abstractionLevel: number; // 1 (fine) .. 4 (bold simplification)
  description: string;
}

export type WatercolorModeId =
  | 'standard'
  | 'landscape'
  | 'portrait'
  | 'botanical'
  | 'food'
  | 'urban';

export type StylePresetId = WatercolorModeId;

export interface ModeShaderConfig {
  id: WatercolorModeId;
  label: string;
  subtitle: string;
  recommendTag: string;
  guideHintKo: string;
  smoothRadiusPx: number;
  edgeThreshold: number;
  anisotropyStrength: number;
  warpDisplacementPx: number;
  warpNoiseScale: number;
  wetEdgeStrength: number;
  inkLineStrength: number;
  saturationBoost: number;
  contrastBoost: number;
  highlightClip: number;
  paperStrength: number;
  xdogSigma: number;
  xdogSharpness: number;
  xdogThreshold: number;
  sketchHighlightSuppress: number;
  sketchCoherenceBoost: number;
}

export type StudioViewMode = 'watercolor' | 'compare' | 'value' | 'sketch' | 'steps';

export type GridOverlayMode = 'none' | 'thirds' | 'golden' | 'grid3' | 'grid4' | 'cm';

export type PaperAspectFitMode = 'original' | 'crop' | 'fit';

export type DilutionStage =
  | '종이 여백 (물감 없음)'
  | '옅은 글레이징 (맑은 물 위주)'
  | '중간 톤 (표준 수채 농도)'
  | '진한 원액 (물기 최소)';

export type PaperWetnessGuide =
  | '젖은 종이 (Wet-on-Wet)'
  | '마른 종이 (Wet-on-Dry)'
  | '반건조~마른 종이';

export type LinerNibPreset = '0.1' | '0.3' | '0.5';
export type LinerShadowMode = 'contour-only' | 'contour-with-hatching';

export interface PigmentLinerConfig {
  enabled: boolean;
  nibPreset: LinerNibPreset;
  shadowMode: LinerShadowMode;
  replaceDarkWashWithHatch: boolean;
}

export interface WatercolorSettings {
  stylePresetId: WatercolorModeId;
  paperPresetId: string;
  paperWidthCm: number;
  paperHeightCm: number;
  aspectFitMode: PaperAspectFitMode;
  cmGridStepCm: 1 | 2 | 5;
  simplificationPresetId: SimplificationPresetId;
  simplificationScale: number;
  /** Pass 0 Photo Pre-Conditioning controls */
  preExposure: number; // -40 to +40
  preContrast: number; // -40 to +40
  preWarmth: number; // -40 to +40
  preShadowLift: number; // 0 to 100
  preHighlightCompress: number; // 0 to 100
  preLocalContrast: number; // 0 to 100
  preAutoWhiteBalance: boolean;
  /** Core user controls */
  detailOffset: number; // -50 to +50
  brushOffset: number; // -50 to +50
  wetnessSpread: number; // 0 to 100
  washTransparency: number; // 0 to 75
  wetEdgeIntensity: number; // 0 to 100
  paperGrain: number; // 0 to 100
  inkLineStrength: number; // 0 to 100
  paletteRemapStrength: number; // 0 to 100 (default 58 balanced warmth + palette)
  /** Pass 5 Waterproof Pigment Liner & Cross-Hatching */
  pigmentLiner: PigmentLinerConfig;
  /** Debug Pass Inspector (1..4, 4 = final output) */
  debugPass: 1 | 2 | 3 | 4;
  /** Value map quantization steps */
  valueSteps: 3 | 5 | 7;
  /** Sketch underdrawing line sensitivity (0 to 100) */
  sketchSensitivity: number;
  /** Sketch detail simplification (0 = fine, 100 = very bold contour only) */
  sketchSimplification: number;
  /** Sketch line darkness/weight (20 to 100) */
  sketchWeight: number;
  /** Show 3-step tonal shadow boundary dashed guidelines */
  sketchShadowBoundary: boolean;
  /** True = Graphite texture on paper tooth; False = Crisp clean tracing lines */
  sketchPencilTexture: boolean;
}

export interface SizeMetrics {
  effectiveBrushRadius: number;
  effectiveDetailPreserve: number;
  brushScaleRatio: number;
  simplificationLabelKo: string;
  recommendationKo: string;
  multiBrushNoteKo: string;
}

export interface MixingIngredient {
  pigment: Pigment;
  ratioPercent: number;
}

export interface MixingRecipe {
  targetHex: string;
  targetRgb: [number, number, number];
  achievedHex: string;
  deltaE: number;
  isOutOfGamut: boolean;
  ingredients: MixingIngredient[];
  dilutionStage: DilutionStage;
  paperWetness: PaperWetnessGuide;
  noteKo: string;
}

export interface WashStepGuide {
  stepNumber: 1 | 2 | 3 | 4;
  titleKo: string;
  subtitleKo: string;
  valueRange: string;
  dilutionGuide: string;
  paperConditionKo: string;
  brushRecommendation: string;
  tipsKo: string;
  swatches: MixingRecipe[];
  coveragePercent: number;
}

export interface SampleScene {
  id: string;
  titleKo: string;
  categoryKo: string;
  src: string;
  descriptionKo: string;
}

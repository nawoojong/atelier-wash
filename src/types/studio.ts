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

export interface BrushPreset {
  id: string;
  name: string;
  sizeLabel: string;
  tipWidthMm: number;
  description: string;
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

export interface WatercolorSettings {
  paperPresetId: string;
  paperWidthCm: number;
  paperHeightCm: number;
  aspectFitMode: PaperAspectFitMode;
  cmGridStepCm: 1 | 2 | 5;
  brushPresetId: string;
  brushTipMm: number;
  /** Pre-adjustment controls before watercolor conversion */
  preExposure: number; // -40 to +40
  preContrast: number; // -40 to +40
  preWarmth: number; // -40 to +40
  /** Manual override/nudge for detail simplification (-50 to +50, 0 = auto from paper & brush) */
  detailOffset: number;
  /** Manual override/nudge for brush stroke abstraction (-50 to +50, 0 = auto from paper & brush) */
  brushOffset: number;
  /** Watercolor wash dilution / paper transparency (0 to 100) */
  washTransparency: number;
  /** Wet-edge pooling intensity (0 to 100) */
  wetEdgeIntensity: number;
  /** Cold-press paper grain & pigment granulation intensity (0 to 100) */
  paperGrain: number;
  /** Palette color remapping strength (0 to 100) */
  paletteRemapStrength: number;
  /** Value map quantization steps */
  valueSteps: 3 | 5 | 7;
  /** Sketch underdrawing line sensitivity (0 to 100) */
  sketchSensitivity: number;
  /** Sketch line darkness/weight (0 to 100) */
  sketchWeight: number;
}

export interface SizeMetrics {
  effectiveBrushRadius: number;
  effectiveDetailPreserve: number;
  strokeToPaperPercent: number;
  simplificationLabelKo: string;
  recommendationKo: string;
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

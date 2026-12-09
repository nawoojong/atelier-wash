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
  /** Relative tinting power (0.4 .. 1.6) for subtractive K-M absorption */
  tintStrength?: number;
  isCustom?: boolean;
}

export interface PalettePreset {
  id: string;
  name: string;
  badgeKo: string;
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

export type CanvasViewMode =
  | 'limited'
  | 'original'
  | 'compare'
  | 'gamut'
  | 'grayscale'
  | 'notan3'
  | 'notan5'
  | 'wash1'
  | 'wash2'
  | 'wash3'
  | 'wash4';

export type GridOverlayMode = 'none' | 'thirds' | 'golden' | 'grid3' | 'grid4' | 'cm';

export type EyedropperSampleRadius = 7 | 11 | 15;

export type DilutionMetaphor = 'paper' | 'tea' | 'milk' | 'cream';

export type PaperWetnessGuide =
  | '젖은 종이 (Wet-on-Wet)'
  | '마른 종이 (Wet-on-Dry)'
  | '반건조~마른 종이';

export interface MixingIngredient {
  pigment: Pigment;
  ratioPercent: number;
}

export interface MixingRecipe {
  targetHex: string;
  targetRgb: [number, number, number];
  achievedHex: string;
  achievedRgb: [number, number, number];
  /** Match score 0..100 based on perceptual Oklab distance */
  matchPercent: number;
  /** Perceptual Oklab distance scaled (0..100 equivalent) */
  deltaE: number;
  isOutOfGamut: boolean;
  ingredients: MixingIngredient[];
  /** 0..100 water proportion */
  waterPercent: number;
  dilutionMetaphor: DilutionMetaphor;
  dilutionLabelKo: string;
  paperWetness: PaperWetnessGuide;
  /** Munsell / drawing tonal scale 1 (darkest) .. 9 (paper white) */
  munsellValue: number;
  oklabL: number;
  noteKo: string;
}

export interface PinnedColorSample {
  id: string;
  index: number;
  normX: number;
  normY: number;
  sampledRgb: [number, number, number];
  recipe: MixingRecipe;
}

export interface GamutSuggestion {
  pigment: Pigment;
  outOfGamutCoverageGainPercent: number;
  reasonKo: string;
}

export interface GamutAnalysisSummary {
  inGamutPercent: number;
  outOfGamutPercent: number;
  meanDeltaE: number;
  suggestions: GamutSuggestion[];
}

export interface WashStageMetadata {
  stepNumber: 1 | 2 | 3 | 4;
  viewMode: 'wash1' | 'wash2' | 'wash3' | 'wash4';
  titleKo: string;
  subtitleKo: string;
  dilutionGuideKo: string;
  paperConditionKo: string;
  coveragePercent: number;
  tipsKo: string;
  recommendedRecipes: MixingRecipe[];
}

export interface SampleScene {
  id: string;
  titleKo: string;
  categoryKo: string;
  src: string;
  descriptionKo: string;
  isPhotoReference?: boolean;
}

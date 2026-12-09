import pigmentsRaw from './pigments.json';
import palettePresetsRaw from './palettePresets.json';
import { PalettePreset, PaperSizePreset, Pigment } from '../types/studio';

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

type RawPigment = Omit<Pigment, 'rgb'>;

export const STANDARD_PIGMENTS: Pigment[] = (pigmentsRaw as RawPigment[]).map((p) => ({
  ...p,
  rgb: parseHex(p.hex),
}));

export const PALETTE_PRESETS: PalettePreset[] = palettePresetsRaw as PalettePreset[];

export const PAPER_SIZE_PRESETS: PaperSizePreset[] = [
  { id: 'postcard', name: '엽서 (Postcard)', category: '소형', widthCm: 10.0, heightCm: 15.0 },
  { id: 'a5', name: 'A5 스케치북', category: '소형', widthCm: 14.8, heightCm: 21.0 },
  { id: 'a4', name: 'A4 용지', category: '중형', widthCm: 21.0, heightCm: 29.7 },
  { id: 'f4', name: '4호 (F4)', category: '호수', widthCm: 33.3, heightCm: 24.2 },
  { id: '8jeol', name: '8절 도화지', category: '절지', widthCm: 27.2, heightCm: 39.4 },
  { id: 'f6', name: '6호 (F6)', category: '호수', widthCm: 40.9, heightCm: 31.8 },
  { id: '4jeol', name: '4절 도화지', category: '절지', widthCm: 39.4, heightCm: 54.5 },
];

export const DEFAULT_STUDIO_IMAGE_SRC = './assets/aistudio/sample_03_golden_d3f11d13.PNG';

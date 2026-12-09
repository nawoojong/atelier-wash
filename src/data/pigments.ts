import {
  ModeShaderConfig,
  PalettePreset,
  PaperSizePreset,
  Pigment,
  SampleScene,
  SimplificationPreset,
} from '../types/studio';
import sampleBotanicalImg from '../assets/images/sample_botanical_still_life_1796745160956.jpg';
import sampleCoastalImg from '../assets/images/sample_coastal_harbor_1796745163376.jpg';
import sampleUrbanImg from '../assets/images/sample_urban_alley_1796745162351.jpg';

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function makePigment(
  id: string,
  code: string,
  nameKo: string,
  nameEn: string,
  hex: string,
  opacity: Pigment['opacity'],
  granulating: boolean,
  temperature: Pigment['temperature']
): Pigment {
  return {
    id,
    code,
    nameKo,
    nameEn,
    hex,
    rgb: parseHex(hex),
    opacity,
    granulating,
    temperature,
  };
}

export const STANDARD_PIGMENTS: Pigment[] = [
  makePigment('lemon-yellow', 'PY3', '레몬 옐로우', 'Hansa Yellow Light', '#F3E524', 'transparent', false, 'cool'),
  makePigment('cadmium-yellow', 'PY35', '카드뮴 옐로우', 'Cadmium Yellow Medium', '#F7B500', 'semi-opaque', false, 'warm'),
  makePigment('yellow-ochre', 'PY42', '옐로우 오커', 'Yellow Ochre', '#C98A2C', 'semi-opaque', true, 'warm'),
  makePigment('raw-sienna', 'PBr7', '로우 시에나', 'Raw Sienna', '#BD762A', 'transparent', true, 'warm'),
  makePigment('pyrole-orange', 'PO73', '피롤 오렌지', 'Pyrrol Orange', '#E85319', 'semi-transparent', false, 'warm'),
  makePigment('cadmium-red', 'PR108', '카드뮴 레드', 'Cadmium Red Light', '#D63022', 'semi-opaque', false, 'warm'),
  makePigment('alizarin-crimson', 'PR177', '알리자린 크림슨', 'Permanent Alizarin', '#9B1B30', 'transparent', false, 'cool'),
  makePigment('quinacridone-rose', 'PV19', '퀴나크리돈 로즈', 'Quinacridone Rose', '#C82A6B', 'transparent', false, 'cool'),
  makePigment('dioxazine-violet', 'PV23', '바이올렛', 'Dioxazine Violet', '#4C286D', 'transparent', false, 'cool'),
  makePigment('ultramarine', 'PB29', '프렌치 울트라마린', 'French Ultramarine', '#243B94', 'transparent', true, 'warm'),
  makePigment('cobalt-blue', 'PB28', '코발트 블루', 'Cobalt Blue', '#2459B8', 'semi-transparent', true, 'neutral'),
  makePigment('phthalo-blue', 'PB15:3', '프탈로 블루', 'Phthalo Blue GS', '#0C529C', 'transparent', false, 'cool'),
  makePigment('cerulean-blue', 'PB35', '세룰리안 블루', 'Cerulean Blue', '#2B83B8', 'semi-opaque', true, 'cool'),
  makePigment('indigo', 'PB60', '인디고', 'Indigo', '#1D2948', 'semi-transparent', false, 'cool'),
  makePigment('phthalo-green', 'PG7', '비리디안 / 프탈로 그린', 'Phthalo Green BS', '#0E6B4F', 'transparent', false, 'cool'),
  makePigment('sap-green', 'PG7+PY150', '샙 그린', 'Sap Green', '#4F772D', 'transparent', false, 'warm'),
  makePigment('olive-green', 'PG17', '올리브 그린', 'Olive Green', '#5E682B', 'semi-transparent', true, 'warm'),
  makePigment('burnt-sienna', 'PBr7', '번트 시에나', 'Burnt Sienna', '#8E3E22', 'transparent', true, 'warm'),
  makePigment('burnt-umber', 'PBr7', '번트 엄버', 'Burnt Umber', '#4F3122', 'semi-transparent', false, 'warm'),
  makePigment('raw-umber', 'PBr7', '로우 엄버', 'Raw Umber', '#5B4930', 'semi-transparent', true, 'cool'),
  makePigment('sepia', 'PBr7+PBk7', '세피아', 'Sepia', '#392A21', 'semi-opaque', false, 'neutral'),
  makePigment('paynes-gray', 'PB29+PBk9', '페인즈 그레이', "Payne's Gray", '#343D4B', 'semi-transparent', false, 'cool'),
  makePigment('neutral-tint', 'PBk6', '뉴트럴 틴트 / 블랙', 'Ivory Black', '#212226', 'semi-opaque', false, 'neutral'),
  makePigment('buff-titanium', 'PW6:1', '버프 티타늄', 'Buff Titanium', '#D9CCB4', 'semi-opaque', true, 'warm'),
];

export const PALETTE_PRESETS: PalettePreset[] = [
  {
    id: 'classic-12',
    name: '12색 기본 수채화 세트',
    description: '풍경·정물·인물을 폭넓게 소화하는 표준 12색 구성',
    pigmentIds: [
      'lemon-yellow',
      'yellow-ochre',
      'cadmium-red',
      'quinacridone-rose',
      'dioxazine-violet',
      'ultramarine',
      'cerulean-blue',
      'sap-green',
      'phthalo-green',
      'burnt-sienna',
      'burnt-umber',
      'paynes-gray',
    ],
  },
  {
    id: 'urban-8',
    name: '어반 스케치 8색 포켓',
    description: '건축물, 하늘, 나무 그림자를 빠르게 잡는 여행용 팔레트',
    pigmentIds: [
      'lemon-yellow',
      'yellow-ochre',
      'cadmium-red',
      'quinacridone-rose',
      'ultramarine',
      'cerulean-blue',
      'burnt-sienna',
      'paynes-gray',
    ],
  },
  {
    id: 'triad-6',
    name: '웜/쿨 3원색 6색',
    description: '여섯 가지 기본색만으로 모든 중간색과 무채색을 조색하는 훈련용 세트',
    pigmentIds: [
      'lemon-yellow',
      'cadmium-yellow',
      'cadmium-red',
      'quinacridone-rose',
      'ultramarine',
      'phthalo-blue',
    ],
  },
  {
    id: 'zorn-4',
    name: '존(Zorn) 4색 제한 팔레트',
    description: '옐로우 오커, 카드뮴 레드, 블랙과 종이 여백으로 고전적 색조 구현',
    pigmentIds: ['yellow-ochre', 'cadmium-red', 'neutral-tint', 'buff-titanium'],
  },
  {
    id: 'monochrome-2',
    name: '단색 세피아 & 인디고',
    description: '명암 밸류와 워시 농담 연습에 집중하는 2색 모노크롬',
    pigmentIds: ['sepia', 'indigo'],
  },
];

export const PAPER_SIZE_PRESETS: PaperSizePreset[] = [
  { id: 'postcard', name: '엽서 (Postcard)', category: '소형', widthCm: 10.0, heightCm: 15.0 },
  { id: 'a5', name: 'A5 스케치북', category: '소형', widthCm: 14.8, heightCm: 21.0 },
  { id: 'f0', name: '0호 (F0)', category: '호수', widthCm: 18.0, heightCm: 14.0 },
  { id: 'a4', name: 'A4 용지', category: '중형', widthCm: 21.0, heightCm: 29.7 },
  { id: 'f4', name: '4호 (F4)', category: '호수', widthCm: 33.3, heightCm: 24.2 },
  { id: '8jeol', name: '8절 도화지', category: '절지', widthCm: 27.2, heightCm: 39.4 },
  { id: 'f6', name: '6호 (F6)', category: '호수', widthCm: 40.9, heightCm: 31.8 },
  { id: '4jeol', name: '4절 도화지', category: '절지', widthCm: 39.4, heightCm: 54.5 },
  { id: 'f10', name: '10호 (F10)', category: '대형', widthCm: 53.0, heightCm: 45.5 },
  { id: 'square-20', name: '정방형 20×20', category: '특수', widthCm: 20.0, heightCm: 20.0 },
];

export const SIMPLIFICATION_PRESETS: SimplificationPreset[] = [
  {
    id: 'fine',
    name: '세밀 묘사',
    badgeLabel: '정밀 표현',
    abstractionLevel: 1,
    description: '창틀·나뭇가지 등 작은 형태까지 살려 정밀하게 참고합니다.',
  },
  {
    id: 'balanced',
    name: '균형 표현',
    badgeLabel: '표준 수채화',
    abstractionLevel: 2,
    description: '사진의 잡다한 질감을 정리하고 핵심 형태와 색면 균형을 잡습니다.',
  },
  {
    id: 'broad',
    name: '대범한 단순화',
    badgeLabel: '색면 위주',
    abstractionLevel: 3,
    description: '잔묘사를 생략하고 큰 빛·그림자 덩어리 중심으로 단순화합니다.',
  },
  {
    id: 'impressionist',
    name: '인상주의 워시',
    badgeLabel: '초단순 블로킹',
    abstractionLevel: 4,
    description: '넓은 색면과 분위기만 남겨 빠른 야외 스케치나 밑색 구상에 적합합니다.',
  },
];

export const MODE_SHADER_CONFIGS: ModeShaderConfig[] = [
  {
    id: 'standard',
    label: '표준 수채화',
    subtitle: '깨끗한 색면과 은은한 물얼룩이 조화로운 기본 화풍',
    recommendTag: '범용 / 표준',
    guideHintKo:
      '맑은 물로 밝은 면을 먼저 정리한 뒤, 마른 화면 위에 중간 톤 색면과 어두운 포인트를 자연스럽게 쌓아 보세요.',
    smoothRadiusPx: 5.0,
    edgeThreshold: 0.14,
    anisotropyStrength: 0.45,
    warpDisplacementPx: 1.5,
    warpNoiseScale: 45.0,
    wetEdgeStrength: 0.22,
    inkLineStrength: 0.12,
    saturationBoost: 1.05,
    contrastBoost: 1.02,
    highlightClip: 0.95,
    paperStrength: 0.16,
  },
  {
    id: 'landscape',
    label: '풍경 · 하늘',
    subtitle: '넓게 번지는 Wet-on-Wet 워시와 대기 원근감 강조',
    recommendTag: '풍경 / 하늘',
    guideHintKo:
      '하늘과 원경 종이에 맑은 물을 먼저 칠해 젖은 상태(Wet-on-Wet)로 번지게 두고, 근경만 마른 뒤 또렷하게 묘사하세요.',
    smoothRadiusPx: 8.0,
    edgeThreshold: 0.08,
    anisotropyStrength: 0.30,
    warpDisplacementPx: 4.2,
    warpNoiseScale: 85.0,
    wetEdgeStrength: 0.28,
    inkLineStrength: 0.0,
    saturationBoost: 1.02,
    contrastBoost: 1.0,
    highlightClip: 0.94,
    paperStrength: 0.18,
  },
  {
    id: 'portrait',
    label: '인물',
    subtitle: '피부 톤을 맑고 부드럽게 유지하며 이목구비를 또렷하게 보존',
    recommendTag: '인물',
    guideHintKo:
      '피부 톤은 물기를 적당히 조절해 얼룩을 피하고, 눈·입술 등 어두운 악센트는 종이가 완전히 마른 뒤 얹으세요.',
    smoothRadiusPx: 4.5,
    edgeThreshold: 0.24,
    anisotropyStrength: 0.40,
    warpDisplacementPx: 0.6,
    warpNoiseScale: 30.0,
    wetEdgeStrength: 0.06,
    inkLineStrength: 0.08,
    saturationBoost: 1.0,
    contrastBoost: 1.0,
    highlightClip: 0.96,
    paperStrength: 0.12,
  },
  {
    id: 'botanical',
    label: '꽃 · 식물',
    subtitle: '잎맥 방향성 붓결을 살린 투명 글레이징 & 선명한 화사함',
    recommendTag: '꽃 / 식물',
    guideHintKo:
      '꽃잎의 가장 밝은 하이라이트는 종이 흰색으로 남기고, 잎맥 방향을 따라 붓끝을 세워 터치하세요.',
    smoothRadiusPx: 3.5,
    edgeThreshold: 0.20,
    anisotropyStrength: 0.65,
    warpDisplacementPx: 2.0,
    warpNoiseScale: 35.0,
    wetEdgeStrength: 0.25,
    inkLineStrength: 0.22,
    saturationBoost: 1.15,
    contrastBoost: 1.04,
    highlightClip: 0.92,
    paperStrength: 0.16,
  },
  {
    id: 'food',
    label: '음식 · 정물',
    subtitle: '윤기 있는 하이라이트 보존과 풍부하고 먹음직스러운 색감',
    recommendTag: '음식 / 정물',
    guideHintKo:
      '음식의 윤기와 반사광(하이라이트) 영역을 칠하지 않고 남겨야 신선하고 먹음직스러운 질감이 살아납니다.',
    smoothRadiusPx: 2.5,
    edgeThreshold: 0.28,
    anisotropyStrength: 0.25,
    warpDisplacementPx: 0.5,
    warpNoiseScale: 25.0,
    wetEdgeStrength: 0.14,
    inkLineStrength: 0.0,
    saturationBoost: 1.18,
    contrastBoost: 1.10,
    highlightClip: 0.90,
    paperStrength: 0.14,
  },
  {
    id: 'urban',
    label: '어반 잉크 & 워시',
    subtitle: '경쾌한 펜/세피아 윤곽선과 담채 색면의 조화',
    recommendTag: '건축 / 어반',
    guideHintKo:
      '방수 펜이나 연필로 주요 건축 구조선을 먼저 잡은 뒤, 선 밖으로 살짝 넘치듯 가볍게 담채를 올리세요.',
    smoothRadiusPx: 7.0,
    edgeThreshold: 0.15,
    anisotropyStrength: 0.50,
    warpDisplacementPx: 2.5,
    warpNoiseScale: 55.0,
    wetEdgeStrength: 0.38,
    inkLineStrength: 0.72,
    saturationBoost: 0.92,
    contrastBoost: 1.05,
    highlightClip: 0.93,
    paperStrength: 0.18,
  },
];

export const STYLE_PRESETS = MODE_SHADER_CONFIGS;

export const SAMPLE_SCENES: SampleScene[] = [
  {
    id: 'urban-alley',
    titleKo: '햇살 내린 유럽 골목 카페',
    categoryKo: '어반 스케치',
    src: sampleUrbanImg,
    descriptionKo: '따뜻한 석조 건물과 짙은 그림자 대비가 뚜렷한 건축 스케치 예제',
  },
  {
    id: 'botanical-still-life',
    titleKo: '도자기 화병과 레몬 정물',
    categoryKo: '정물 수채화',
    src: sampleBotanicalImg,
    descriptionKo: '흰 꽃잎의 맑은 명암과 유리·도자기 질감을 연습하기 좋은 정물 예제',
  },
  {
    id: 'coastal-harbor',
    titleKo: '고요한 아침 항구의 목선',
    categoryKo: '풍경 워시',
    src: sampleCoastalImg,
    descriptionKo: '하늘과 물결의 Wet-on-Wet 번짐, 원경 산맥 명도 단계를 익히기 좋은 예제',
  },
];

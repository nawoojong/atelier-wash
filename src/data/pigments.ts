import { BrushPreset, PalettePreset, PaperSizePreset, Pigment, SampleScene } from '../types/studio';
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

export const BRUSH_PRESETS: BrushPreset[] = [
  {
    id: 'fine',
    name: '세필 2호',
    sizeLabel: '2.5mm',
    tipWidthMm: 2.5,
    description: '건축 선, 나뭇가지, 인물 눈코입 등 섬세한 묘사용',
  },
  {
    id: 'medium',
    name: '둥근붓 6호',
    sizeLabel: '6.5mm',
    tipWidthMm: 6.5,
    description: '가장 범용적인 중형 라운드 브러시 — 면과 선 동시 표현',
  },
  {
    id: 'wash',
    name: '둥근붓 12호 / 평붓',
    sizeLabel: '14mm',
    tipWidthMm: 14.0,
    description: '큼직한 1차 워시와 과감한 색면 단순화에 적합',
  },
  {
    id: 'hake',
    name: '배경 빽붓 30호',
    sizeLabel: '30mm',
    tipWidthMm: 30.0,
    description: '세부 묘사를 버리고 대범한 빛과 어둠의 덩어리만 남김',
  },
];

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

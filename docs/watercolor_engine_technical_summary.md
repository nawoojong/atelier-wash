# Atelier Wash — 현행 수채화 변환 엔진 기술 정리 및 전면 교체 가이드

본 문서는 현재 **Atelier Wash**에 구현된 WebGL2 수채화 변환 파이프라인의 내부 알고리즘·색공간 처리·한계점을 정리하고, 향후 **수채화 변환 엔진 전면 교체(Redesign)** 시 방향성을 수립하기 위한 기술 기준서입니다.

---

## 1. 전체 실행 아키텍처

### 1.1 2단 하이브리드 및 점진적 렌더링
* **주 엔진 (`WebGLWatercolorEngine`, `src/utils/webglWatercolor.ts`)**: WebGL2 멀티패스 FBO 파이프라인을 메인 스레드 GPU에서 동기 실행해 고화질 수채화·밑그림·피그먼트 라이너 시트를 즉시 생성합니다.
* **폴백 엔진 (`runWatercolorPipelineRaw`, `src/utils/watercolorEngine.ts`)**: WebGL2 컨텍스트를 사용할 수 없는 환경에서만 동일한 설정으로 CPU 2D 파이프라인이 동작합니다.
* **2단계 점진적 프리뷰 (`src/App.tsx`)**:
  1. **16ms 프록시 패스**: 장변 `560px`로 즉시 렌더링해 슬라이더 조작 시 즉각적인 시각 피드백 제공
  2. **220ms 고해상도 패스**: 장변 `1120px`로 본 렌더링 수행 (원본 인제스트 버퍼 최대 `1400px`)
* **Web Worker 분담 (`src/workers/watercolor.worker.ts`)**: GPU가 생성한 버퍼(`watercolorBuffer`, `sketchBuffer`, `linerSheetBuffer`)를 Transferable로 전달받아, Worker에서 **명암 밸류 맵(3/5/7단계)**, **4단계 워시 가이드 마스크**, **대표 조색 레시피**를 비동기 계산합니다.

### 1.2 핵심 파일 구성
| 파일 경로 | 역할 |
| :--- | :--- |
| `src/utils/webglWatercolor.ts` | Pass 1A~4, Sketch S1~S3, Pass 5 피그먼트 라이너 WebGL2 셰이더 파이프라인 |
| `src/utils/watercolorEngine.ts` | Pass 0 사진 전처리, 화지 크기 붓 스케일 계산, CPU 폴백, 4단계 워시 가이드 |
| `src/utils/colorScience.ts` | 감산혼합 물감 모델, $\Delta H^*$ 가중 CIELAB 거리, 16³ 3D LUT 베이킹, 조색 솔버 |
| `src/config/mode_presets.json` | 6종 화풍 모드(`standard`, `landscape`, `portrait`, `botanical`, `food`, `urban`) 수치 프리셋 |
| `src/utils/watercolorMetrics.ts` | 4대 정량 손실 함수($\mathcal{L}_{\text{color}}, \mathcal{L}_{\text{struct}}, \mathcal{L}_{\text{edge}}, \mathcal{L}_{\text{tone}}$) |
| `tests/fixtures/watercolor/` | 어반 골든 정답지 2종(`sample_02`, `sample_03`) 및 회귀·최적화 CLI 하네스 |

---

## 2. 단계별 수채화 변환 알고리즘 상세

### Step 0. Pass 0 — 사진 전처리 (`applyPreAdjustments`, CPU)
수채화 셰이더에 입력되기 전 사진 특유의 어두운 뭉침과 과노출 하이라이트를 완화합니다.
1. **선택적 자동 화이트밸런스 (`preAutoWhiteBalance`)**: $1/4$ 다운샘플 평균 RGB를 회색 세계(Gray-World) 기준으로 65% 강도 중화 (`gain` 범위 `0.84 ~ 1.20`).
2. **극암부 색노이즈 억제**: $L < 0.16$ 구간의 채도를 최대 75% 감쇠시켜 암부 리프트 시 파랑/녹색 색노이즈가 뜨는 현상 방지.
3. **저주파 국소 암부 리프트 (`preShadowLift`, 기본 `28`)**: $1/4$ 해상도 2-Pass Box Blur($R=6$)로 저주파 조명장 $L_{\text{base}}$를 추정하고, 어두운 영역($0.02 \sim 0.45$)을 최대 `1 + 1.35 * shadowGain`배 들어 올림.
4. **중간 반경 국소 대비 (`preLocalContrast`, 기본 `22`)**: $R \approx 18\text{px}$ 조명장 $L_{\text{local}}$ 대비 밝기 차이를 증폭.
5. **하이라이트 마진 압축 (`preHighlightCompress`, 기본 `24`)**: $L > 0.78$ 구간을 `0.985` 아래로 soft-knee 압축해 종이 여백과 구별.

### Step 1. Pass 1A & 1B — 구조 텐서 및 이방성 붓결 추상화 (WebGL2)
* **Pass 1A (`PASS1A_TENSOR_FRAG`)**:
  * 입력 sRGB를 Linear($x^{2.2}$)로 변환해 휘도 $Y$ 계산 후 $3 \times 3$ 평활 Sobel 구조 텐서($J_{xx}, J_{xy}, J_{yy}$) 산출.
  * 소고유벡터 접선 각도 $\theta = \frac{1}{2}\operatorname{atan2}(2J_{xy}, J_{xx}-J_{yy}) + \frac{\pi}{2}$ 및 구조 일관성(Coherence) $C = \frac{\lambda_1 - \lambda_2}{\lambda_1 + \lambda_2}$을 `fboTensor`에 저장 (`.a` 채널에 원본 Linear 휘도 보관).
* **Pass 1B (`PASS1B_STROKE_FRAG`)**:
  * 화지 면적·단순화 단계·해상도(`width/height / 720`)로 보정된 반경 $r \in [1.2, 11.0]$ 내에서 접선 방향으로 늘어난 타원형 커널 구성 (`majorScale = 1 + aniso*(0.45 + 0.85*coh)`, `minorScale = max(0.45, 1 - aniso*0.42*coh)`).
  * **4-섹터 회전형 최소 분산 Kuwahara** 결과와 **타원형 경계 보존 Bilateral** 결과를 `kuwaharaBlend`($0.22 \sim 0.56$)로 혼합해 방향성 붓결 색면(`fboWash`) 생성.

### Step 2. Pass 2 — 도메인 워핑 · 웻 엣지 · 종이 여백 (WebGL2)
* **fBm 도메인 왜곡**: 화면 종횡비 보정 UV에 3옥타브 Value Noise(`fbm3`) 변위(`uWarpDispPx`)를 적용해 직선적 경계를 물 번짐처럼 흔듦.
* **웻 엣지 응집 (`uWetEdgeStrength`)**: 왜곡된 UV 주변 반경 ~2px 가우시안 블러(`blurWash`)와 현재 픽셀 휘도 차(`abs(lumB - lumC)*7.5 + max(0, lumB - lumC)*6.0`)를 계산해 경계 안쪽을 감쇠(`* vec3(0.82, 0.80, 0.78)`).
* **블랙 포인트 앵커 (`shadowAnchor`)**: 원본 휘도(`0.02 ~ 0.18`)가 극암부인 영역은 웻 엣지 감쇠와 종이색 혼합에서 보호.
* **워시 투명도 및 하이라이트 여백**: `uWashTransparency`만큼 종이색 `(250, 249, 247)`을 섞고, `uHighlightClip` 이상 밝은 면은 종이 여백으로 65% 전환.

### Step 3. Pass 3 — 색보정 · 보유 팔레트 3D LUT 재매핑 · DoG 윤곽선 (WebGL2)
* **모드 채도/대비 보정**: Linear 공간에서 `uSatBoost`, `uContrastBoost` 적용.
* **암부 워시 경감 (`uReplaceDarkWash`)**: 피그먼트 라이너+해칭 모드 활성 시 $L_{\text{sRGB}} < 0.28$ 어두운 영역을 $0.31 \sim 0.39$ 투명 워시 명도로 끌어올려, 위에 올라갈 검은 잉크 선/해칭이 뭉치지 않게 확보.
* **감산혼합 팔레트 3D LUT (`colorScience.ts`)**:
  * 활성 팔레트 물감의 1색(희석 6단계) + 2색(3비율×4희석) + 3색 조합 후보군을 `mul*0.72 + add*0.28` 감산 모델로 생성.
  * **$16 \times 16 \times 16$ sRGB 3D LUT** 각 격자점에서 **색상각 오차($\Delta H^*$)에 2배 선형(제곱 4배) 가중치**를 준 CIELAB 거리로 최근접 혼합색과 과립화 점수를 저장.
  * 셰이더에서 sRGB로 변환해 LUT를 조회한 뒤 `uPaletteBlend`(기본 58%)만큼 혼합하고, 과립화 강도를 `.a` 채널에 패킹.
* **기본 DoG 잉크선**: 피그먼트 라이너가 꺼져 있을 때 원본 휘도에 DoG($\sigma_1=0.8, \sigma_2=1.8$)를 적용해 약한 윤곽선 합성.

### Step 4. Pass 4 — 휘도 전용 종이 질감 합성 (WebGL2)
* 픽셀 좌표 기반 3중 스케일 노이즈(`0.16 / 0.45 / 1.15`)로 종이 요철 높이 $H \in [0, 1]$ 생성.
* 과립화 강도(`.a`)와 `shadowAnchor`를 가중해 **RGB 채널 비율을 왜곡하지 않는 단일 스칼라 밝기 계수** `mix(1.0, 0.62 + 0.40 * H, clamp(effectivePaper, 0, 0.42))`만 곱셈 적용.

### Step 5. Pass 5 & XDoG 밑그림 (`PASS_SKETCH_XDOG_FRAG`, `PASS5_PIGMENT_LINER_FRAG`)
* **XDoG 밑그림 (S1→S2→S3)**: Pass 1B(`fboWash`) 휘도에 분리 가우시안 블러($\sigma, 1.6\sigma, 2.35\sigma$)를 적용한 뒤 $1 + p(G_1 - 0.992G_2)$ 기반 소프트 임계값(`tanh`), 하이라이트 억제, 구조 일관성 가중치, 3단계 명암 점선 가이드, 흑연/종이 질감을 합성.
* **방수 피그먼트 라이너 (Pass 5)**:
  * 펜촉 프리셋(`0.1` / `0.3` / `0.5`)에 따라 XDoG $\sigma$·임계값·팽창 반경(`0.25 / 0.85 / 1.5` @1400px)을 조절해 외곽선 추출.
  * 어두운 그림자(`shadowLum < 0.28` 및 `< 0.14`)에 `fbm2` 흔들림과 끊김(gap)이 포함된 $+45^\circ$ / $\pm 45^\circ$ 사선 해칭 생성.

---

## 3. 현행 화풍 프리셋 & 어반 골든 기준 분석

### 3.1 `src/config/mode_presets.json` 현행 주요 파라미터
| 모드 | `smoothRadiusPx` | `edgeThreshold` | `anisotropy` | `warpDispPx` | `wetEdge` | `inkLine` | `satBoost` | `xdogSigma` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `standard` | 5.0 | 0.14 | 0.45 | 1.5 | 0.22 | 0.12 | 1.05 | 1.35 |
| `landscape` | 8.0 | 0.08 | 0.30 | 4.2 | 0.28 | 0.00 | 1.02 | 1.75 |
| `portrait` | 4.5 | 0.24 | 0.40 | 0.6 | 0.06 | 0.08 | 1.00 | 1.30 |
| `botanical` | 3.5 | 0.20 | 0.65 | 2.0 | 0.25 | 0.22 | 1.15 | 1.20 |
| `food` | 2.5 | 0.28 | 0.25 | 0.5 | 0.14 | 0.00 | 1.18 | 1.25 |
| `urban` | 7.0 | 0.15 | 0.50 | 2.5 | 0.38 | 0.72 | 0.92 | 1.05 |

### 3.2 어반 골든 정답지(`sample_02`, `sample_03`) 정량 특성
등록된 어반 스케치 정답지 2장을 CIELAB 및 휘도 분포로 계측한 결과는 다음과 같습니다.
* **`sample_02.png` (화병·레몬 정물, `1574×1174`)**: `meanL = 76.80`, `meanA = -1.63`, `meanB = +9.30`, `P5 = 0.398`, `P50 = 0.784`, `P95 = 0.955`
* **`sample_03.png` (항구·목선 풍경, `1558×1166`)**: `meanL = 66.15`, `meanA = -5.39`, `meanB = +3.13`, `P5 = 0.273`, `P50 = 0.617`, `P95 = 0.970`

**핵심 관찰 포인트**:
1. **극도로 맑고 밝은 High-Key 톤 유지**: 전체 평균 명도가 높고(`meanL` 66~77), 흰 벽·식탁보·하늘은 종이 여백(`P95 ~ 0.96`)으로 깨끗이 비워져 있습니다.
2. **따뜻한 색온도 보존**: 푸른 바다와 하늘이 있는 항구 이미지(`sample_03`)조차 전체 $b^*$ 평균이 `+3.13`으로 차가운 블루 캐스트가 전혀 없습니다.
3. **면보다 선이 어둠을 담당**: 그림자 면 전체를 검게 칠하지 않고 밝은 투명 워시(`P5 ~ 0.27~0.40`) 위에 **매우 가늘고 끊김 없는 잉크 외곽선**과 부분 디테일만 얹혀 있습니다.

---

## 4. 현재 엔진의 기술적 한계 (왜 교체해야 하는가)

1. **소형 단일 패스 필터($r \le 11\text{px}$)로 인한 "사진 질감 잔존"**
   * Kuwahara/Bilateral 커널 크기가 작아 하늘·벽면·수면처럼 넓은 영역이 하나의 수채 붓 터치로 통합되지 못하고 사진의 잔노이즈·그라데이션이 남습니다.
   * 반면 반경을 키우면 형태가 무너지거나 연산량이 폭증합니다.
2. **연속 8비트(`RGBA8`) FBO & 근사 감마(`pow 2.2`) 누적 오차**
   * Pass 1A→1B→2→3→4 전 구간이 8비트 정수 텍스처로 저장되며 매 패스 `sRGB ↔ Linear`를 왕복합니다. 밝은 파스텔 계조와 옅은 워시 경계에서 양자화·색상 이동이 누적되기 쉽습니다.
3. **물리적 글레이징(Glazing) 및 워시 흐름 모델 부재**
   * Pass 2는 단순 `abs(lumB - lumC)` 경계 감쇠와 종이색 선형 `mix()`에 의존합니다.
   * 실제 수채화처럼 **“하이라이트 완전 비움 → 넓은 1차 투명 워시 + 저주파 물얼룩(Backrun) → 중첩 음영 글레이즈 → 가장자리 안료 퇴적”**의 다층 물리 구조가 없어 평면 필터 느낌이 납니다.
4. **16³ 3D LUT 팔레트 매핑에 의한 색역 압축 및 탁색화**
   * 제한된 12색 후보를 $16^3$ LUT 격자로 양자화·강제 매핑(`58%`)하면, 베이지·미묘한 회색·파스텔 톤이 가장 가까운 탁한 조합으로 끌려가 색감이 칙칙해지거나 의도치 않은 색온도 편향이 발생하기 쉽습니다.
5. **픽셀 기반 XDoG 선화 & 규칙적 사선 해칭의 한계**
   * 픽셀 휘도 차이에 기반한 DoG/XDoG는 돌벽·잎사귀·물결 같은 고주파 텍스처에서 지저분한 점선 노이즈를 만들고, 정작 중요한 건축물 외곽선은 중간에 끊깁니다.
   * Pass 5 해칭 또한 `fract()` 기반 전역 평행 사선 마스크이므로, 손으로 그은 짧은 어반 펜 해칭/음영 터치와 시각적 괴리가 큽니다.
6. **GPU / CPU 이중 구현 유지 비용**
   * `webglWatercolor.ts`와 `watercolorEngine.ts`에 유사 파이프라인이 중복 구현되어 있어 새 알고리즘 실험·검증 속도를 저하시킵니다.

---

## 5. 엔진 전면 교체 권장 방향

### 방향 A. 다중 스케일 색면 분할 + Kubelka-Munk 물리 워시 + FDoG 선화 (순수 WebGL2 고도화)
* **Pass 1 (색면 추상화)**: 피라미드/다중 반경 Mean-Shift 또는 GPU SLIC Superpixel 기반 **영역 단위 평탄화(Region-based Abstraction)**로 넓은 워시 덩어리 먼저 생성
* **Pass 2 (고정밀 워시 물리)**: `RGBA16F` 파이프라인 위에서 **하이라이트 종이 비움 마스크** + **다중 스케일 물 흐름/백런(Backrun) 얼룩** + **Kubelka-Munk 기반 투명 글레이징 누적** 구현
* **Pass 3 (색온도 보존 팔레트 정합)**: 전역 16³ 3D LUT 강제 매핑 축소 또는 폐기, **L\*·원본 색온도 유지 + 채도/색조 하모니만 부드럽게 정합** (실제 조색 레시피는 스포이드/대표 스와치 추출에만 엄밀히 활용)
* **Pass 4 (FDoG 흐름 기반 잉크 선화)**: ETF(Edge Tangent Flow)를 따라 선을 적분해 이어주는 **Flow-based DoG(FDoG)**로 끊김 없는 손펜 외곽선 구현 + 텍스처 노이즈 억제

### 방향 B. 하이브리드 경량 ONNX/WebGPU 추론 + WebGL2 종이/팔레트 후처리
* **1단계(스타일 추상화)**: 브라우저 ONNX Runtime Web(WebGPU/WASM)에서 경량 Anime/Watercolor Style Transfer 또는 Semantic Region Smoothing 모델로 붓터치·색면 덩어리를 직접 생성
* **2단계(제어 가능한 후처리)**: WebGL2 셰이더로 종이 요철, 화지 비율별 펜선 강도, 보유 팔레트 조색 가이드 및 4단계 워시 맵을 결합

---

## 6. 전면 교체 시 재사용 가능한 기존 QA 자산

새 엔진을 어느 방향으로 구현하더라도, 이미 구축된 아래 평가 하네스를 통해 **어반 골든 정답지(`sample_02`, `sample_03`) 기준 수치 검증과 시각 비교**를 즉시 수행할 수 있습니다.
* **파라미터 스키마**: `src/config/mode_presets.json` & `WebGLPassParams.modeOverride`
* **정량 품질 지표 (`src/utils/watercolorMetrics.ts`)**: CIEDE2000 색차 + $b^*$ 블루 캐스트 페널티, MS-SSIM + 방향성 기울기 히스토그램, DoG 엣지 F1 + Chamfer 거리, 64-bin 휘도 EMD + P5 암부 들뜸 가드레일
* **실시간 GPU 비교 스튜디오**: 브라우저 `?qa=1` 접속 → **`어반 골든 #2 / #3`** 원클릭 4분할 비교 및 `LHS + Nelder-Mead` 200회 자동 최적화
* **자동 회귀 테스트**: `npm run test:watercolor:urban` / GitHub Actions `.github/workflows/watercolor-qa.yml`

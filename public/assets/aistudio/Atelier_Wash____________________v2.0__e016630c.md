# Atelier Wash 수채화 엔진 고도화 구현 계획서 (v2.0 - 실무 정밀 점검판)

## 1. 배경 및 목표
본 문서는 **Atelier Wash** 웹앱의 WebGL2 수채화 변환 엔진(`src/utils/webglWatercolor.ts`)이 가지는 시각적·구조적 한계를 해결하고, 실제 개발 과정에서 발생할 수 있는 런타임 크래시·메모리 누수·회귀 버그를 원천 차단하기 위한 **무결점 구현 명세서**입니다.

* **핵심 목표:** 외부 AI 서버 통신 없이 100% 브라우저 온디바이스 환경에서 어반 스케치 및 투명 수채화 고유의 **맑은 발색, 광역 색면 통합, 하이라이트 종이 여백, 끊김 없는 FDoG 펜화, 비정형 부분 해칭**을 구현합니다.
* **검증 체계:** 어반 골든 정답지(`sample_02`, `sample_03`), `?qa=1` 4분할 비교 스튜디오, `watercolorMetrics.ts` 정량 지표 및 자동화 테스트(`npm run test:watercolor:urban`)를 단일 진실 공급원(SSOT)으로 삼습니다.

---

## 2. 필수 제약사항 및 아키텍처 가드레일 (Hard Constraints)

개발 진행 시 아래 6가지 제약사항은 **절대 위반할 수 없는 필수 준수 규칙**입니다.

### 2.1. 플랫폼 및 네트워크 제약
1. **100% 온디바이스 실행 (Zero-Server Cost):** 모든 이미지 처리와 렌더링은 클라이언트 브라우저(WebGL2 + Web Worker) 내부에서 완결되어야 하며, 외부 API 호출이나 대용량 모델 다운로드(초기 번들 증가 > 500KB)를 금지합니다.
2. **해상도 인제스트 상한 고정:** 입력 이미지는 장변 기준 **최대 `1400px` 이하**로 정규화하여 인제스트하고, 인터랙티브 슬라이더 조작 시 **프록시 `560px`**, 조작 종료 시 **본 렌더 `1120px`**, 최종 저장 시 **원본 인제스트 해상도(`<= 1400px`)** 규격을 엄격히 유지합니다.

### 2.2. WebGL2 하드웨어 및 런타임 제약 (크래시 방지 핵심)
3. **`RGBA16F` 확장 및 선형 필터링 이중 검증 (필수):**
   * WebGL2에서 `RGBA16F` 텍스처에 렌더링(FBO Attachment)하려면 **`EXT_color_buffer_half_float`**(또는 `EXT_color_buffer_float`) 확장이 필수입니다.
   * 더불어 피라미드 업/다운샘플링 및 FDoG 선 적분에서 `gl.LINEAR` 필터링을 사용하려면 **`OES_texture_float_linear`** 확장 지원 여부를 별도로 확인해야 합니다. 미지원 기기에서 `gl.LINEAR`를 바인딩하면 **Incomplete Texture(블랙 스크린)**가 발생하므로, 미지원 시 `gl.NEAREST` + 셰이더 내 수동 바이리니어 보간 또는 `RGBA8` 폴백으로 즉시 전환해야 합니다.
4. **VRAM 메모리 예산 및 FBO 풀링 (iOS Safari 크래시 방지):**
   * 모바일 Safari(iOS)의 탭당 GPU 메모리 한도를 고려하여, 동시 할당되는 FBO 총 메모리 사용량은 **`64MB` 이하**로 제한합니다.
   * 매 렌더 호출마다 `gl.createTexture()` / `gl.createFramebuffer()`를 호출하는 것을 금지하며, 해상도 변경 시에만 재할당하고 평시에는 **Ping-Pong FBO Pool**을 재사용합니다. 컴포넌트 언마운트 시 `dispose()`를 통해 모든 GL 리소스(`Texture`, `FBO`, `Program`, `VAO`)를 명시적으로 해제해야 합니다.
5. **WebGL Context Loss 복구 핸들링:**
   * 모바일 백그라운드 전환 시 발생하는 `webglcontextlost` 및 `webglcontextrestored` 이벤트를 반드시 리스닝하여, 컨텍스트 복구 시 셰이더 컴파일과 FBO 풀, 종이 텍스처를 자동 재초기화해야 합니다.

### 2.3. 성능 및 하위 호환성 제약
6. **프레임 예산 및 스키마 호환성:**
   * **성능 예산:** 데스크톱 및 최신 모바일(iPhone 13 / Snapdragon 8 Gen 1 이상) 기준 프록시 렌더(`560px`) **`<= 16ms`**, 본 렌더(`1120px`) **`<= 220ms`** 이내 완료.
   * **스키마 하위 호환성:** `mode_presets.json`, URL 쿼리 상태, 로컬 스토리지에 저장된 사용자 커스텀 프리셋이 깨지지 않도록 신규 유니폼/파라미터 추가 시 **기본값(Default Fallback) 매핑 레이어**를 반드시 유지합니다.

---

## 3. 현행 파이프라인 결함 진단 및 파일별 수정 매핑

| 영역 | 현행 결함 및 누락 위험 | 개선 아키텍처 (Target) | 수정 대상 파일 |
| :--- | :--- | :--- | :--- |
| **색공간 & 정밀도** | `RGBA8` 다중 패스 양자화 오차, 패스별 중복 감마 변환, Premultiplied Alpha 혼용으로 인한 외곽선 암화 | `RGBA16F` + Straight Alpha 선형 파이프라인 일원화 (입력 1회 디감마 $\rightarrow$ 출력 1회 감마/디더링) | `src/utils/webglWatercolor.ts` |
| **색면 추상화** | 단일 스케일(`r <= 11px`) 필터로 인해 고해상도에서 자잘한 디테일이 남고 큰 붓터치 면이 안 만들어짐 | `1/2`, `1/4` 해상도 피라미드 다운샘플 + 에지 가이드 바이래터럴 업샘플 + 국소 분산 기반 동적 평탄화 | `src/utils/webglWatercolor.ts` |
| **워시 & 여백** | 흰 종이 여백(Negative Space) 증발, 단순 휘도 차분(`abs(lumB-lumC)`) 기반의 부자연스러운 테두리 | Oklab $L$/채도 기반 하이라이트 보호 마스크 + 2단 워시(Base + Glaze) + 거리장/기울기 기반 백런(Backrun) | `src/utils/webglWatercolor.ts` |
| **색채 과학** | `16³` 3D LUT 강제 매핑으로 인한 채도 저하 및 블루 캐스트($b^*$ 하락) 발생 | 렌더용 소프트 색조 하모나이징($b^*$ 온기 보존)과 UI용 물감 조색 레시피(Kubelka-Munk 근사) 완전 분리 | `src/utils/colorScience.ts` |
| **선화 & 해칭** | 픽셀 단위 XDoG의 점선 노이즈, 전역 UV `fract()`로 깔리는 기계적 철망 해칭 | ETF(구조 텐서 접선) 2패스 평활화 + 1D FDoG 적분 선화 + 음영/방향 연동 짧은 스트로크 해칭 | `src/utils/webglWatercolor.ts` |
| **워커 & 폴백** | GPU 수식을 CPU로 중복 구현하여 유지보수 불능 및 워커 병목 우려 | CPU 폴백은 경량 안전 렌더러로 고정, Web Worker는 밸류 맵·4단계 워시 가이드·스와치 추출 전담 | `src/utils/watercolorEngine.ts`, `src/workers/watercolor.worker.ts` |

---

## 4. 단계별 상세 구현 명세 및 누락 방지 체크리스트

### Phase 0: 기준선 고정, 색공간 정립 및 `RGBA16F` 인프라 정비 (1~2일 차)

#### 4.1. GL Capability 협상 및 FBO 풀 매니저 구현 (`webglWatercolor.ts`)
* **세부 구현 항목:**
  * `detectCapabilities(gl)` 함수를 작성하여 `canRenderHalfFloat`, `canLinearFilterHalfFloat`, `maxTextureSize` 플래그를 산출합니다.
  * **FBO Pool 구성:** 전체 해상도(`W×H`) Ping-Pong 버퍼 2개, `W/2×H/2` 버퍼 1개, `W/4×H/4` 버퍼 1개, ETF/마스크 전용 버퍼 1개로 총 FBO 개수를 **최대 5~6개**로 고정합니다. (`1120×1120` `RGBA16F` 기준 1장당 약 `10MB`, 전체 풀 약 `35MB`로 `64MB` 예산 이내 충족)
  * **색공간 계약 (Color Space Contract):**
    * `Pass 0 (Ingest)`: `UNPACK_PREMULTIPLY_ALPHA_WEBGL = false` 상태를 명시적으로 강제하고, sRGB 텍스처를 읽어 **Linear RGB + Oklab $(L, a, b)$**로 변환합니다.
    * 중간 모든 패스는 **Linear RGB (또는 Oklab)** 상태에서 Straight Alpha로만 연산합니다.
    * `Final Pass (Composite)`: 종이 질감 곱하기(Multiply) 및 테이프 마스킹 합성 후 마지막에 **Linear $\rightarrow$ sRGB 감마 인코딩 + Triangular Noise Dithering(`±0.5/255`)**을 적용하여 `RGBA8` 캔버스 출력 시 컬러 밴딩을 제거합니다.

#### 4.2. 회귀 테스트 스냅샷 고정 (`watercolorMetrics.ts`)
* **세부 구현 항목:**
  * 코드 수정 전 현행 엔진의 `sample_02`, `sample_03` 메트릭 점수와 출력 이미지를 베이스라인 스냅샷으로 저장합니다.
  * 목표 기준치 재확인:
    * `sample_02`: `meanL ≈ 76.80`, `P95 ≈ 0.955`, `b* ≈ +9.30` (High-Key 여백 및 따뜻한 채광 보존)
    * `sample_03`: `meanL ≈ 66.15`, `P95 ≈ 0.970`, `b* ≈ +3.13` (맑은 명암 대비와 얇은 펜선 유지)
    * 가드레일: `P5` 하위 5% 휘도가 기준치 아래로 떨어져 암부가 먹색으로 뭉개지거나, $\Delta b^* < -1.5$ 이상 냉각될 경우 테스트 실패(Fail) 처리합니다.

---

### Phase 1: 다중 스케일 색면 추상화 & 여백·글레이징 워시 엔진 (3~5일 차)

#### 5.1. 해상도 독립적(Resolution-Independent) 피라미드 평탄화 (`Pass 1`)
* **누락 주의 사항:** 커널 반경을 고정 픽셀(`px`)로만 잡으면 `560px` 프록시와 `1120px` 본 렌더의 그림 스타일이 달라집니다. 모든 공간 반경과 주파수 파라미터는 **`scaleFactor = currentLongEdge / 1120.0`**을 곱해 정규화해야 합니다.
* **셰이더 파이프라인:**
  1. `Pass 1A (Downsample 1/2 & 1/4)`: Box/Gaussian 커널로 저주파 색면을 추출합니다.
  2. `Pass 1B (Coarse Abstraction)`: `1/4` 및 `1/2` 버퍼에서 구조 텐서 방향 기반 이방성(Anisotropic) 스무딩을 수행하여 건물 벽면·하늘·도로의 자잘한 질감을 하나의 큰 색면으로 통합합니다.
  3. `Pass 1C (Edge-Guided Upsample)`: 원본 해상도의 Oklab 휘도/색차 기울기를 가이드로 삼아 경계선 번짐(Halo) 없이 업샘플링하고, 국소 분산(Local Variance)이 낮은 평탄 영역일수록 추상화 버퍼 비중을 높게 블렌딩합니다.

#### 5.2. 하이라이트 비움(Negative Space) 및 2단 워시 + 백런 (`Pass 2`)
* **하이라이트 여백 마스크 ($M_{\text{paper}}$):**
  * Oklab 명도 $L$과 채도 $C = \sqrt{a^2 + b^2}$를 이용해 $M_{\text{paper}} = \text{smoothstep}(L_{\text{low}}, L_{\text{high}}, L) \cdot (1.0 - \text{smoothstep}(C_{\text{low}}, C_{\text{high}}, C))$를 계산합니다.
  * 종이 여백으로 판정된 픽셀은 안료 두께를 `0`으로 수렴시켜 순백색이 아닌 **종이 고유의 웜화이트 베이스 텍스처 색상**이 그대로 드러나게 합니다.
* **물리 근사 2단 워시 & 엣지 다크닝:**
  * **1차 Base Wash:** 종이 높이장(Paper Height Map $H$)의 골짜기에 안료가 더 머무는 과립화(Granulation) 함수를 적용합니다.
  * **2차 Glaze & Backrun:** 색면 세그먼트 경계 및 습윤 영역 테두리에서 외향 기울기를 검출하여 안료 농도를 국소 증폭(Coffee-ring effect)시키고, 저주파 심플렉스/밸류 노이즈로 경계면을 미세하게 왜곡시켜 수채화 특유의 우연한 물번짐(Backrun/Cauliflower) 질감을 부여합니다.
  * **투명 혼색:** 단순 `mix()` 대신 반투명 안료 투과율을 모사한 **Beer-Lambert / 간소화 Kubelka-Munk 감산 투과 수식**($I_{\text{out}} = I_{\text{paper}} \cdot e^{-d \cdot K_{\text{pigment}}}$)을 적용해 덧칠해도 탁해지지 않고 맑게 깊어지도록 구현합니다.

#### 5.3. 팔레트 색온도 보존 로직 (`src/utils/colorScience.ts`)
* **세부 구현 항목:**
  * 기존 `16³` 3D LUT 스냅 강도를 대폭 낮추거나 제거하고, Oklab 색공간에서 원본 명도($L$)와 황-청 축($b^*$, 따뜻함) 드리프트를 `±1.0` 이내로 클램핑하는 **온기 보존형 색조 조화(Warmth-Preserving Harmonization)**로 교체합니다.
  * 보유 물감 조색 레시피(UI 우측/하단 가이드용)는 워커 스레드에서만 대표 K-means/양자화 스와치에 대해 비동기 계산하도록 분리하여 렌더링 색감 훼손을 차단합니다.

---

### Phase 2: ETF 기반 FDoG 선화 및 비정형 핸드드로잉 해칭 (6~8일 차)

#### 6.1. ETF(Edge Tangent Flow) + FDoG 연속 선화 (`Pass 3`)
* **누락 주의 사항:** 영벡터($\nabla I = 0$) 영역에서 정규화(`normalize(vec2(0.0))`)를 수행하면 `NaN`이 발생하여 `RGBA16F` 버퍼 전체로 검은 픽셀이 전염됩니다. 모든 벡터 정규화 시 **`inversesqrt(dot(v, v) + 1e-6)`** 안전 가드를 반드시 삽입해야 합니다.
* **셰이더 파이프라인:**
  1. `Pass 3A (Structure Tensor & ETF Smooth)`: Scharr 필터로 구한 구조 텐서($J_{xx}, J_{xy}, J_{yy}$)에서 접선 고유벡터 $\mathbf{t}$를 추출하고, 공간·방향 가중치 커널로 1~2회 평활화하여 코너와 직선이 매끄럽게 이어지는 벡터장을 생성합니다.
  2. `Pass 3B (Cross-Flow DoG)`: $\mathbf{t}$에 수직인 법선 방향($\mathbf{n}$)으로 1D 가우시안 차분($\sigma_c$, $1.6\sigma_c$, 민감도 $\rho$)을 계산합니다. (`scaleFactor` 비례 스케일링 필수)
  3. `Pass 3C (Along-Flow Integration)`: $\mathbf{t}$의 정방향/역방향으로 흐름 적분(LIC)을 수행한 뒤 `tanh` 소프트 임계값 함수를 통과시켜, 자잘한 돌·나뭇잎 노이즈는 소거하고 건물·창틀·피사체 주 윤곽선만 유려한 펜선으로 남깁니다.
  4. **펜촉 프리셋 연동 (`0.1` / `0.3` / `0.5`):** 선 두께($\sigma_c$), 끊김 허용치, 세피아/먹색 잉크 톤 및 종이 요철에 따른 갈필(Dry-brush line skip) 강도를 프리셋과 1:1 매핑합니다.

#### 6.2. 비정형 짧은 스트로크 음영 해칭 (`Pass 4`)
* **전역 `fract()` 완전 제거:** 화면 좌표에 고정된 사선 격자 수식을 폐기합니다.
* **국소 방향 연동 스트로크:**
  * 암부/중간 암부 마스크($L < L_{\text{hatch}}$)이면서 하늘·수면 같은 초저분산 광역 배경이 아닌 구조 영역에만 해칭을 허용합니다.
  * 회전된 로컬 좌표계(ETF 주방향 기준 일정 각도 오프셋) 위에서 **타일링된 위상 지터(Phase Jitter) + 스트로크 길이 엔벨로프(Envelope)**를 적용해, 사람이 펜을 떼었다 그은 듯한 짧고 불규칙한 해칭 터치만 부분적으로 배치합니다.

---

### Phase 3: 성능 최적화, 워커/폴백 정비 및 QA 릴리스 검증 (9~10일 차)

#### 7.1. 프록시(`560px`) vs 본 렌더(`1120px`) LOD 분기
* 슬라이더 드래그 중(`isInteractiveProxy === true`)에는:
  * ETF 평활화 패스를 `2회 -> 1회`로 단축하고, FDoG 흐름 적분 샘플 수를 절반으로 줄여 **`16ms` 이내 응답성**을 확정합니다.
  * 단, `scaleFactor` 보정을 통해 프록시와 본 렌더 사이의 **밝기, 색온도, 여백 면적, 선 두께 비율이 시각적으로 튀지 않도록(Visual Consistency)** 일치시킵니다.

#### 7.2. CPU 폴백(`watercolorEngine.ts`) 및 Web Worker(`watercolor.worker.ts`) 정리
* **CPU 폴백 범위 한정:** WebGL2 자체가 비활성화된 극소수 환경에서만 동작하는 안전한 경량 필터(Bilateral + 기본 엣지 + 종이 합성)로 동결하고, 무거운 FDoG/다층 피라미드 연산을 CPU로 중복 이식하지 않습니다.
* **Worker 비동기 파이프라인 격리:**
  * 메인 스레드의 WebGL 렌더링을 절대 블로킹하지 않도록, 4단계 워시 학습 가이드·밸류 맵·팔레트 조색 레시피 계산은 본 렌더 완료 후 디바운스(`250ms`)된 Web Worker 작업으로만 실행하며, 연속 조작 시 이전 워커 요청을 취소(또는 최신 `jobId`만 채택)하여 레이스 컨디션(Stale UI Update)을 방지합니다.

#### 7.3. 6개 모드 프리셋 재보정 및 QA 사인오프 (`mode_presets.json`)
1. `urban` 모드를 먼저 `sample_02`, `sample_03` 정답지에 맞춰 완성하고 `npm run test:watercolor:urban` 통과를 확인합니다.
2. 신규 엔진의 밝기·선화 특성에 맞춰 나머지 5개 모드를 개별 보정합니다:
   * `landscape`: 원경 대기 원근감 강화, 펜선 약화, 광역 습식 번짐(Base Wash) 확대
   * `portrait`: 피부톤 색온도 보호, 얼굴 내부 과도한 엣지 다크닝/해칭 억제(부드러운 여백 전환)
   * `botanical`: 잎맥·꽃잎 경계 보존력 상향, 맑은 글레이징 레이어 강조
   * `food`: 난색($a^*, b^* > 0$) 채도 보존 최우선, 탁한 먹선 및 해칭 최소화
   * `standard`: 범용 균형 프리셋 설정

---

## 5. 개발 누락 방지 최종 체크리스트 (Pre-Merge Checklist)

### A. 그래픽스 & 셰이더 안정성
* [ ] 모든 셰이더 내 `normalize()`, `pow(x, y)`($x < 0$ 방지용 `max(x, 0.0)`), `0` 나눗셈 구간에 `1e-6` 엡실론(`epsilon`) 방어 코드가 들어갔는가? (`NaN` / `Inf` 블랙 픽셀 전염 방지)
* [ ] `OES_texture_float_linear` 미지원 기기 강제 시뮬레이션 모드에서 블랙 스크린 없이 정상 폴백 렌더링이 되는가?
* [ ] 텍스처 업로드 시 `UNPACK_PREMULTIPLY_ALPHA_WEBGL` 및 블렌딩 상태(`gl.disable(gl.BLEND)` vs 패스별 합성)가 명확히 초기화되어 외곽선 검은 테두리 아티팩트가 없는가?
* [ ] `560px` 프록시, `1120px` 본 렌더, `1400px` 저장 이미지 간에 선 굵기·여백 크기·백런 스케일이 `scaleFactor`에 의해 동일한 비율로 출력되는가?

### B. 리소스 & 런타임 라이프사이클
* [ ] 슬라이더를 100회 연속 드래그해도 `gl.createTexture` / `gl.createFramebuffer` 누수가 발생하지 않는가? (Chrome DevTools Memory / WebGL Inspector 확인)
* [ ] `webglcontextlost` 강제 트리거(`WEBGL_lose_context` 확장 활용) 후 복구 시 화면이 정상 재렌더링되는가?
* [ ] 빠른 이미지 교체 및 모드 전환 시 이전 Web Worker 응답이 현재 화면의 가이드/레시피 UI를 덮어쓰지 않는가(`jobId` 검증)?

### C. 품질 & 정량 지표 (Definition of Done)
* [ ] `npm run test:watercolor:urban` 실행 시 `sample_02`, `sample_03` 종합 점수가 기존 베이스라인을 상회하며, 블루 캐스트($b^*$) 및 암부 뭉개짐(`P5`) 가드레일을 모두 통과했는가?
* [ ] `?qa=1` 4분할 비교 스튜디오에서 육안 검수 시 ① 하이라이트 흰 종이 여백 확보, ② 자잘한 노이즈 면 통합, ③ 끊김 없는 FDoG 펜선, ④ 기계적 `fract()` 철망 패턴 제거가 모두 달성되었는가?
* [ ] 기존 저장된 프리셋 JSON 및 6개 모드(`urban`, `standard`, `landscape`, `portrait`, `botanical`, `food`) 전환 시 런타임 에러나 파라미터 누락(`undefined` 유니폼 바인딩)이 없는가?
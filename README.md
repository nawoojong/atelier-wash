# Atelier Wash (`atelier-wash`)

> 사진을 찍거나 불러오면 **수채화 화풍 변환**, **보유 물감 팔레트 기준 색채 재매핑 및 조색 비율**, **화지 크기·붓 호수에 맞춘 디테일·붓터치 조절**, **명암 밸류 맵**, **밑그림 선화**, **실측 cm 구도 격자**, **4단계 채색 순서 가이드**까지 한 번에 제공하는 순수 프론트엔드 화실 웹 앱입니다.

**Live Demo (GitHub Pages)**  
👉 `https://<YOUR_GITHUB_USERNAME>.github.io/atelier-wash/`  
*(추천 GitHub 저장소 이름: **`atelier-wash`** — 저장소 생성 후 위 주소의 `<YOUR_GITHUB_USERNAME>` 부분을 본인 GitHub 아이디로 바꿔 사용하세요.)*

![Atelier Wash 스튜디오 작업 환경](src/assets/images/readme_studio_overview_1796746354946.jpg)

---

## 주요 기능 한눈에 보기

| 기능 | 그림 그리는 사람에게 주는 도움 |
| :--- | :--- |
| **WebGL2 4-Pass 수채화 엔진 & 6종 피사체 모드** | `표준 수채화`, `풍경 · 하늘`, `인물`, `꽃 · 식물`, `음식 · 정물`, `어반 잉크 & 워시` 6가지 피사체 맞춤 모드를 실시간 썸네일로 비교 전환하며, 구조 텐서 방향성 붓결·fBm 물 번짐·Wet-Edge 응집·명도 기반 종이 요철을 구현합니다. (`Space` 꾹 눌러 원본 비교 / 2종 핀 A/B 비교 지원) |
| **사진 전처리 (Pass 0)** | 국소 암부 복원(Shadow Lift), 하이라이트 여백 압축, 로컬 명암 대비, 선택형 자동 화이트밸런스로 촬영 상태가 아쉬운 사진도 수채화 작업에 맞게 정돈합니다. |
| **보유 팔레트 기반 색채 재매핑 & 조색 가이드** | 가진 물감만 켜고 끄거나 커스텀 색상을 추가하면 GPU 3D LUT를 통해 그림 전체 색감이 보유 팔레트로 재계산됩니다. **스포이드 ON/OFF·타겟 해제**를 지원하며 캔버스 클릭 시 물감 배합 비율(%)과 물 희석률을 안내합니다. |
| **화지 규격 × 묘사 밀도 · 단순화** | 엽서(10×15cm)부터 F4, F10(53×45.5cm), 사용자 지정 cm까지 종이 크기와 묘사 밀도(`세밀 묘사`~`인상주의 워시`)를 조합해 생략할 디테일과 붓터치 덩어리를 조절합니다. |
| **명암 밸류 맵 & XDoG 연필 밑그림** | 3·5·7단계 흑백 밸류 맵(Notan)과 함께, 질감 잡선을 억제하고 큰 구조선만 남기는 **수채화 전용 연필 밑그림(디테일 단순화·연필 진하기·3단계 그림자 경계선·연필 질감/깔끔한 선화 전환)**을 추출합니다. |
| **실측 cm & 구도 보조선** | 삼분할, 황금비, 3×3·4×4 등분은 물론 실제 종이 치수(cm)에 맞춘 **1cm / 2cm / 5cm 실측 격자**를 겹쳐 정확한 비례 스케치를 돕습니다. |
| **명도 구간별 레이어 & 기법 가이드** | 겹쳐 칠하기(Glazing)·닦아내기(Lifting) 등 다양한 기법에 맞춰 4개 명도 영역을 **누적 또는 단독 구간으로 분해**해 위치·주요 조색·선택 모드 기법 팁을 안내합니다. |
| **종합 레퍼런스 보드 PNG 저장** | 수채화 변환 이미지, 명암 맵, 밑그림, 조색 레시피 카드를 한 장의 인쇄·태블릿용 레퍼런스 보드 PNG로 내려받을 수 있습니다. |

---

## 팔레트 조색 & 화풍 워크플로우

![팔레트 조색 및 구도 격자 가이드](src/assets/images/readme_palette_mixing_1796746354617.jpg)

```text
[1] 현장 카메라 촬영 / 사진 업로드 / 샘플 선택 ──▶ Pass 0 전처리 및 피사체별 수채 모드 자동 추천
        │
        ▼
[2] 6종 피사체별 모드 탐색 (핀 A/B & 스플릿/꾹 눌러 원본 비교) + 화지 규격·붓터치 단순화 조절
        │
        ▼
[3] 보유 물감 팔레트(프리셋·개별 토글) ──▶ 3D LUT 색온도 보존 재매핑 + 스포이드 조색 레시피
        │
        ▼
[4] 명암 밸류(3/5/7단계) · XDoG 연필 밑그림 · 실측 cm 격자 · 명도 구간별 레이어 분해 확인
        │
        ▼
[5] 종합 페인팅 레퍼런스 보드 PNG 저장 (오프라인 PWA · 태블릿 · 인쇄 활용)
```

### 기본 제공 샘플 예제

야외 촬영 없이도 바로 테스트해 볼 수 있는 3가지 주제(어반 스케치, 정물 수채화, 풍경 워시)가 앱에 내장되어 있습니다.

<img src="src/assets/images/sample_urban_alley_1796745162351.jpg" alt="어반 스케치 샘플 예제" width="480" />

---

## GitHub Pages로 바로 웹 앱 배포하기

이 프로젝트는 백엔드 서버나 외부 API 키 없이 브라우저에서 100% 동작하는 **순수 프론트엔드(Static SPA)** 구조이며, GitHub Actions 자동 배포 워크플로(`.github/workflows/deploy.yml`)가 이미 포함되어 있습니다.

1. GitHub에서 새 저장소를 생성합니다. (추천 이름: **`atelier-wash`**)
2. 프로젝트 코드를 `main` 브랜치에 푸시합니다.
   ```bash
   git init
   git add .
   git commit -m "Initial commit: Atelier Wash watercolor studio"
   git branch -M main
   git remote add origin https://github.com/<YOUR_GITHUB_USERNAME>/atelier-wash.git
   git push -u origin main
   ```
3. GitHub 저장소의 **Settings → Pages → Build and deployment**에서 **Source**를 **GitHub Actions**로 변경합니다.
4. 몇 분 내로 빌드가 완료되며 아래 주소에서 웹 앱을 바로 사용할 수 있습니다.
   ```text
   https://<YOUR_GITHUB_USERNAME>.github.io/atelier-wash/
   ```

---

## 로컬 실행 방법

```bash
npm install
npm run dev
```

프로덕션 정적 빌드 확인:

```bash
npm run build
npm run preview
```

---

## 기술 스택

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons
- **Image & Color Engine**: WebGL2 4-Pass FBO 파이프라인 (Structure Tensor 방향성 붓질, fBm 도메인 워핑 및 Wet-Edge 추출, 16×16×16 3D LUT 팔레트 재매핑, 종이 요철·과립화·드라이 브러시·잉크 워시 합성) + Web Worker 2D Canvas 자동 폴백
- **Persistence**: 브라우저 `localStorage` 기반 커스텀 물감 및 활성 팔레트 저장

# 수채화 엔진 골든 데이터셋 (Golden Dataset) 안내

## 디렉토리 구조
- `inputs/`: 원본 테스트 샘플 (`sample_01.jpg`, `sample_02.jpg`, `sample_03.jpg`)
- `golden/<mode>/`: AI로 생성한 화풍별 정답 이미지 (`standard`, `landscape`, `portrait`, `botanical`, `food`, `urban`)
  - 파일명은 `inputs/`와 동일한 stem에 `.png`/`.jpg` 또는 `_golden.png` 형식 모두 지원합니다 (예: `golden/urban/sample_02.png`, `sample_02_golden.png`).
  - 현재 `golden/urban/`에 `sample_02.png`(정물)와 `sample_03.png`(항구) 2종이 등록되어 있습니다.

## 실행 명령어
- 단위 테스트 (지표/최적화기): `npm test`
- 어반 스케치 골든 2종 전용 회귀 테스트 + 4분할 리포트: `npm run test:watercolor:urban`
- 전체 모드 회귀 테스트 (골든 미등록 모드는 블루 캐스트/암부 들뜸 가드레일 점검): `npm run test:watercolor`
- 어반 모드 파라미터 자동 최적화 (LHS 80 + Nelder-Mead 120): `npm run optimize:watercolor -- --mode=urban`
- AI 시각 비평 포함 실행 (CLI 환경 변수 `GEMINI_API_KEY` 설정 시): `npm run test:watercolor:urban -- --ai-judge`
- 브라우저 실시간 테스트: 앱 URL 뒤에 `?qa=1`을 붙여 열고 **`어반 골든 #2 (정물)` / `어반 골든 #3 (항구)`** 버튼을 클릭하세요.

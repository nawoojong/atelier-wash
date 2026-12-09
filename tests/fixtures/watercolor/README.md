# 수채화 엔진 골든 데이터셋 (Golden Dataset) 안내

## 디렉토리 구조
- `inputs/`: 원본 테스트 샘플 (`sample_01.jpg`, `sample_02.jpg`, `sample_03.jpg`)
- `golden/<mode>/`: AI로 생성한 화풍별 정답 이미지 (`standard`, `landscape`, `portrait`, `botanical`, `food`, `urban`)
  - 파일명은 `inputs/`와 동일한 stem에 `.png` 또는 `.jpg` 권장 (예: `golden/urban/sample_01.png`)

## 실행 명령어
- 단위 테스트 (지표/최적화기): `npm test`
- 헤드리스 회귀 테스트 + 4분할 리포트: `npm run test:watercolor`
- 특정 모드 자동 최적화 (LHS 80 + Nelder-Mead 120): `npm run optimize:watercolor -- --mode=standard`
- AI 시각 비평 포함 실행 (CLI 환경 변수 `GEMINI_API_KEY` 설정 시): `npm run test:watercolor -- --ai-judge`

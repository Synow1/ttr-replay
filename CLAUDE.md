# TTR Mobile

이름은 TTR Mobile, 레포와 주소는 아직 `ttr-replay`.

TETR.IO 순위·프로필(첫 화면)과 리플레이 뷰어. 공개 레포라 개인정보와 허락받지 않은 소리·스킨 파일은 넣지 않는다. `main`에 바로 푸시한다. 구조와 기능 설명은 `README.md`.

## 확인
- 고친 뒤: `npm run typecheck && npm run build && npm run test:ui` (15초, 화면 크기 3가지와 실제 조작)
- 엔진·분석·데이터 모양을 고쳤으면 `npm test`도 (세 파일이 서로 독립이라 동시에 돌려도 된다)
- 화면을 바꿨으면 `test:ui`가 남긴 스크린샷을 직접 본다.

## 헷갈리기 쉬운 것
- `index.html`이 뷰어(`dist/watch.html`), `channel.html`이 첫 화면(`dist/index.html`)이다.
- 봇이 `archive/`를 커밋하므로 푸시 전에 `git pull --rebase`.
- `data/`, `directory.json`은 커밋하지 않는다. 로컬에 없으면 `PROFILE_BUDGET=60 npm run sync:channel`(8분쯤, 백그라운드로).
- `ch.tetr.io/api`는 1초에 한 번만. 브라우저에서 직접 못 부르고, tetr.io는 자동화 브라우저의 그림 요청도 막는다. 우회하지 않는다.
- 프로필·기록의 모양은 `src/shape.mjs` 하나를 수집기와 브라우저가 같이 쓴다. 바꾸면 `scripts/sync_channel.mjs`의 `VERSION`을 올려 다시 받게 한다.
- `?` 랭크는 공식 순위가 없다. TR로 잡은 순위는 반드시 `≈`를 붙인다.

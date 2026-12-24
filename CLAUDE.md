# TTR Mobile

이름은 TTR Mobile, 레포와 주소는 아직 `ttr-replay`.

TETR.IO 순위·프로필(첫 화면)과 리플레이 뷰어. https://synow1.github.io/ttr-replay/

- 사용자와는 한국어 반말로, 짧게. 알아서 정할 수 있는 건 정해서 배포까지 끝낸다.
- 항상 `main`에 바로 커밋·푸시한다. 작업 브랜치나 PR은 만들지 않는다.
- 공개 레포다. 개인정보와 허락받지 않은 소리·스킨 파일은 넣지 않는다.
- 구조와 기능은 `README.md`, 지금까지 정한 것·확인 못 한 것·다음 할 일은 `docs/HANDOFF.md`. 큰 결정을 하면 그 파일을 고친다.

## 확인
- 고친 뒤: `npm run typecheck && npm run build && npm run test:ui` (15초, 화면 크기 3가지와 실제 조작)
- 뷰어(`src/main.ts`, `index.html` 등)를 고쳤으면 `npm run test:viewer`도 (20초)
- 엔진·분석·데이터 모양을 고쳤으면 `npm test`도 (세 파일이 서로 독립이라 동시에 돌려도 된다)
- 화면을 바꿨으면 `test:ui`가 남긴 스크린샷을 직접 본다.

## 배포
1. `git pull --rebase origin main` 하고 `main`에 푸시. GitHub Actions `Deploy site`가 올린다(보통 10분 안쪽, 데이터를 새로 받을 때는 더).
   - 마지막 `deploy-pages`에서만 실패하면 그 실행을 재실행하지 말고(묶음이 2개가 돼 또 실패한다) `gh api -X POST repos/Synow1/ttr-replay/actions/workflows/pages.yml/dispatches -f ref=main`으로 새로 돌린다(데이터를 다 새로 받아 15분쯤). 올릴 커밋이 더 있으면 그걸 푸시하는 쪽이 빠르다.
2. 백그라운드로 `scripts/wait_deploy.sh && node test/ui.cjs https://synow1.github.io/ttr-replay/`
3. 실제 사이트 테스트가 통과한 뒤에 끝났다고 말한다.

- `android/`를 고쳤으면 푸시 후 `Android app` 작업 결과와 `screens` 사진을 본다. 여기 컨테이너에서는 에뮬레이터가 안 돈다.

## 헷갈리기 쉬운 것
- 앱은 배포된 사이트를 그대로 띄운다. 사이트를 고치면 앱도 바로 바뀌고, `window.TTRApp`의 모양을 바꾸면 이미 깔린 앱이 깨진다.
- 서명 키는 이 레포에 없고, 넣지도 않는다(공개 레포).
- `index.html`이 뷰어(`dist/watch.html`), `channel.html`이 첫 화면(`dist/index.html`)이다.
- 봇이 `archive/`를 커밋하므로 푸시 전에 `git pull --rebase`.
- `data/`, `directory.json`은 커밋하지 않는다. 로컬에 없으면 `PROFILE_BUDGET=60 npm run sync:channel`(8분쯤, 백그라운드로).
- `ch.tetr.io/api`는 1초에 한 번만. 브라우저에서 직접 못 부르고, tetr.io는 자동화 브라우저의 그림 요청도 막는다. 우회하지 않는다.
- 프로필·기록의 모양은 `src/shape.mjs` 하나를 수집기와 브라우저가 같이 쓴다. 바꾸면 `scripts/sync_channel.mjs`의 `VERSION`을 올려 다시 받게 한다.
- `?` 랭크는 공식 순위가 없다. TR로 잡은 순위는 반드시 `≈`를 붙인다.

# TTR Replay — 비공식 TETR.IO 리플레이 뷰어

**https://synow1.github.io/ttr-replay/**

팬이 만든 비공식 뷰어로 TETR.IO와 관련이 없다. 리플레이는 커뮤니티 서버(inoue.szy.lol)에서 받아 온다.

모바일(세로·가로모드)에서 렉 없이 TETR.IO 리플레이(`.ttrm`, `.ttr`)를 탐색하고 볼 수 있도록 만든 초경량 2D Canvas 웹 뷰어.

## 주요 기능
- **Zero-Desync 시즌 2 엔진:** `@haelp/teto/engine` (`Triangle.js` v4.2.9) 기반. 6분짜리 마진 타임 라운드 및 40L `no_szo`까지 100% 일치 검증 완료.
- **공식 클라이언트 리플레이 화면을 따른 디자인** (녹화 영상을 보고 비율·색을 재서 직접 그림. 공식 이미지·글꼴 파일은 쓰지 않음):
  - 주황 `REPLAY` 헤더와 `WATCHING A VS B, ROUND n`, 모서리가 잘린 `HOLD`/`NEXT` 상자, 보드 아래 이름표, `PIECES`/`ATTACK`/`TIME`/`VS SCORE`(40L은 `INPUTS`/`LINES` 포함), 주황 진행선과 하단 조작부.
  - 위험하면 테두리·수치가 빨개지고 다음 조각 자리에 X 표시. 라운드가 끝나면 `FINISH!` → 파랑/빨강 점수 화면 → `WINNER!`.
  - 점수는 재생 중인 시점 기준으로만 보여 줌. 배경은 설정에서 내 사진으로 교체 가능(기기에만 저장).
  - 글꼴: [Gidole](https://www.npmjs.com/package/@fontsource/gidole) (SIL OFL 1.1), 빌드 때 HTML에 포함.
- **원탭 랭킹 & 닉네임 검색 브라우저:**
  - **랭킹 탭:** 글로벌 Top 50 · 한국 Top 10 · 네임드 레전드(63명, 693개 리플레이 링크 내장). 아바타·랭크 배지(`X+`/`X`/`Z`)·TR·APM/PPS/VS 확인 후 플레이어 탭 → 최근 10경기 & 40L 최고기록을 1탭으로 즉시 재생.
  - **닉네임 검색 탭:** 내장 63명 + 이들과 대전한 모든 상대방 경기까지 실시간 필터링. 검색창에 `tetr.io/#R:...` 링크나 ID를 바로 붙여넣어도 즉시 재생.
  - **임의 계정 실시간 검색(선택):** `ch.tetr.io/api`는 브라우저 CORS를 차단하므로, [`worker/ch-proxy.js`](./worker/ch-proxy.js)를 Cloudflare Workers(무료 플랜 일 10만 요청)에 배포해 설정에 URL만 넣으면 모든 TETR.IO 계정 실시간 조회 및 리더보드 라이브 갱신 지원.
- **모바일 가로·세로 자동 최적화 & 스터디 도구:**
  - 세로 2P 컴팩트 상단 `HOLD | NEXT` 바 / 가로 2P & 1P 집중 모드 풀 브로드캐스트 레이아웃.
  - 3초(180프레임) 키프레임 스냅샷 캐시, `-1f / +1f` 프레임 스텝(누르면 일시정지), 실시간 키 입력 오버레이, `0.25x ~ 10x` 배속, 라운드 요약 스탯 표, Web Audio로 직접 합성한 효과음(이동·회전·홀드·드롭·콤보·스핀·B2B·가비지·위험 경보, 첫 터치부터 켜짐).

## 배포
`main`에 푸시하거나 6시간마다 `.github/workflows/pages.yml`이 랭킹·최근 경기를 새로 받아 빌드하고 GitHub Pages에 올린다. 랭킹을 못 받으면 레포에 들어 있는 `src/directory_data.ts`로 빌드한다.

## 경기 보관
TETR.IO는 리플레이를 몇 주 뒤에 지운다. `scripts/archive.mjs`가 배포 때마다(6시간마다) `PLAYERS`에 적은 선수의 새 리플레이를 `archive/`에 저장하고 커밋한다. 선수를 추가하려면 그 목록에 id를 넣는다. 저장이 계속 실패하면 배포 작업이 실패로 표시된다.

## 내 효과음
설정에서 zip이나 소리 파일(`harddrop.ogg`, `combo_1.ogg` 등 TETR.IO PLUS 팩과 같은 이름)을 고르면 그 소리로 바뀐다. 파일은 브라우저에만 저장된다. 레포에는 허락받지 않은 소리를 넣지 않는다.

## 내 블록 스킨
설정의 "스킨 파일"에서 스킨 그림이나 zip을 고르면 적용된다. 테트리오(일반·연결형, 고스트 포함), 옛 테트리오 한 줄짜리(12.4:1), Jstris(9:1, 연결형 9:20), TETR.IO PLUS 설정 파일(`.tpse`)을 읽고, 움직이는 스킨은 첫 장면만 쓴다. 브라우저에만 저장된다.

## 개발 & 빌드
```bash
npm install
npm run sync    # ch.tetr.io에서 최신 Top 50 + KR Top 10 + 네임드 & 최근 경기 갱신
npm run typecheck
npm run build   # -> dist/index.html (단일 자급자족 HTML 번들, ~280 KB)
node scripts/fetch_bundle.mjs && node build.mjs --bundle .bundle   # 외부 접속이 막힌 곳(claude.ai 아티팩트)용: 경기 파일까지 같이 묶음
npm test        # 48/48 보드 셀 일치 + 40L + 키프레임 탐색 무결성 검증
```

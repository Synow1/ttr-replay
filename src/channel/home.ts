import { APP, APP_NAME, newestApp, updateApp, type App } from "../app";
import { getAvatarUrl } from "../directory";
import { me } from "../me";
import { lineChart } from "./chart";
import { loadField, loadHome, loadKnown, loadTops, meetMissing, showable, stars } from "./data";
import { ladderRow, redraw } from "./find";
import { avatar, bigResult, esc, flag, MODE_NAME, newsText, num, short, skeleton } from "./format";
import { LadderMap } from "./map";
import { myCard } from "./mine";
import { failure, replaceOld, two, type Page } from "./page";
import { falling, slot } from "./pieces";
import { wantTyping } from "./search";


const NEWS = 8; // at first

export async function homePage(el: HTMLElement, page: Page) {
  el.innerHTML = `${skeleton(6)}`;
  const [h, tops] = await Promise.all([loadHome(), loadTops().catch(() => null)]);
  if (!page.alive()) return;
  const s = h.stats;
  const u = (n: string) => `<i class="u">${n}</i>`;
  const big = (v: number) => short(v).replace(/[만억]$/, u);
  const tiles: [string, string, string][] = [
    ["전체 계정", big(s.usercount), `하루 +${short(Math.round(s.usercount_delta * 86400))}`],
    ["누적 판수", big(s.gamesplayed), `초당 ${s.gamesplayed_delta.toFixed(1)}판`],
    ["총 플레이 시간", big(s.gametime / 3600 / 24 / 365) + u("년"), ""],
    ["놓은 블록", big(s.piecesplaced), ""]
  ];
  const news = (from: number, to?: number) => h.news.slice(from, to).map((n) => newsText(n)).join("");
  const top = `${APP ? `<div class="update-card" hidden></div>` : ""}
    <section class="mine"></section>
    ${APP ? `<button class="play-card"><span><b>테트리오 플레이</b><small>터치 버튼으로 바로 시작</small></span>${slot()}</button>${APP_NAME ? `<button class="app-version">앱 버전 <b>${esc(APP_NAME)}</b><span></span></button>` : ""}` : ""}
    <section class="starred" hidden><h2 class="head">즐겨찾기</h2><div></div></section>`;
  const firsts = `${tops ? `<h2 class="head">지금 1위</h2><div class="tops scroll">${tops.list.map((t) => `<a class="top" href="#/lb/${t.m}">${t.i ? `<img class="glow" src="${esc(getAvatarUrl({ id: t.i, av: t.av }))}" alt="" data-pic data-who="${esc(t.i)}" />` : ""}<small>${MODE_NAME[t.m]}${t.m.startsWith("zenith") ? " · 주간" : ""}</small>${avatar(t, "lg")}<em>${t.m === "league" ? `${num(t.v)}${u("TR")}` : bigResult(t.m, t.v)}</em><b>${flag(t.c)}${esc(t.u)}</b></a>`).join("")}</div>` : ""}`;
  const beside = `<div class="links"><a href="#/league"><b>랭크 커트라인과 분포</b><small>랭크별 평균, 나라별 랭커</small></a><a href="#/vs"><b>두 명 비교</b><small>스탯과 예상 승률</small></a></div>
    <section class="block"><div class="act"></div></section>`;
  const told = `<h2 class="head">소식</h2><ul class="news">${news(0, NEWS)}</ul>${h.news.length > NEWS ? `<button class="btn more">소식 더 보기</button>` : ""}`;
  const counts = `<dl class="tiles">${tiles.map(([k, v, n]) => `<div><dt>${k}</dt><dd>${v}</dd><small>${n}</small></div>`).join("")}</dl>`;
  el.innerHTML = `<section class="lead">${falling()}<canvas class="lead-gl" aria-hidden="true"></canvas>
      <a class="lead-text" href="#/map"><h1><span class="count">${num(s.rankedcount)}</span>명의 랭커</h1><small>점 하나가 한 명, 색은 랭크 <b>지도 ›</b></small></a>
      <a class="search-link" href="#/search">${SEARCH}<span>닉네임 또는 리플레이 링크</span></a></section>
    ${two(top + told, firsts + beside + counts, top + firsts + beside + told + counts, "home")}
    <p class="note end-note">${esc(showable(h.at))} 기준 · 데이터는 TETRA CHANNEL API, 비공식 팬 사이트</p>`;
  el.querySelector(".play-card")?.addEventListener("click", () => APP!.play());
  el.querySelector(".search-link")!.addEventListener("click", wantTyping);
  el.querySelector(".more")?.addEventListener("click", (e) => {
    (e.currentTarget as HTMLElement).remove();
    el.querySelector(".news")!.insertAdjacentHTML("beforeend", news(NEWS, 40));
  });
  const update = el.querySelector<HTMLElement>(".update-card");
  const look = (pressed = false) => void (APP && offerUpdate(APP, update!, pressed));
  el.querySelector(".app-version")?.addEventListener("click", () => look(true));
  look();
  // One value every 30 seconds for two days, newest first
  const end = Date.parse(h.at.replace("Z", ":00Z"));
  const pts: [number, number][] = [];
  for (let i = h.activity.length - 1; i >= 0; i -= 20) pts.push([end - i * 30000, h.activity[i]]);
  const clock = (t: number) => new Date(t).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  lineChart(el.querySelector(".act")!, { title: "활동 중인 유저", sub: "최근 이틀", points: pts, zero: true, h: 120, fmt: (v) => `${num(v)}명`, tick: (v) => num(v), when: clock });
  countUp(el.querySelector(".count")!, s.rankedcount, num);
  let map: LadderMap | null = null;
  let rows = "";
  const mine = el.querySelector<HTMLElement>(".mine")!;
  const lead = el.querySelector<HTMLElement>(".lead")!;
  // The app lets one request a second through: the own card first, then one after the other, nobody twice
  let asking = Promise.resolve();
  const own = () => {
    lead.classList.toggle("low", !!me());
    asking = asking.then(() => myCard(mine, page)).catch(() => {});
  };
  const starred = el.querySelector<HTMLElement>(".starred")!;
  const list = starred.querySelector("div")!;
  /** What needs the ladder: the map and the favourites, as they are now. */
  const ranked = async () => {
    starred.hidden = !stars().length;
    const got = await Promise.all([loadField(), loadKnown()]).catch(() => null);
    if (!got && !rows) failure(list, ranked);
    if (!got) return;
    const [l, known] = got;
    const names = stars(); // under the names of today, now that the ladder is there
    await new Promise((ok) => setTimeout(ok)); // the page first, then tens of thousands of points
    if (!page.alive()) return;
    if (!map) {
      const gl = el.querySelector<HTMLCanvasElement>(".lead-gl")!;
      map = new LadderMap(gl, l, true);
      map.inset = () => [gl.clientWidth * 0.1, gl.clientHeight * 0.19, gl.clientWidth * 0.1, gl.clientHeight * 0.14]; // the near end is drawn larger
      gl.classList.toggle("ready", map.ok);
    }
    if (map.ok) map.draw(); // it stands still while nobody looks
    const now = `<ol class="rows">${names.map((u) => ladderRow(l, known, u)).join("")}</ol>`;
    if (now !== rows) list.innerHTML = rows = now;
    // The same numbers as on the own card above, and as fresh ones for the others
    asking = asking
      .then(async () => redraw(list, l, await loadKnown(), me()))
      .then(() => meetMissing(names, page.alive, (u, k) => redraw(list, l, k, u), true))
      .catch(() => {});
  };
  page.refresh = () => {
    look(); // the app may stay open for days
    own();
    void ranked();
    replaceOld(page, loadHome, h);
  };
  own();
  await ranked();
}

export const PAD = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7h10a5 5 0 015 5v2.5a3 3 0 01-5.4 1.8L15.5 15h-7l-1.1 1.3A3 3 0 012 14.5V12a5 5 0 015-5zM7.5 9.5v3M6 11h3M15.5 11h.01M17.5 12.5h.01"/></svg>`;
const SEARCH = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/></svg>`;

/** Runs a number up to its value once. */
function countUp(el: HTMLElement, to: number, show: (v: number) => string) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const t0 = performance.now();
  const step = (t: number) => {
    const k = Math.min(1, (t - t0) / 900);
    el.textContent = show(to * (1 - (1 - k) ** 4));
    if (k < 1) requestAnimationFrame(step);
    else el.textContent = show(to);
  };
  requestAnimationFrame(step);
}

/** `pressed`: by hand, so it says that it looks, and that it could not. */
async function offerUpdate(app: App, card: HTMLElement, pressed: boolean) {
  const said = card.parentElement!.querySelector(".app-version span");
  if (said && pressed) said.textContent = " · 확인 중…";
  const [v] = await Promise.all([newestApp(), pressed && new Promise((ok) => setTimeout(ok, 400))]);
  if (!card.isConnected) return;
  if (!v) {
    if (said && pressed) said.textContent = " · 확인하지 못했어요. 다시 누르기";
    return;
  }
  const newer = v.code > app.version();
  if (said) said.textContent = newer ? ` · 새 버전 ${v.name} 나옴` : " · 최신 · 눌러서 확인";
  if (!newer || card.dataset.code === String(v.code)) return; // the button there may be in the middle of it
  card.dataset.code = String(v.code);
  card.innerHTML = `<b>새 버전 ${esc(v.name)}</b><ul>${v.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul><button class="btn primary">업데이트</button>`;
  const b = card.querySelector("button")!;
  b.addEventListener("click", () => updateApp(app, (t) => (b.textContent = t)));
  card.hidden = false;
}

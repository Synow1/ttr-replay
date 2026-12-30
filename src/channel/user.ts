import { loadArchive } from "../archive";
import { esc } from "../duel";
import { me as mine, setMe } from "../me";
import { recentDays, type DayRow, type Match, type Mode, type Profile, type Run } from "../shape.mjs";
import { achText } from "./achtext";
import { lineChart, radar } from "./chart";
import {
  addRecent, column, dayNumbers, digits, FRESH, hasLive, loadAch, loadField, loadHome, loadDays, loadLadder, loadProfile, loadOldDays, loadRuns, met, nameNow, olderMatches, rowNumbers, rowOf, showable, stars, stat, STAT_GROUPS, STATS, toggleStar, likelyTr,
  type AchMeta, type Field, type Found, type Home, type Ladder, type Numbers, type Piece, type RecordMode, type Stat
} from "./data";
import {
  achValue, ago, among, avatar, bigResult, CATEGORIES, countryName, day, duration, exact, firstText, flag, MEDALS, minutes, MODE_NAME, mods, newsText, num, outcome, record, placeMark, placeTag, playButton, rankBadge, rankEdges, recordShare, replayLink, result, short, showStat, skeleton, tier, topText
} from "./format";
import { everyone, find, ladderRow, near } from "./find";
import { matchHref } from "./matchpage";
import { form, LAST, usual } from "./mine";
import { choice, failure, lastChoice, two, type Page } from "./page";

// One player: header, then tabs that fit a phone.

type Tab = "sum" | "games" | "records" | "ach" | "info";
const TABS: [Tab, string][] = [["sum", "요약"], ["games", "경기"], ["records", "기록"], ["ach", "업적"], ["info", "정보"]];
interface Ctx {
  name: string;
  p: Profile | null;
  missing: ReadonlySet<Piece>; // still on its way
  failed: ReadonlySet<Piece>; // could not be fetched
  l: Ladder; // everyone with a rank, to compare with; nobody until it is there
  f: Field; // the same with the "?" among them
  row: number; // where in the field, or -1
  place: number; // official place, or 0
  rd: number;
  me: Numbers | null;
  home: Home | null;
  rank: string;
  hiddenPlace: number;
  page: Page;
  again: () => void; // asks for what is missing or old
}

const NOBODY: Field = { at: "", size: 0, ranked: 0, u: [], c: [], r: [], tr: [], a: [], p: [], vs: [], gx: [], gl: [], rd: [], gp: [], gw: [], lv: [], ar: [], place: [], row: new Map(), id: () => "" };
const pieceOf = (t: Tab): Piece => (t === "games" ? "recent" : "sum");

export async function userPage(el: HTMLElement, raw: string, page: Page) {
  let name = raw.toLowerCase();
  // The name is there at once, so it can glide over from the list that was tapped
  el.innerHTML = `<header class="hero"><div class="hero-row">${avatar(met().get(name) || {}, "xl")}<div class="hero-name"><h1>${esc(name)}</h1><small>&nbsp;</small></div></div></header>${skeleton(4)}`;
  let l: Ladder = NOBODY;
  let f = NOBODY;
  let home: Home | null = null;
  let row = -1;
  let x: Found | null = null;
  let busy = false;
  let lost = false;
  let got = 0; // when all of it was last asked for
  let ctx!: Ctx;
  let head = "";
  let shown = "";
  let graph = "";
  const tab = (): Tab => (x ? page.state.tab ?? "sum" : "sum");

  /** Draws the open tab. Only what the player asked for fades in; what merely arrives later takes its place in silence. */
  const show = (asked = true) => {
    const body = el.querySelector<HTMLElement>(".tab-body")!;
    const t = tab();
    body.classList.toggle("still", !asked);
    body.dataset.of = t;
    shown = part(t, ctx);
    graph = flowPart(ctx);
    el.querySelectorAll<HTMLElement>("[data-t]").forEach((b) => (b.classList.toggle("on", b.dataset.t === t), b.setAttribute("aria-pressed", String(b.dataset.t === t))));
    if (t === "sum") summary(body, ctx);
    else if (ctx.failed.has(pieceOf(t))) failure(body, ctx.again);
    else if (ctx.missing.has(pieceOf(t))) body.innerHTML = skeleton(4);
    else if (t === "games") void games(body, ctx);
    else if (t === "records") records(body, ctx);
    else if (t === "ach") achievements(body, ctx).catch(() => tab() === t && failure(body, () => show()));
    else info(body, ctx);
    foot();
  };

  /** How old this is, and a way to renew it. */
  const foot = () => {
    const at = x?.p.at || l.at;
    el.querySelector(".end-note")!.innerHTML = `${at ? `${esc(showable(at))} 기준` : ""}${
      busy ? " · 새로 받는 중…" : lost ? ` · 새로 받지 못했어요 ${el.querySelector(".lost") ? "" : `<button class="renew">다시 시도</button>`}` : hasLive() ? ` <button class="renew">새로 받기</button>` : ""
    }`;
    el.querySelector(".end-note .renew")?.addEventListener("click", (e) => {
      if (lost || Date.now() - got > FRESH) void run();
      else (e.currentTarget as HTMLElement).replaceWith("· 방금 받은 기록이에요");
    });
  };

  /** Called again as more of the profile comes in; only what changed is drawn anew. */
  const draw = () => {
    const p = x?.p ?? null;
    if (p) {
      // An old name leads here too; from now on it is today's
      const now = nameNow(p.id, p.u);
      if (now !== name) page.moved(`#/u/${encodeURIComponent((name = now))}`);
      row = rowOf(f, p.id, name);
    }
    const holes: Piece[] = x ? [...x.missing, ...x.failed] : busy || lost ? ["sum"] : [];
    const [missing, failed] = busy ? [new Set(holes), new Set<Piece>()] : [new Set<Piece>(), new Set(holes)];
    // The profile is usually newer than the nightly ladder
    const g = missing.has("sum") || failed.has("sum") ? undefined : p?.league;
    const listed = row >= 0 && (!g || g.gp > 0); // a new season starts before the ladder is collected again
    const me: Numbers | null = g?.gp && g.tr > 0
      ? { tr: g.tr, a: g.a || 0, p: g.p || 0, vs: g.vs || 0, gx: g.gx, gp: g.gp, gw: g.gw, lv: p!.lv, ar: p!.ar }
      : listed ? rowNumbers(f, row) : null;
    const rank = g?.gp ? g.r : listed ? f.r[row] : "z";
    ctx = {
      name, p, missing, failed, l, f, row, me, home, rank, page,
      place: g && g.s > 0 ? g.s : rank !== "z" && listed ? f.place[row] : 0,
      rd: g?.rd || (row >= 0 ? f.rd[row] : 0),
      hiddenPlace: rank === "z" && listed && f.r[row] === "z" ? f.place[row] : 0,
      again: () => void run()
    };
    const c = p?.c || (row >= 0 ? f.c[row] : "");
    const starred = stars().includes(name);
    const chips = [
      `Lv ${num(p?.lv ?? f.lv[row])}`,
      `AR ${num(p?.ar ?? f.ar[row])}`,
      p && p.gt >= 0 ? `플레이 ${short(Math.round(p.gt / 3600))}시간` : "",
      p && p.gp >= 0 ? `온라인 ${short(p.gp)}판` : ""
    ].filter(Boolean);
    const html = `<header class="hero ${p?.bn ? "banner" : ""}">
        ${p?.bn ? `<img class="ban" src="https://tetr.io/user-content/banners/${esc(p.id)}.jpg?rv=${p.bn}" alt="" data-pic />` : ""}
        <div class="hero-row">${avatar({ i: p?.id || (row >= 0 ? f.id(row) : ""), av: p?.av }, "xl")}
          <div class="hero-name"><h1>${esc(name)}</h1><small>${flag(c)}${c ? esc(countryName(c)) : ""}${p?.sup ? ` · <i class="sup">서포터${"★".repeat(p.sup)}</i>` : ""}</small></div>
          <button class="star ${starred ? "on" : ""}" aria-pressed="${starred}" title="즐겨찾기" aria-label="즐겨찾기">★</button></div>
        ${p?.title ? `<div class="title">${esc(titleText(p.title))}</div>` : ""}
        ${p?.old.length ? aka(p.old) : ""}
        <div class="tags">${chips.map((x) => `<span>${x}</span>`).join("")}<a href="https://ch.tetr.io/u/${encodeURIComponent(name)}" target="_blank" rel="noopener noreferrer">공식 프로필 ↗</a></div>
        ${p?.bio ? `<p class="bio">${esc(p.bio)}</p>` : ""}
        ${p?.badges.length ? `<div class="badges scroll">${p.badges.map((b) => `<img src="https://tetr.io/res/badges/${esc(b.id)}.png" alt="${esc(b.label)}" title="${esc(b.label)}" loading="lazy" data-badge data-pic />`).join("")}</div><p class="note badge-name" hidden></p>` : ""}
      </header>
      ${p ? `<nav class="tabs">${TABS.map(([k, t]) => `<button data-t="${k}">${t}</button>`).join("")}</nav>` : ""}
      <div class="tab-body"></div><p class="note end-note"></p>`;
    if (!head) addRecent(name);
    if (html === head) {
      if (part(tab(), ctx) !== shown) show(false);
      else if (flowPart(ctx) !== graph) {
        graph = flowPart(ctx);
        const flow = el.querySelector<HTMLElement>(".flow");
        if (flow) trChart(flow, ctx);
      }
      return foot();
    }
    const first = !head;
    head = html;
    const was = el.querySelector(".ava");
    el.innerHTML = html;
    // The same picture is not loaded again
    const now = el.querySelector(".ava");
    if (!first && was && now && was.outerHTML === now.outerHTML) now.replaceWith(was);
    el.querySelector(".star")!.addEventListener("click", (e) => {
      const b = e.currentTarget as HTMLElement;
      const on = toggleStar(name);
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    });
    el.querySelectorAll<HTMLElement>("[data-badge]").forEach((b) =>
      b.addEventListener("click", () => {
        const t = el.querySelector<HTMLElement>(".badge-name")!;
        t.hidden = false;
        t.textContent = b.title;
      })
    );
    el.querySelectorAll<HTMLElement>("[data-t]").forEach((b) =>
      b.addEventListener("click", () => {
        page.state.tab = b.dataset.t;
        // The tab bar sticks to the top: a new tab starts right below it
        const top = el.querySelector<HTMLElement>(".hero")!.offsetHeight;
        if (scrollY > top) scrollTo(0, top);
        show();
      })
    );
    show(first);
    // From now on it can be left and come back to, wherever the lookup was
    page.refresh = () => {
      void compare().catch(() => {}); // with a newer ladder, if there is one
      if (hasLive() && (lost || !l.size || Date.now() - got > FRESH)) void run();
    };
  };
  // The profile does not wait for the ladder it is compared with, nor the other way round
  const compare = async () => {
    [l, home, f] = await Promise.all([loadLadder(), loadHome().catch(() => null), loadField()]);
    row = f.row.get(name) ?? -1;
    if (page.alive() && (x || row >= 0)) draw();
  };
  /** What is on screen stays until the new one has as much. */
  const take = (y: Found) => {
    const holes = (z: Found) => z.missing.size + z.failed.size;
    if (!x || holes(y) <= holes(x)) x = y;
  };
  /** Asks for the profile, and for the ladder if that is not there yet. */
  const run = async (): Promise<void> => {
    if (busy) return;
    [busy, lost] = [true, false];
    if (head) draw();
    const beside = l.size ? null : compare().then(() => true, () => false);
    try {
      const y = await loadProfile(name, (now) => {
        take(now);
        if (page.alive()) draw();
        return page.alive();
      });
      if (y) take(y);
      lost = !!y?.lost;
      got = y?.busy ? 0 : Date.now(); // 0: left in the middle
    } catch {
      lost = true;
    }
    if (!x && (await beside) === false) lost = true;
    busy = false;
    if (page.alive() && (x || row >= 0)) draw();
  };
  await run();
  if (!page.alive() || x || row >= 0) return;
  if (lost) throw new Error(`${name} could not be fetched`);
  el.innerHTML = `<div class="empty"><b>${esc(name)}</b><p>${
    hasLive() ? "이런 유저를 못 찾았어요. 닉네임이 틀렸거나 그사이 바뀌었을 수 있어요." : "미리 받아둔 목록에 없어요. 리그 랭크가 있는 유저는 전부 있지만, 랭크가 없으면 많이 플레이한 유저만 있어요."
  }</p><div class="actions"><a class="btn" href="#/search">다시 검색</a><a class="btn" href="https://ch.tetr.io/u/${encodeURIComponent(name)}" target="_blank" rel="noopener noreferrer">공식 사이트 ↗</a></div></div><div class="near"></div>`;
  const [all, others, known] = await everyone();
  const meant = [...new Set([...find(all, others, name, 6), ...near(all, others, name)])].slice(0, 8);
  if (meant.length && page.alive()) el.querySelector(".near")!.innerHTML = `<h2 class="head">혹시 이 유저?</h2><ol class="rows">${meant.map((u) => ladderRow(all, known, u)).join("")}</ol>`;
}

/** What a tab shows, to tell whether it has changed. */
function part(t: Tab, x: Ctx): string {
  const p = x.p;
  const what = !p ? null : t === "sum" ? [p.league, p.modes, p.ach] : t === "games" ? p.recent : t === "records" ? [p.modes, p.pbs, p.runs, p.zen] : t === "ach" ? p.ach : { ...p, at: "" };
  return JSON.stringify([t, t === "sum" && x.l.at, x.missing.has(pieceOf(t)), x.failed.has(pieceOf(t)), what]);
}
/** The same for the graph in the summary: it comes later and is drawn alone. */
const flowPart = (x: Ctx) => JSON.stringify([x.missing.has("flow"), x.failed.has("flow"), x.p?.flow, x.p?.league.past]);

function titleText(t: NonNullable<Profile["title"]>): string {
  if (t.type === "twc") return `🏆 TETR.IO 월드 챔피언십 ${t.detail ?? ""} 우승`;
  if (t.type === "staff") return "TETR.IO 스태프";
  return t.header || t.footer || t.type;
}

// ---------------------------------------------------------------- summary

/** How season 1 ended for them, if they played it. */
const ended = (x: Ctx) => x.p?.league.past.find(([s]) => s === "1");
/** Whether the page shows season 1. Not carried over to other players: everyone is first seen as they are now. */
const past = (x: Ctx) => (x.page.state.season === 1 ? ended(x) : undefined);
/** How many had a rank when season 1 ended: the last place on TETR.IO's own list of it, which no longer changes. */
const SEASON1_PLAYERS = 49073;
function season1Card(x: Ctx, [, place, r, tr, a, p, vs, gp = 0, gw = 0, gl = 0, rd = 0, gx = 0, best = "", name = ""]: Profile["league"]["past"][number]): string {
  const me: Numbers = { tr, a: a || 0, p: p || 0, vs: vs || 0, gx, gp, gw };
  const keys = (["a", "p", "vs", "app", "dss", "gx", "win", "gp"] as Stat[]).filter((k) => stat(me, k) > 0);
  const note = [best && best !== "z" ? `최고 랭크 ${best.toUpperCase()}` : "", gp ? `${num(gp)}판 ${num(gw)}승` : "", name && name !== x.name ? `그때 이름 ${esc(name)}` : ""].filter(Boolean).join(" · ");
  return `<section class="card"><h2>테트라 리그 시즌 1 <small>최종 성적</small></h2>
    <div class="league">${rankBadge(r, true)}<div><b class="tr">${num(tr, 1)}</b><i class="unit">TR</i>${gl > 0 ? `<div class="glicko">Glicko: <b>${num(gl)}</b> ± ${Math.round(rd)}</div>` : ""}${place > 0 ? "" : `<div class="where"><small>최종 순위 없음</small></div>`}</div></div>
    ${place > 0 ? spots(place, -1, "", (place / SEASON1_PLAYERS) * 100) : ""}
    <div class="stats">${keys.map((k) => `<div><small>${STATS[k].label}</small><b>${showStat(k, stat(me, k))}</b></div>`).join("")}</div>
    ${note && `<p class="note">${note}</p>`}</section>`;
}

function summary(el: HTMLElement, x: Ctx) {
  const { p, me, l, home } = x;
  const wide: Stat[] = ["a", "p", "vs", "app", "dss", "gx", "win", "gp"];
  const g = x.missing.has("sum") || x.failed.has("sum") ? undefined : p?.league;
  const { place } = x;
  const r = x.rank;
  const info = r !== "z" ? home?.ranks[r] : undefined;
  let league = `<section class="card"><h2>테트라 리그</h2><p class="note">이번 시즌 리그 기록이 없어요.</p></section>`;
  if (!me && g?.gp)
    league = placing(x, g);
  if (me) {
    const where = r === "z"
      ? x.hiddenPlace ? `예상 세계 <b class="${tier(x.hiddenPlace)}">≈${num(x.hiddenPlace)}위</b> <small>공식 순위 없음</small>` : `<small>${(g?.gp ?? 0) < 10 ? `배치 ${g?.gp ?? 0}/10` : "공식 순위 없음"}</small>`
      : "";
    const gl = g ? g.gl : x.row >= 0 ? x.f.gl[x.row] : 0;
    league = `<section class="card"><h2>테트라 리그 ${g?.dc ? `<i class="warn">오래 쉬어서 오차 커지는 중</i>` : ""}</h2>
      <div class="league">${rankBadge(r, true)}<div><b class="tr">${num(me.tr, g ? 1 : 0)}</b><i class="unit">TR</i>${gl > 0 && me.tr > 0 ? `<div class="glicko">Glicko: <b>${num(gl)}</b> ± ${Math.round(x.rd)}</div>` : ""}${where && `<div class="where">${where}</div>`}</div></div>
      ${r === "z" ? "" : spots(place, g?.sl ?? -1, p?.c ?? "", l.size && place > 0 ? (place / l.size) * 100 : 0)}
      ${r === "z" && me.gp >= 10 ? `<p class="note">랭크가 ?인 건 레이팅 오차(±${Math.round(x.rd)})가 100보다 커서예요. 몇 판 하면 다시 나와요.</p>` : nextRank(x)}
      <div class="stats">${wide.map((k) => {
        const v = stat(me, k);
        return `<div><small>${STATS[k].label}</small><b>${showStat(k, v)}</b>${among(l, k, v, x.name, r === "z")}</div>`;
      }).join("")}</div>
      ${g ? `<p class="note">${g.br && g.br !== "z" ? `최고 랭크 ${g.br.toUpperCase()} · ` : ""}${num(g.gp)}판 ${num(g.gw)}승</p>${g.dc && r !== "z" ? `<p class="note">오차가 100을 넘으면 랭크가 ?로 숨겨져요. TR은 그대로예요.</p>` : ""}` : ""}
    </section>`;
    const flow = `<section class="card"><div class="flow"></div></section>
    ${guess(x, me)}`;
    const style = `${info ? `<section class="card"><h2>플레이 스타일 <small>${r.toUpperCase()} 랭크 평균과 비교</small></h2><div class="style"><div class="radar"></div>${versusAverage(me, info)}</div></section>` : ""}`;
    league = two(league, flow) + style;
  }
  const old = past(x);
  if (old) league = two(season1Card(x, old), `<section class="card"><div class="flow"></div></section>`);
  if (ended(x)) league = `<div class="seg small seasons" role="group" aria-label="시즌">${[[0, "이번 시즌"], [1, "시즌 1"]].map(([n, t]) => `<button data-season="${n}" class="${n === (old ? 1 : 0) ? "on" : ""}" aria-pressed="${n === (old ? 1 : 0)}">${t}</button>`).join("")}</div>${league}`;
  if (x.missing.has("sum") || x.failed.has("sum")) {
    el.innerHTML = `${me ? league : ""}<div class="rest">${skeleton(4)}</div>`;
    for (const later of [".flow", ".radar"]) el.querySelector(later)?.closest(".card")?.remove();
    guessing(el, x);
    if (x.failed.has("sum")) failure(el.querySelector(".rest")!, x.again, "자세한 기록을 불러오지 못했어요");
    return;
  }
  el.innerHTML = `${league}
    ${p ? `<div class="modes">${(["40l", "blitz", "zenith", "zenithex"] as RecordMode[]).map((m) => modeCard(m, x)).join("")}</div>` : ""}
    ${p ? bestAch(p) : `<section class="card"><h2>자세한 기록</h2><p class="note">경기 기록, 40라인, 업적은 각 부문 상위권만 미리 받아둬요.${hasLive() ? "" : " 나머지는 공식 사이트에서 볼 수 있어요."}</p><a class="btn" href="https://ch.tetr.io/u/${encodeURIComponent(x.name)}" target="_blank" rel="noopener noreferrer">공식 프로필 ↗</a></section>`}
    <div class="actions">${mine() && mine() !== x.name ? `<a class="btn" href="#/vs/${encodeURIComponent(mine())}/${encodeURIComponent(x.name)}">나랑 비교</a>` : `<a class="btn" href="#/vs/${encodeURIComponent(x.name)}">다른 유저랑 비교</a>`}${!mine() || mine() === x.name ? `<button class="btn mine" aria-pressed="${!!mine()}">${mine() ? "내 프로필 ✓" : "이게 나예요"}</button>` : ""}${x.row >= 0 ? `<a class="btn" href="#/map?u=${encodeURIComponent(x.name)}">지도에서 보기</a>` : ""}</div>`;
  el.querySelectorAll<HTMLElement>("[data-season]").forEach((b) => b.addEventListener("click", () => {
    x.page.state.season = Number(b.dataset.season);
    summary(el, x);
  }));
  el.querySelector(".btn.mine")?.addEventListener("click", () => {
    setMe(mine() ? "" : x.name);
    summary(el, x);
  });
  guessing(el, x);
  const flow = el.querySelector<HTMLElement>(".flow");
  if (flow && p) trChart(flow, x);
  else flow?.closest(".card")!.remove();
  const web = el.querySelector<HTMLElement>(".radar");
  if (web && me && info && l.size) {
    const keys: Stat[] = ["a", "p", "vs", "app", "dss"];
    const avg: Numbers = { tr: 0, a: info.apm, p: info.pps, vs: info.vs, gx: 0, gp: 0, gw: 0 };
    // Full reach is what the best one in a thousand gets
    const full = keys.map((k) => column(l, k).slice().sort()[Math.floor(l.size * 0.999)]);
    radar(web, keys.map((k) => STATS[k].label), keys.map((k, i) => stat(me, k) / full[i]), keys.map((k, i) => stat(avg, k) / full[i]));
  }
  fillTop(el, x.name).catch(() => el.querySelector("[data-top]")?.closest(".card")?.remove());
}

// What was typed into the card below; the page is drawn again whenever more of it arrives
let tried = { name: "", open: false, a: "", p: "", vs: "" };
const GUESS = ["a", "p", "vs"] as const;
/** The TR this player's numbers usually go with, beside the real one; and the same for any numbers typed in. */
function guess(x: Ctx, me: Numbers): string {
  if (!x.l.size) return ""; // the ladder is still on its way
  const got = likelyTr(x.l, me, x.name);
  if (tried.name !== x.name) tried = { name: x.name, open: false, a: me.a.toFixed(1), p: me.p.toFixed(2), vs: me.vs.toFixed(1) };
  const d = got ? Math.round(me.tr) - Math.round(got.tr) : 0;
  return `<section class="card guess"><h2>스탯으로 추정한 TR</h2>
      ${got ? `${guessed(x, got, !me.tr ? "" : Math.abs(d) < 50 ? "실제 TR이랑 거의 같아요" : `실제 TR이 ${num(Math.abs(d))} 더 ${d > 0 ? "높아요" : "낮아요"}`)}
      <p class="note">APM·PPS·VS가 제일 비슷한 유저 200명으로 계산했어요. 이 정도 스탯이면 절반은 ${num(got.low)}~${num(got.high)} TR이에요.</p>` : `<p class="note">${me.a && me.p && me.vs ? "이런 스탯으로 치는 유저가 거의 없어서 추정하기 어려워요." : "아직 APM·PPS·VS 기록이 없어요."}</p>`}
      <details ${tried.open ? "open" : ""}><summary>숫자 넣어서 계산해 보기</summary>
        <form class="try">${GUESS.map((k) => `<label><small>${STATS[k].label}</small><input name="${k}" inputmode="decimal" autocomplete="off" maxlength="6" value="${esc(tried[k])}" /></label>`).join("")}</form><div class="tried" aria-live="polite"></div></details></section>`;
}
function guessed(x: Ctx, { tr }: { tr: number }, text: string): string {
  const rank = Object.entries(x.home?.ranks || {}).filter(([k, v]) => k !== "total" && v.count).sort((a, b) => b[1].tr - a[1].tr).find(([, v]) => v.tr <= tr)?.[0];
  return `<div class="league">${rank ? rankBadge(rank) : ""}<div><b class="tr">≈${num(tr)}</b><i class="unit">TR</i>${text ? `<div class="where">${text}</div>` : ""}</div></div>`;
}
function guessing(el: HTMLElement, x: Ctx) {
  const form = el.querySelector<HTMLFormElement>(".try");
  if (!form) return;
  const out = el.querySelector<HTMLElement>(".tried")!;
  const tell = () => {
    const [a, p, vs] = GUESS.map((k) => Number((tried[k] = form.querySelector<HTMLInputElement>(`[name=${k}]`)!.value).replace(",", ".")));
    const got = likelyTr(x.l, { a, p, vs });
    out.innerHTML = got ? guessed(x, got, `이 스탯이면 절반은 ${num(got.low)}~${num(got.high)}`) : `<p class="note">${a > 0 && p > 0 && vs > 0 ? "이런 스탯으로 치는 유저가 거의 없어서 추정하기 어려워요." : "세 칸을 다 채워 주세요."}</p>`;
  };
  form.addEventListener("input", tell);
  form.addEventListener("submit", (e) => (e.preventDefault(), (document.activeElement as HTMLElement | null)?.blur()));
  const more = form.closest("details")!;
  more.addEventListener("toggle", () => (tried.open = more.open) && tell());
  if (tried.open) tell();
}

/** During the placement games: how far along, and how the numbers compare with everyone's. */
function placing(x: Ctx, g: Profile["league"]): string {
  const { l } = x;
  const n = Math.min(10, g.gp);
  const now: Numbers = { tr: 0, a: g.a || 0, p: g.p || 0, vs: g.vs || 0, gx: 0, gp: g.gp, gw: g.gw };
  const cells = (["a", "p", "vs", "win"] as Stat[]).map((k) => {
    const v = stat(now, k);
    return `<div><small>${STATS[k].label}</small><b>${showStat(k, v)}</b>${among(l, k, k === "win" ? 0 : v, x.name, true)}</div>`;
  });
  return `<section class="card"><h2>테트라 리그 <small>배치 경기</small></h2>
      <div class="placing"><b class="tr">${n}</b><i class="unit">/10</i><div class="ten">${Array.from({ length: 10 }, (_, i) => `<i class="${i < n ? "on" : ""}"></i>`).join("")}</div></div>
      <p class="note">${n < 10 ? `${10 - n}판 더 하면 TR과 랭크가 나와요.` : "TR과 랭크가 곧 나와요."}</p>
      <div class="stats">${cells.join("")}</div></section>${guess(x, now)}`;
}

/** Where the place lies between the worst and the best of this rank, and what the next match can change: counted as TETRA CHANNEL does. */
function nextRank(x: Ctx): string {
  const { me, rank, place, home } = x;
  const e = rankEdges(rank, place, x.missing.has("sum") || x.failed.has("sum") ? undefined : x.p?.league, home?.ranks);
  if (!e || !me) return "";
  const goal = e.up ? home?.ranks[e.up]?.tr : x.l.tr[0]; // of the last with the next rank, or of the first of all
  const gap = goal ? Math.ceil(goal - me.tr) : 0;
  const to = e.up ? e.up.toUpperCase() : "1위";
  const note = e.move < 0 ? `<b class="move down">다음 판 지면 ${e.down.toUpperCase()}로 강등</b>`
    : e.move > 0 ? `<b class="move up">다음 판 이기면 ${e.up.toUpperCase()}로 승급</b>`
    : !e.up && place === 1 ? "지금 1위예요"
    : `${to}까지 ${num(place - e.best + (e.up ? 1 : 0))}계단${gap > 0 ? ` · 약 ${num(gap)} TR` : ""}`;
  const end = (r: string, at: number) => `<span class="edge">${r ? rankBadge(r) : ""}<small>${num(at)}위</small></span>`;
  return `<div class="between ${e.move < 0 ? "falls" : e.move > 0 ? "rises" : ""}" style="--k:${(e.k * 100).toFixed(1)}%">
      ${e.down ? end(e.down, e.worst + 1) : ""}<div class="track"><i></i>${!e.up && place === 1 ? "" : `<b>${num(place)}위</b>`}</div>${end(e.up, e.up ? e.best - 1 : 1)}
    </div><p class="note">${note}</p>`;
}

function versusAverage(me: Numbers, r: { apm: number; pps: number; vs: number; tr: number }): string {
  const avg: Numbers = { tr: 0, a: r.apm, p: r.pps, vs: r.vs, gx: 0, gp: 0, gw: 0 };
  return `<div class="avg">${(["a", "p", "vs", "app", "dss"] as Stat[])
    .map((k) => {
      const [m, o] = [stat(me, k), stat(avg, k)];
      const diff = o ? (m / o - 1) * 100 : 0;
      const w = Math.min(50, Math.abs(diff) * 1.25); // full at 40%
      return `<div><span>${STATS[k].label}</span><b>${showStat(k, m)}</b><div class="mid"><i class="${diff < 0 ? "neg" : ""}" style="width:${w.toFixed(1)}%"></i></div><em class="${Math.abs(diff) < 0.5 ? "" : diff > 0 ? "up" : "down"}">${diff >= 0 ? "+" : "−"}${Math.abs(diff).toFixed(0)}%</em><small>평균 ${showStat(k, o)}</small></div>`;
    })
    .join("")}</div>`;
}

const RANGES: [number, string][] = [[30, "30일"], [90, "90일"], [365, "1년"], [0, "전체"]];
const ranges = (now: number) => `<div class="seg small">${RANGES.map(([n, t]) => `<button data-n="${n}" class="${n === now ? "on" : ""}" aria-pressed="${n === now}">${t}</button>`).join("")}</div>`;
const pickRange = (el: HTMLElement, f: (days: number) => void) =>
  el.querySelectorAll<HTMLElement>("[data-n]").forEach((b) => b.addEventListener("click", () => f(Number(b.dataset.n))));
/** The names of before, the last one first; many are folded. */
function aka(old: string[]): string {
  const all = old.map(esc).reverse();
  const some = all.length > 4 ? 3 : all.length;
  const text = `예전 닉네임 <b>${all.slice(0, some).join(", ")}</b>`;
  return some === all.length ? `<p class="aka">${text}</p>` : `<details class="aka"><summary><span>${text} 외 ${all.length - some}개</span></summary><b>${all.slice(some).join(", ")}</b></details>`;
}

/** The graph of season 1: another TR than today's, so never in one line with it. */
async function season1(el: HTMLElement, x: Ctx, k: Stat, here: () => boolean, again: () => void) {
  const plot = el.querySelector<HTMLElement>(".plot")!;
  const note = el.querySelector<HTMLElement>(".note")!;
  plot.innerHTML = `<div class="skel" style="padding:0"><i style="height:155px"></i></div>`;
  note.textContent = "시즌 1 기록을 받는 중이에요. 처음엔 10~30초 걸려요";
  const days = await loadOldDays(x.p!.id).catch(() => null);
  if (!here()) return;
  if (!days) {
    plot.innerHTML = `<p class="note pad">시즌 1 기록을 받지 못했어요.</p>`;
    note.innerHTML = `<button class="renew">다시 시도</button>`;
    return note.querySelector("button")!.addEventListener("click", again);
  }
  const s = STATS[k];
  const points = days.map(([d, tr, row]): [number, number] => [d, k === "tr" ? tr : (["gl", "rd", "gx"].includes(k) ? row[1] : row[4] && row[5]) ? stat(dayNumbers(row), k) : NaN]);
  // Nobody's days were kept from July 2022 to July 2023: no line across them
  const hole = Date.UTC(2022, 6, 1) / 86400000;
  const after = points.findIndex(([d]) => d >= hole);
  if (after > 0) points.splice(after, 0, [hole, NaN]);
  const until = new Date((days.at(-1)?.[0] ?? 0) * 86400000);
  if (points.filter(([, v]) => !Number.isNaN(v)).length < 2) plot.innerHTML = `<p class="note pad">시즌 1의 날짜별 기록은 남아 있지 않아요.</p>`;
  else lineChart(plot, { title: `시즌 1 ${s.label}`, sub: `${until.getUTCFullYear()}년 ${until.getUTCMonth() + 1}월까지`, points, when: (d) => day(d * 86400000), fmt: (v) => `${num(v, digits(k, v))}${s.unit ?? ""}`, tick: (v) => (Math.abs(v) >= 1000 ? num(v) : String(Number(v.toFixed(3)))) });
  note.innerHTML = `${k === "tr" ? "지금 TR과는 계산이 달라요. " : ""}2022년 7월~2023년 7월은 원래 자료가 비어 있어요 · 자료 <a href="https://ts.dan63.by" target="_blank" rel="noopener noreferrer">p1nkl0bst3r, Tetra Stats</a>`;
}

/** What the graph can show; the rest is behind the last button. */
const FLOWS: ["place" | "top" | Stat, string][] = [["tr", "TR"], ["place", "등수"], ["top", "상위 %"], ["vs", "VS"], ["a", "APM"], ["p", "PPS"], ["app", "APP"], ["gl", "Glicko"]];
const MORE_FLOWS = STAT_GROUPS.map(([name, keys]): [string, Stat[]] => [name, keys.filter((k) => !["win", "lv", "ar", "gp"].includes(k) && !FLOWS.some(([f]) => f === k))]).filter(([, keys]) => keys.length);
function trChart(el: HTMLElement, x: Ctx) {
  const old = past(x);
  // Room for the graph, so that nothing below it moves when it comes
  if (!old && x.missing.has("flow")) return void (el.innerHTML = `<div class="skel" style="padding:0"><i style="height:${lastChoice("flowOf", "tr") === "tr" ? 261 : 280}px"></i></div>`);
  if (!old && x.failed.has("flow")) return failure(el, x.again, "그래프를 불러오지 못했어요");
  const flow = x.p?.flow || [];
  if (!old && flow.length < 2) return void (el.innerHTML = `<h2>TR 변화</h2><p class="note">아직 그래프가 없어요.</p>`);
  const range = choice(x.page, "range", 90);
  const kind = choice<"place" | "top" | Stat>(x.page, "flowOf", "tr");
  const at = new Map<number, DayRow>();
  recentDays(x.p?.recent || [], at); // the matches in the list bring theirs with them
  let along = 0; // how far the choices were pushed aside
  let turn = 0; // of the drawings; an older one asks for nothing more
  const draw = () => {
    const mine = ++turn;
    const last = flow.at(-1)?.[0] ?? 0;
    let pts = range.v ? flow.filter(([d]) => d >= last - range.v) : flow;
    if (pts.length < 2) pts = flow.slice(-2);
    const of = old && (kind.v === "place" || kind.v === "top") ? "tr" : kind.v; // no places were kept of season 1's days
    const more = !FLOWS.some(([k]) => k === of);
    el.innerHTML = `<div class="chips scroll flows">${FLOWS.filter(([k]) => !old || (k !== "place" && k !== "top")).map(([k, t]) => `<button data-of="${k}" class="${k === of ? "on" : ""}" aria-pressed="${k === of}">${t}</button>`).join("")}<label class="${more ? "on" : ""}">${more ? STATS[of as Stat].label : "더보기"} ▾<select aria-label="다른 스탯">${more ? "" : `<option value="" selected hidden></option>`}${MORE_FLOWS.map(([name, keys]) => `<optgroup label="${name}">${keys.map((k) => `<option value="${k}" ${k === of ? "selected" : ""}>${STATS[k].label} · ${STATS[k].hint}</option>`).join("")}</optgroup>`).join("")}</select></label></div>
      <div class="plot"></div>${old ? "" : ranges(range.v)}<p class="note" role="status" ${of === "tr" && !old ? "hidden" : ""}>&nbsp;</p>`;
    el.querySelectorAll<HTMLElement>("[data-of]").forEach((b) => b.addEventListener("click", () => ((kind.v = b.dataset.of as typeof kind.v), draw())));
    const chips = el.querySelector<HTMLElement>(".flows")!;
    const on = chips.querySelector<HTMLElement>(".on")!;
    const [from, to] = [on.offsetLeft - chips.offsetLeft - 40, on.offsetLeft - chips.offsetLeft + on.offsetWidth + 40 - chips.clientWidth];
    chips.scrollLeft = Math.min(Math.max(along, to), from);
    chips.addEventListener("scroll", () => (along = chips.scrollLeft), { passive: true });
    chips.querySelector("select")!.addEventListener("change", (e) => ((kind.v = (e.target as HTMLSelectElement).value as Stat), draw()));
    pickRange(el, (n) => ((range.v = n), draw()));
    const plot = el.querySelector<HTMLElement>(".plot")!;
    const when = (d: number) => day(d * 86400000);
    if (old) return void season1(el, x, of as Stat, () => mine === turn && el.isConnected && x.page.alive(), draw);
    if (kind.v === "tr") return lineChart(plot, { title: "TR 변화", sub: "하루 마지막 경기 기준", points: pts, fmt: (v) => num(v), when });

    const note = el.querySelector<HTMLElement>(".note")!;
    const days = pts.map(([d]) => d);
    const ranked = kind.v === "place" || kind.v === "top";
    const slow = ["gl", "rd", "gx"].includes(kind.v); // of the rating, not of how it was played
    const size = x.l.size || 1;
    const value = (row: DayRow) => {
      if (kind.v === "place") return row[0] || NaN;
      if (kind.v === "top") return row[0] ? (row[0] / size) * 100 : NaN;
      return row[slow ? 1 : 4] ? stat(dayNumbers(row), kind.v as Stat) : NaN;
    };
    const line = (busy: boolean, lost = false) => {
      const points = days.filter((d) => at.has(d)).map((d): [number, number] => [d, value(at.get(d)!)]);
      const some = points.filter((p) => !Number.isNaN(p[1])).length;
      if (some > 1) {
        const percent = (v: number) => `${Number(v.toPrecision(2))}%`;
        const s = STATS[kind.v as Stat];
        lineChart(plot, {
          when, points,
          ...(kind.v === "place" ? { log: true, invert: true, whole: true, title: "등수 변화", sub: "그때의 공식 순위", fmt: (v: number) => `${num(v)}위`, tick: (v: number) => num(v) }
            : kind.v === "top" ? { log: true, invert: true, title: "상위 % 변화", sub: "지금 인원 기준", fmt: (v: number) => `≈${percent(v)}`, tick: percent }
            : { title: `${s.label} 변화`, sub: slow ? "하루 마지막 경기 기준" : "최근 10경기 평균", fmt: (v: number) => `${num(v, digits(kind.v as Stat, v))}${s.unit ?? ""}`, tick: (v: number) => (Math.abs(v) >= 1000 ? num(v) : String(Number(v.toFixed(3)))) })
        });
      } else plot.innerHTML = busy ? `<div class="skel" style="padding:0"><i style="height:155px"></i></div>` : `<p class="note pad">${lost ? "" : ranked ? "이 기간에는 공식 순위가 없어요." : "이 기간에는 기록이 없어요."}</p>`;
      note.innerHTML = lost ? `옛 경기를 다 받지 못했어요 <button class="renew">다시 시도</button>`
        : busy ? "옛 경기를 받는 중이에요. 받을수록 촘촘해져요"
        : !hasLive() && !at.has(days[0]) ? "최근 경기만 보여요. 앱에서는 옛날 것까지 나와요"
        : kind.v === "top" ? `그때 순위를 지금 순위에 있는 ${num(size)}명으로 나눈 값이에요`
        : ranked && some && some < points.length ? "빈 구간은 랭크가 ?라서 공식 순위가 없던 때예요"
        : !ranked && STATS[kind.v as Stat].hint ? STATS[kind.v as Stat].hint : "&nbsp;";
      note.querySelector("button")?.addEventListener("click", draw);
    };
    line(true);
    let asked = -1;
    let held = false; // a finger is on it: the line must not change under it
    plot.addEventListener("pointerdown", () => (held = true));
    for (const end of ["pointerup", "pointerleave", "pointercancel"]) plot.addEventListener(end, () => (held = false));
    const here = () => mine === turn && el.isConnected && x.page.alive();
    void loadDays(x.p!.id, x.p!.u, days, (x.p!.league.gp * days.length) / flow.length, at, () => {
      if (!here()) return false;
      plot.classList.toggle("still", asked > 0); // it grows without starting over
      if (++asked === 0 || !held) line(true);
      return true;
    }).then(() => here() && line(false), () => here() && line(false, true));
  };
  draw();
}

function modeCard(m: RecordMode, x: Ctx): string {
  const d = x.p!.modes[m];
  const r = d?.cur || d?.best;
  if (!d || !r) return `<section class="card mode ${m === "40l" ? "sprint-mode" : m}"><h2>${MODE_NAME[m]} <small>기록 없음</small></h2></section>`;
  const week = m.startsWith("zenith");
  return runCard(m, r, week ? (d.cur ? "이번 주" : "역대 최고") : "", d.cur ? d.rank : d.best!.rank, d.cur ? d.local : -1, x, !d.cur, true)
    .replace("<!--best-->", week && d.cur && d.best ? ` · 역대 최고 ${result(m, d.best.v)}` : "");
}

const LOST = 58; // points taken away again: nothing to be proud of
function bestAch(p: Profile): string {
  const top = p.ach.filter((a) => a[3] >= 0 && a[4] > 100 && a[5] > 0 && a[0] !== LOST).sort((a, b) => a[3] / a[4] - b[3] / b[4]).slice(0, 4);
  if (!top.length) return "";
  return `<section class="card"><h2>제일 잘한 업적</h2><div class="ach-top" data-top='${esc(JSON.stringify(top))}'>${top.map(() => `<p class="note">…</p>`).join("")}</div></section>`;
}
/** Achievement names live in their own file; fill them in once it is here. */
async function fillTop(el: HTMLElement, name: string) {
  const box = el.querySelector<HTMLElement>("[data-top]");
  if (!box) return;
  const metas = new Map((await loadAch()).list.map((m) => [m.k, m]));
  const top: Profile["ach"] = JSON.parse(box.dataset.top!);
  box.removeAttribute("data-top");
  box.innerHTML = top.map((a) => achRow(metas.get(a[0]), a, name)).join("");
}

function achRow(m: AchMeta | undefined, [k, v, a, pos, total, rank]: Profile["ach"][number], who: string): string {
  if (!m) return "";
  const [cls, name] = MEDALS[rank] || MEDALS[0];
  return `<a class="ach" href="#/ach/${k}?u=${encodeURIComponent(who)}"><i class="medal ${cls}" title="${name}"></i><span><b>${esc(m.name)}${placeMark(m, pos)}</b><small>${esc(achText(m))}</small></span>
    <span class="val"><b>${achValue(m, v, a)}</b>${pos >= 0 && total ? `<small>${pos >= 100 ? `${num(pos + 1)}위 · ${topText(((pos + 1) / total) * 100)}` : `${pos ? `${num(pos + 1)}위` : firstText(m)} / ${short(total)}명`}</small>` : ""}</span></a>`;
}

// ---------------------------------------------------------------- matches

const OLDER = "ttr_ch_older";
interface Older {
  id: string;
  list: Match[]; // everything seen so far, newest first
  end: boolean;
}
/** Kept until the app is closed, for coming back from a match or from the viewer. */
function older(p: Profile): Older {
  let o: Older | null = null;
  try {
    o = JSON.parse(sessionStorage.getItem(OLDER) || "null");
  } catch {
    // private mode
  }
  const last = p.recent[p.recent.length - 1].t;
  // Matches played since must reach down to those kept, or there would be a hole between them
  if (o?.id !== p.id || o.list[0].t < last) return { id: p.id, list: p.recent.slice(), end: p.recent.length < 20 }; // 25 are asked for
  return { ...o, list: [...p.recent, ...o.list.filter((m) => m.t < last)] };
}

/** The matches, and older ones as the end of the list comes near, as far back as TETR.IO has them. */
function allMatches(box: HTMLElement, x: Ctx) {
  const p = x.p!;
  const o = older(p);
  const rows = (l: Match[]) => l.map((m) => matchRow(m, p, x.name)).join("");
  box.innerHTML = `${rows(o.list)}<li class="end"></li>`;
  // Drawn before the ladder was there: it knows who has another name now
  const settle = (f: Field) => {
    box.querySelectorAll<HTMLElement>("[data-foe]").forEach((b) => (b.textContent = nameNow(b.dataset.foe, b.textContent!)));
    box.querySelectorAll<HTMLElement>("[data-no]").forEach((b) => {
      const i = rowOf(f, b.dataset.no || undefined, b.dataset.of!);
      const place = i >= 0 && f.r[i] !== "z" ? f.place[i] : 0;
      if (place > 0 && place <= 100) Object.assign(b, { textContent: `#${place}`, className: `no ${tier(place)}`, title: `지금 세계 ${place}위` });
      b.removeAttribute("data-no");
    });
  };
  const settled = () => void loadField().then(settle, () => {});
  settled();
  const end = box.lastElementChild as HTMLElement;
  const say = document.createElement("p");
  say.className = "note first-note";
  box.after(say);
  const done = () => {
    seen.disconnect();
    say.textContent = o.end ? `여기가 처음이에요 · 모두 ${num(o.list.length)}경기` : "더 오래된 경기는 앱에서 볼 수 있어요";
  };
  let busy = false;
  const more = async () => {
    if (busy) return;
    busy = true;
    say.textContent = "더 받는 중…";
    try {
      const got = await olderMatches(p.id, Date.parse(o.list[o.list.length - 1].t));
      o.list.push(...got.list);
      o.end = got.end || !got.list.length;
      try {
        sessionStorage.setItem(OLDER, JSON.stringify({ ...o, list: o.list.slice(0, 1000), end: o.end && o.list.length <= 1000 }));
      } catch {
        // full: they are asked for again
      }
      if (!box.isConnected) return;
      end.insertAdjacentHTML("beforebegin", rows(got.list));
      settled();
      if (o.end) return done();
      say.textContent = "";
      // Still near the end: the observer only tells of a change
      seen.unobserve(end);
      seen.observe(end);
    } catch {
      say.innerHTML = `더 받지 못했어요 <button class="renew">다시 시도</button>`;
      say.querySelector("button")!.addEventListener("click", () => void more());
    } finally {
      busy = false;
    }
  };
  const seen = new IntersectionObserver((e) => e.some((i) => i.isIntersecting) && box.isConnected && !say.querySelector("button") && void more(), { rootMargin: "1500px" });
  if (o.end || !hasLive()) done();
  else seen.observe(end);
}

async function games(el: HTMLElement, x: Ctx) {
  const list = x.p!.recent;
  const done = list.filter((m) => outcome(m) !== "none");
  const wins = (m: Match) => outcome(m) === "win";
  const won = done.filter(wins).length;
  let streak = 0;
  for (const m of done) {
    const w = wins(m);
    if (streak === 0) streak = w ? 1 : -1;
    else if (w === streak > 0) streak += w ? 1 : -1;
    else break;
  }
  const foes = new Map<string, [number, number]>();
  for (const m of done) {
    const foe = nameNow(m.oi, m.o);
    const f = foes.get(foe) || [0, 0];
    f[wins(m) ? 0 : 1]++;
    foes.set(foe, f);
  }
  const often = [...foes].filter(([, [a, b]]) => a + b > 1).sort((a, b) => b[1][0] + b[1][1] - a[1][0] - a[1][1]).slice(0, 4);
  const sums = `${list.length ? `<section class="card"><h2>최근 ${list.length}경기</h2>
      <div class="stats three"><div><small>전적</small><b>${record(won, done.length - won)}</b>${done.length ? `<em>승률 ${Math.round((won / done.length) * 100)}%</em>` : ""}</div><div><small>흐름</small><b>${!streak ? "—" : `${Math.abs(streak)}${Math.abs(streak) > 1 ? "연" : ""}${streak > 0 ? "승" : "패"}`}</b></div><div><small>라운드</small><b>${list.reduce((s, m) => s + m.me[0], 0)} : ${list.reduce((s, m) => s + m.op[0], 0)}</b></div></div>
      <div class="form">${done.slice().reverse().map((m) => `<i class="${wins(m) ? "w" : "l"}" title="${esc(nameNow(m.oi, m.o))} ${m.me[0]}-${m.op[0]}"></i>`).join("")}</div>${done.length > 1 ? `<div class="ends"><span>예전</span><span>최근</span></div>` : ""}
      ${often.length ? `<p class="note">자주 만난 상대: ${often.map(([n, [a, b]]) => `<a href="#/u/${encodeURIComponent(n)}">${esc(n)}</a> ${a}승 ${b}패`).join(" · ")}</p>` : ""}${againstBetter(done)}</section>` : ""}<div class="kept"></div>`;
  // The list comes last on a phone: its end is far away
  const all = `<p class="note legend-line"><i class="lit">밝은 줄</i>이 ${esc(x.name)}</p>
      <div class="match pair pair-heads"><div><i class="wl">결과</i><span class="who"><b>유저</b><b>랭크</b><b>TR</b><b>변동</b><b>라운드</b><b>APM</b><b>PPS</b><b>VS</b><b>APP</b></span><span class="play"></span></div></div>
      <ol class="rows matches"></ol>`;
  el.innerHTML = list.length ? two(all, sums, sums + all, "list") : `${sums}<p class="note pad">최근 리그 경기가 없어요.</p>`;
  if (list.length) allMatches(el.querySelector(".matches")!, x);
  const kept = (await loadArchive())?.replays.filter((r) => r.p === x.p!.id) || [];
  const box = el.querySelector<HTMLElement>(".kept");
  if (!box || !kept.length) return;
  const known = new Set(list.map((m) => m.r));
  const league = kept.filter((r) => r.m === "league" && !known.has(r.id));
  const solo = kept.filter((r) => r.m === "40l");
  if (!league.length && !solo.length) return;
  box.innerHTML = `<details class="card"><summary><span>보관해 둔 리플레이 ${Math.min(60, league.length + solo.length)}개</span></summary><p class="note">만료돼도 안 지워져요</p><ol class="rows matches">${[...league, ...solo]
    .slice(0, 60)
    .map((r) => {
      const win = (r.w ?? 0) > (r.l ?? 0);
      return r.m === "league"
        ? `<li class="match"><a href="${esc(replayLink(r.m, r.id)!.href)}"><i class="wl ${win ? "w" : "l"}">${win ? "승리" : "패배"}</i><span class="who"><b>${esc(r.opp || "?")}</b><small>${day(r.ts)} · ${num(r.apm || 0)} APM · ${(r.pps || 0).toFixed(2)} PPS</small></span><span class="val"><b>${r.w} : ${r.l}</b></span><span class="play">▶</span></a></li>`
        : `<li class="match"><a href="${esc(replayLink(r.m, r.id)!.href)}"><i class="wl">40L</i><span class="who"><b>${(r.sec || 0).toFixed(3)}초</b><small>${day(r.ts)} · ${(r.pps || 0).toFixed(2)} PPS</small></span><span class="play">▶</span></a></li>`;
    })
    .join("")}</ol>`;
}

/** How they do against players above and below them, once enough matches say so. */
function againstBetter(done: Match[]): string {
  const with2 = done.filter((m) => m.ot && m.tr?.[0] != null);
  if (with2.length < 5) return "";
  const score = (l: Match[]) => `${l.filter((m) => outcome(m) === "win").length}승 ${l.filter((m) => outcome(m) === "loss").length}패`;
  const [above, below] = [with2.filter((m) => m.ot![0] > m.tr![0]!), with2.filter((m) => m.ot![0] <= m.tr![0]!)];
  return `<p class="note">${[above.length ? `TR이 더 높은 상대 ${score(above)}` : "", below.length ? `더 낮은 상대 ${score(below)}` : ""].filter(Boolean).join(" · ")}</p>`;
}

function matchRow(m: Match, p: Profile, name: string): string {
  const how = outcome(m);
  const foe = nameNow(m.oi, m.o);
  const l = replayLink("league", m.r);
  // Both as they stood after the match; what was collected long ago knows the other one's from before it
  const after = [0, 1].map((k) => m.x?.l[k]?.at(-1));
  const change = (k: number) => {
    const [was, now] = [m.x?.l[k]?.[0]?.[0], after[k]?.[0]];
    const d = how !== "none" && was != null && now != null && was > 0 && now > 0 ? now - was : k ? 0 : how !== "none" && m.tr?.[0] != null && m.tr[1] != null ? m.tr[1] - m.tr[0] : 0;
    return Math.abs(d) < 0.05 ? "<i></i>" : `<i class="${d > 0 ? "up" : "down"}">${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(Math.abs(d) < 99.95 ? 1 : 0)}</i>`;
  };
  const side = (k: 0 | 1, who: string, wins: number, other: number) => {
    const tr = after[k]?.[0] || (k ? m.ot?.[0] : m.tr?.[1]) || 0;
    const rank = after[k]?.[1] || (k ? m.ot?.[1] : "") || "";
    // The place they had then; matches from before those were kept get today's, once the ladder is there
    const place = after[k]?.[2] ?? 0;
    const no = after[k] ? (place > 0 && place <= 100 ? `<i class="no ${tier(place)}" title="경기 때 세계 ${place}위">#${place}</i>` : "") : `<i class="no" data-no="${esc(k ? m.oi || "" : p.id)}" data-of="${esc(who)}"></i>`;
    return `<span class="side"><span class="nm"><b ${k && m.oi ? `data-foe="${esc(m.oi)}"` : ""}>${esc(who)}</b>${no}</span>${tr > 0 && rank ? rankBadge(rank) : "<i></i>"}<em>${tr > 0 ? num(tr) : ""}</em>${change(k)}<strong class="${wins < other ? "less" : ""}">${wins}</strong></span>`;
  };
  const show = [(v: number) => num(v), (v: number) => v.toFixed(2), (v: number) => num(v), (v: number) => v.toFixed(3)];
  const four = ([, a, p, vs]: Match["me"]) => [a, p, vs, p ? a / p / 60 : 0]; // the last one: attack per piece
  const [mine, theirs] = [four(m.me), four(m.op)];
  const line = (a: number[], b: number[]) => show.map((f, i) => `<b class="${a[i] > b[i] ? "more" : ""}">${f(a[i])}</b>`).join("");
  // Someone left: the end was not played out
  const dq = m.res.startsWith("dq") && how !== "none";
  const inner = `<i class="wl ${{ win: "w", loss: "l", none: "" }[how]} ${dq ? "dq" : ""}">${dq ? "<small>몰수</small>" : ""}${{ win: "승리", loss: "패배", none: "무효" }[how]}<small ${exact(m.t)}>${ago(m.t).replace(/^20(?=\d\d\.)/, "")}</small></i><span class="who">${side(0, name, m.me[0], m.op[0])}${side(1, foe, m.op[0], m.me[0])}
    ${dq && !m.me[1] && !m.op[1] ? `<small>${how === "win" ? "상대가" : "먼저"} 나가서 끝난 경기</small>` : `<small class="duo"><i>APM</i><i>PPS</i><i>VS</i><i>APP</i>${line(mine, theirs)}${line(theirs, mine)}</small>`}</span><span class="play ${l ? "" : "off"}">${l ? "▶" : "만료"}</span>`;
  // How it went is known even once the replay is gone
  const href = l && !l.href.startsWith("#") ? l.href : matchHref(m, { id: p.id, name, c: p.c, av: p.av });
  return `<li class="match pair"><a href="${esc(href)}" aria-label="${esc(`${name} 대 ${foe} 경기${l ? "" : ", 리플레이는 만료됨"}`)}">${inner}</a></li>`;
}

// ---------------------------------------------------------------- records

const MODES40: RecordMode[] = ["blitz", "zenith", "zenithex"];
function records(el: HTMLElement, x: Ctx) {
  const p = x.p!;
  const cards = (modes: RecordMode[]) => modes.flatMap((m) => {
    const d = p.modes[m];
    if (!d) return [];
    const out: string[] = [];
    const week = m.startsWith("zenith");
    if (d.cur) out.push(runCard(m, d.cur, week ? "이번 주" : "최고 기록", d.rank, d.local, x));
    if (d.best) out.push(runCard(m, d.best, "역대 최고", d.best.rank, -1, x, true));
    return out;
  }).join("");
  const [sprint, rest] = [cards(["40l"]), cards(MODES40)];
  const zen = `${p.zen ? `<section class="card"><h2>젠</h2><div class="stats three"><div><small>레벨</small><b>${num(p.zen.level)}</b></div><div><small>점수</small><b>${short(p.zen.score)}</b></div></div></section>` : ""}`;
  const solo = `${sprint}<div class="sprint"></div>`;
  el.innerHTML = sprint || rest ? two(sprint && solo, rest && rest + zen, solo + rest + zen) : `${solo}<p class="note pad">솔로 기록이 없어요.</p>${zen}`;
  const box = el.querySelector<HTMLElement>(".sprint")!;
  usually(box, x);
  if (p.pbs.length >= 2) {
    const pb = box.appendChild(Object.assign(document.createElement("section"), { className: "card", innerHTML: `<div></div>` }));
    lineChart(pb.firstElementChild as HTMLElement, { title: "40라인 기록 단축", sub: "신기록만", points: p.pbs, invert: true, step: true, fmt: (v) => duration(v), tick: (v) => duration(v, 0), when: (d) => day(d * 86400000) });
  }
  if (sprint) void lately(box, x);
}

/** Every 40L run, not only the records: how fast they are when it goes well, and where that is going. */
function usually(box: HTMLElement, x: Ctx) {
  const u = usual(x.p!.runs);
  if (!u) return;
  const runs = x.p!.runs!;
  const el = box.appendChild(Object.assign(document.createElement("section"), { className: "card" }));
  const range = choice(x.page, "runs", 90);
  const draw = () => {
    const from = range.v ? Date.now() - range.v * 86400000 : 0;
    const start = Math.min(runs.length - 5, Math.max(0, runs.findIndex((r) => r[0] >= from)));
    const dots = runs.slice(runs.some((r) => r[0] >= from) ? start : -5);
    const first = runs.length - dots.length;
    const line = dots.map(([t], i): [number, number] => [t, form(runs.slice(Math.max(0, first + i + 1 - LAST), first + i + 1).map((r) => r[1]))]);
    const middle = dots.map((d) => d[1]).sort((a, b) => a - b)[dots.length >> 1];
    const n = Math.min(LAST, runs.length);
    el.innerHTML = `<h2>40라인 실력</h2><div class="stats three"><div><small>최근 ${n}판 상위 10%</small><b>${duration(u.top)}</b></div><div><small>최근 ${n}판 최고</small><b>${duration(u.best)}</b></div>${u.today ? `<div><small>오늘 ${u.today.n}판 최고</small><b>${duration(u.today.best)}</b></div>` : ""}</div>
      <div class="plot"></div>${ranges(range.v)}`;
    lineChart(el.querySelector(".plot")!, { title: "추세", sub: "선은 상위 10%, 점은 한 판", points: line, dots, most: middle * 1.6, invert: true, fmt: (v) => duration(v), tick: (v) => duration(v, 0), when: (t) => day(t) });
    pickRange(el, (n) => ((range.v = n), draw()));
  };
  draw();
}

const FIRST = 8;
/** The newest 40L runs with their replays, asked for when the tab is opened. */
async function lately(box: HTMLElement, x: Ctx) {
  const runs = await loadRuns(x.p!.id).catch(() => null);
  if (!runs?.length || !box.isConnected) return;
  const best = Math.min(...runs.map((r) => r.v));
  const line = (r: Run) => {
    const inner = `<span class="who"><b class="${r.v === best ? "top-run" : ""}">${duration(r.v)}초</b><small ${exact(r.t)}>${ago(r.t)} · ${r.p.toFixed(2)} PPS · 피네스 ${r.f}%</small></span><span class="play ${r.r ? "" : "off"}">${r.r ? "▶" : "만료"}</span>`;
    const l = replayLink("40l", r.r);
    return `<li class="match">${l ? `<a href="${l.href}" aria-label="${duration(r.v)}초 리플레이">${inner}</a>` : `<div>${inner}</div>`}</li>`;
  };
  box.insertAdjacentHTML("beforeend", `<h2 class="head">최근 40라인</h2><ol class="rows matches">${runs.slice(0, FIRST).map(line).join("")}</ol>${runs.length > FIRST ? `<button class="btn more">더 보기</button>` : ""}`);
  box.querySelector(".more")?.addEventListener("click", (e) => {
    (e.currentTarget as HTMLElement).remove();
    box.querySelector(".matches")!.insertAdjacentHTML("beforeend", runs.slice(FIRST).map(line).join(""));
  });
}

/** The place in the world, the one at home and the share, side by side as on TETRA CHANNEL: what is within the first hundred shines. */
function spots(rank: number, local: number, c: string, share: number, world = "세계"): string {
  const lit = (place: number) => tier(place) && `lit ${tier(place)}`;
  const cells = [
    rank > 0 ? `<div class="world ${lit(rank)}"><small>${world}</small><b>${num(rank)}위</b></div>` : "",
    local > 0 ? `<div class="home ${lit(local)}"><small>${flag(c)}${esc(countryName(c))}</small><b>${num(local)}위</b></div>` : "",
    share ? `<div><small>상위</small><b>${topText(share).slice(3)}</b></div>` : ""
  ].join("");
  const tight = `${rank > 0 ? num(rank) : ""}${local > 0 ? num(local) : ""}${share ? topText(share).slice(3) : ""}`.length > 15; // places in the hundred thousands
  return cells && `<div class="spots ${tight ? "tight" : ""}">${cells}</div>`;
}

/** One record, as large as TETRA CHANNEL shows it: the places and the share right below. `brief` is for the summary. */
function runCard(m: RecordMode, r: Run, label: string, rank: number, local: number, x: Ctx, thatWeek = false, brief = false): string {
  const [pps, right, kpp] = [["PPS", r.p.toFixed(2)], ["피네스", `${r.f}%`], ["KPP", r.k.toFixed(2)]];
  const keys = [kpp, ["KPS", (r.p * r.k).toFixed(1)], right, ["피네스 실수", r.ff == null ? "-" : num(r.ff)]];
  const cells: string[][] =
    m === "40l" ? (brief ? [pps, ["블록", `${r.n}`], kpp, right] : [pps, ["블록", `${r.n}`], ...keys])
    : m === "blitz" ? (brief ? [pps, ["쿼드", `${r.q}`], ["T스핀", `${r.ts}`], right] : [pps, ["쿼드", `${r.q}`], ["T스핀", `${r.ts}`], ["줄", `${r.l}`], ...keys])
    : [["APM", num(r.a || 0, 1)], pps, ["VS", num(r.vs || 0, 1)], ["KO", `${r.ko}`], ["층", `F${r.fl}`], ["시간", minutes(r.d || 0)], ["최대 B2B", `${r.b}`], ["최고 등반 속도", `${(r.sp || 0).toFixed(1)}`]];
  const splits = brief ? [] : (r.x || []).filter(Boolean);
  const share = thatWeek ? 0 : recordShare(m, rank, x.p!.at, x.home?.totals?.[m]);
  return `<section class="card run ${m === "40l" ? "sprint-mode" : m}"><h2>${MODE_NAME[m]} ${label ? `<small>${label}</small>` : ""}${playButton(m, r.r)}</h2>
    <b class="big">${bigResult(m, r.v)}</b>${r.m?.length ? `<div class="mods">${mods(r.m)}</div>` : ""}
    <p class="note">${day(r.t)}${r.r ? "" : " · 리플레이 만료"}<!--best--></p>
    ${spots(rank, local, x.p!.c, share, thatWeek ? "그 주 세계" : "세계")}
    ${share ? `<i class="reach ${tier(rank)}"><i style="width:${Math.max(2, 100 - share).toFixed(1)}%"></i></i>` : ""}
    <div class="stats ${m === "40l" && !brief ? "six" : ""}">${(brief ? cells.slice(0, 4) : cells).map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join("")}</div>
    ${splits.length ? `<details><summary>층별 시간</summary><div class="splits">${splits.map((t, i) => `<span>F${i + 2}<b>${minutes(t)}</b><small>+${minutes(t - (splits[i - 1] || 0))}</small></span>`).join("")}</div></details>` : ""}</section>`;
}

// ---------------------------------------------------------------- achievements

async function achievements(el: HTMLElement, x: Ctx) {
  const p = x.p!;
  const show = choice<"all" | "top" | "first">(x.page, "achOf", "all");
  el.innerHTML = skeleton(5);
  const bars = el.firstElementChild!;
  const metas = new Map((await loadAch()).list.map((m) => [m.k, m]));
  if (bars.parentElement !== el) return; // another tab by now
  const count = (r: number) => p.ach.filter((a) => a[5] === r).length;
  const firsts = p.ach.filter((a) => a[5] > 0 && a[3] === 0 && metas.has(a[0])).length;
  const draw = () => {
    const now = show.v === "first" && !firsts ? "all" : show.v; // chosen on the page of someone who has some
    const mine = p.ach.filter((a) => a[5] > 0 && (now === "all" || (now === "first" ? a[3] === 0 : placeMark(metas.get(a[0]), a[3]))));
    el.innerHTML = `<section class="card"><h2>업적 점수 ${num(p.ar)}</h2><div class="medals">${[5, 4, 3, 2, 1, 100].map((r) => `<span><i class="medal ${MEDALS[r][0]}"></i>${MEDALS[r][1]} <b>${count(r)}</b></span>`).join("")}${firsts ? `<span class="firsts"><i class="pl pl1 first">1위</i> 세계 1위 업적 <b>${firsts}</b></span>` : ""}</div></section>
      <div class="bar"><div class="seg">${[["all", "전부"], ["top", "100위 안"], ...(firsts ? [["first", "1위"]] : [])].map(([k, t]) => `<button data-b="${k}" class="${k === now ? "on" : ""}" aria-pressed="${k === now}">${t}</button>`).join("")}</div><small>${mine.length}개</small></div>
      ${CATEGORIES.map(([c, title]) => {
        const rows = mine.filter((a) => metas.get(a[0])?.category === c).sort((a, b) => metas.get(a[0])!.o - metas.get(b[0])!.o);
        return rows.length ? `<h2 class="head">${title}</h2><div class="ach-list">${rows.map((a) => achRow(metas.get(a[0]), a, x.name)).join("")}</div>` : "";
      }).join("")}`;
    el.querySelectorAll<HTMLElement>("[data-b]").forEach((b) =>
      b.addEventListener("click", () => {
        show.v = b.dataset.b as typeof show.v;
        draw();
      })
    );
  };
  draw();
}

// ---------------------------------------------------------------- about

function info(el: HTMLElement, x: Ctx) {
  const p = x.p!;
  const facts: [string, string][] = [
    ["가입", p.ts ? `${day(p.ts)} (${Math.floor((Date.now() - Date.parse(p.ts)) / 86400000).toLocaleString()}일째)` : "아주 초기 (기록 전)"],
    ["경험치", `${num(Math.floor(p.xp))} XP`],
    ["온라인", p.gp >= 0 ? `${num(p.gp)}판${p.gw >= 0 ? `, ${num(p.gw)}승` : ""}` : p.gw >= 0 ? `${num(p.gw)}승 (판수 비공개)` : "비공개"],
    ["플레이 시간", p.gt >= 0 ? `${num(Math.round(p.gt / 3600))}시간` : "비공개"],
    ["친구로 등록한 사람", `${num(p.friends)}명`],
  ];
  const badges = p.badges.map((b) => `<li><img src="https://tetr.io/res/badges/${esc(b.id)}.png" alt="" loading="lazy" data-pic /><span>${esc(b.label)}${b.ts ? `<small>${day(b.ts)}</small>` : ""}</span></li>`);
  const first = badges.length > 8 ? 6 : badges.length;
  const news = p.news.filter((n) => n[0] !== "badge" || !p.badges.some((b) => b.label === n[2]?.label)); // those are listed above
  el.innerHTML = two(`<section class="card"><dl class="facts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl></section>
    ${p.league.past.length ? `<section class="card"><h2>지난 시즌</h2>${p.league.past.map(([s, pl, r, tr, a, pp, vs]) => `<div class="past">${rankBadge(r)}<span><b>시즌 ${esc(s)} · ${pl > 0 ? placeTag(pl, "") : "순위 없음"}</b><small>${num(tr)} TR · ${num(a || 0, 1)} APM · ${(pp || 0).toFixed(2)} PPS · ${num(vs || 0, 1)} VS</small></span></div>`).join("")}</section>` : ""}
    ${p.badges.length ? `<section class="card"><h2>배지 ${p.badges.length}개</h2><ul class="badge-list">${badges.slice(0, first).join("")}</ul>${badges.length > first ? `<details><summary>나머지 ${badges.length - first}개</summary><ul class="badge-list">${badges.slice(first).join("")}</ul></details>` : ""}</section>` : ""}`,
    `${news.length ? `<section class="card"><h2>소식</h2><ul class="news">${news.map((n) => newsText(n, true)).join("")}</ul></section>` : ""}`);
}

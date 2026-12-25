import { loadArchive } from "../archive";
import { esc } from "../duel";
import type { Match, Mode, Profile, Run } from "../shape.mjs";
import { lineChart, radar } from "./chart";
import {
  addRecent, column, hasLive, loadAch, loadField, loadHome, loadLadder, loadProfile, met, rowNumbers, showable, stars, stat, STATS, toggleStar, topShare,
  type AchMeta, type Home, type Ladder, type Numbers, type Piece, type RecordMode, type Stat
} from "./data";
import {
  achValue, ago, avatar, CATEGORIES, countryName, day, duration, flag, MEDALS, minutes, MODE_NAME, mods, newsText, num, placeMark, playButton, rankBadge, replayLink, result, short, showStat, skeleton, topText
} from "./format";

// One player: header, then tabs that fit a phone.

type Tab = "sum" | "games" | "records" | "ach" | "info";
const TABS: [Tab, string][] = [["sum", "요약"], ["games", "경기"], ["records", "기록"], ["ach", "업적"], ["info", "정보"]];
let lastTab: Tab = "sum";
let lastUser = "";

interface Ctx {
  name: string;
  p: Profile | null;
  missing: ReadonlySet<Piece>; // still on its way
  l: Ladder; // everyone with a rank, to compare with
  row: number; // where in the field, or -1
  place: number; // official place, or 0
  rd: number;
  me: Numbers | null;
  home: Home | null;
  rank: string;
  hiddenPlace: number;
}

export async function userPage(el: HTMLElement, raw: string, alive: () => boolean) {
  const name = raw.toLowerCase();
  if (name !== lastUser) lastTab = "sum";
  lastUser = name;
  // The name is there at once, so it can glide over from the list that was tapped
  el.innerHTML = `<header class="hero"><div class="hero-row">${avatar(met().get(name) || {}, "xl")}<div class="hero-name"><h1>${esc(name)}</h1><small>&nbsp;</small></div></div></header>${skeleton(4)}`;
  const [l, home, f] = await Promise.all([loadLadder(), loadHome().catch(() => null), loadField()]);
  if (!alive()) return;
  const row = f.row.get(name) ?? -1;
  let ctx!: Ctx;
  let head = "";
  let shown = "";

  const show = (t: Tab) => {
    const body = el.querySelector<HTMLElement>(".tab-body")!;
    lastTab = t;
    shown = part(t, ctx);
    el.querySelectorAll<HTMLElement>("[data-t]").forEach((b) => b.classList.toggle("on", b.dataset.t === t));
    if (ctx.missing.has(t === "games" ? "recent" : "sum") && t !== "sum") body.innerHTML = skeleton(4);
    else if (t === "sum") summary(body, ctx);
    else if (t === "games") void games(body, ctx, alive);
    else if (t === "records") records(body, ctx);
    else if (t === "ach") void achievements(body, ctx, alive);
    else info(body, ctx);
  };

  /** Called again as more of the profile comes in; only what changed is drawn anew. */
  const draw = (p: Profile | null, missing: ReadonlySet<Piece>) => {
    // The profile is usually newer than the nightly ladder
    const g = missing.has("sum") ? undefined : p?.league;
    const me: Numbers | null = g?.gp && g.tr > 0
      ? { tr: g.tr, a: g.a || 0, p: g.p || 0, vs: g.vs || 0, gx: g.gx, gp: g.gp, gw: g.gw, lv: p!.lv, ar: p!.ar }
      : row >= 0 ? rowNumbers(f, row) : null;
    const rank = g?.gp ? g.r : row >= 0 ? f.r[row] : "z";
    ctx = {
      name, p, missing, l, row, me, home, rank,
      place: g ? g.s : rank === "z" ? 0 : f.place[row],
      rd: g?.rd || (row >= 0 ? f.rd[row] : 0),
      hiddenPlace: rank === "z" && row >= 0 && f.r[row] === "z" ? f.place[row] : 0
    };
    const c = p?.c || (row >= 0 ? f.c[row] : "");
    const starred = stars().includes(name);
    const chips = [
      `Lv ${num(p?.lv ?? f.lv[row])}`,
      `AR ${num(p?.ar ?? f.ar[row])}`,
      p && p.gt >= 0 ? `${short(Math.round(p.gt / 3600))}시간` : "",
      p && p.gp >= 0 ? `온라인 ${short(p.gp)}판` : ""
    ].filter(Boolean);
    const html = `<header class="hero ${p?.bn ? "banner" : ""}">
        ${p?.bn ? `<img class="ban" src="https://tetr.io/user-content/banners/${esc(p.id)}.jpg?rv=${p.bn}" alt="" data-pic />` : ""}
        <div class="hero-row">${avatar({ i: p?.id || (row >= 0 ? f.id(row) : ""), av: p?.av }, "xl")}
          <div class="hero-name"><h1>${esc(name)}</h1><small>${flag(c)}${c ? esc(countryName(c)) : ""}${p?.sup ? ` · <i class="sup">서포터${"★".repeat(p.sup)}</i>` : ""}</small></div>
          <button class="star ${starred ? "on" : ""}" aria-pressed="${starred}" title="즐겨찾기">★</button></div>
        ${p?.title ? `<div class="title">${esc(titleText(p.title))}</div>` : ""}
        <div class="tags">${chips.map((x) => `<span>${x}</span>`).join("")}</div>
        ${p?.bio ? `<p class="bio">${esc(p.bio)}</p>` : ""}
        ${p?.badges.length ? `<div class="badges scroll">${p.badges.map((b) => `<img src="https://tetr.io/res/badges/${esc(b.id)}.png" alt="${esc(b.label)}" title="${esc(b.label)}" loading="lazy" data-badge data-pic />`).join("")}</div><p class="note badge-name" hidden></p>` : ""}
      </header>
      ${p ? `<nav class="tabs">${TABS.map(([k, t]) => `<button data-t="${k}">${t}</button>`).join("")}</nav>` : ""}
      <div class="tab-body"></div>`;
    if (!head) addRecent(name);
    if (html === head) {
      const t = p ? lastTab : "sum";
      if (part(t, ctx) !== shown) show(t);
      return;
    }
    head = html;
    el.innerHTML = html;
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
    el.querySelectorAll<HTMLElement>("[data-t]").forEach((b) => b.addEventListener("click", () => show(b.dataset.t as Tab)));
    show(p ? lastTab : "sum");
  };

  let p: Profile | null = null;
  try {
    p = await loadProfile(name, (so, missing) => {
      if (alive()) draw(so, new Set(missing));
      return alive();
    });
  } catch {
    // the ladder row may still do
  }
  if (!alive()) return;
  if (!p && row < 0) {
    el.innerHTML = `<div class="empty"><b>${esc(name)}</b><p>${
      hasLive() ? "이런 유저를 못 찾았어요. 닉네임을 확인해 주세요." : "미리 받아둔 목록에 없어요. 리그 랭크가 있는 유저는 전부 있지만, 랭크가 없으면 많이 플레이한 유저만 있어요."
    }</p><a class="btn" href="https://ch.tetr.io/u/${encodeURIComponent(name)}" target="_blank" rel="noopener noreferrer">공식 사이트에서 찾기 ↗</a><a class="btn" href="#/search">다시 검색</a></div>`;
    return;
  }
  draw(p, new Set());
}

/** What a tab shows, to tell whether it has changed. */
function part(t: Tab, x: Ctx): string {
  const p = x.p;
  const what = !p ? null : t === "sum" ? [p.league, p.modes, p.ach, p.flow] : t === "games" ? p.recent : t === "records" ? [p.modes, p.pbs, p.zen] : t === "ach" ? p.ach : { ...p, at: "" };
  return JSON.stringify([t, x.missing.has(t === "games" ? "recent" : "sum"), what]);
}

function titleText(t: NonNullable<Profile["title"]>): string {
  if (t.type === "twc") return `🏆 TETR.IO 월드 챔피언십 ${t.detail ?? ""} 우승`;
  if (t.type === "staff") return "TETR.IO 스태프";
  return t.header || t.footer || t.type;
}

// ---------------------------------------------------------------- summary

function summary(el: HTMLElement, x: Ctx) {
  const { p, me, l, home } = x;
  const wide: Stat[] = ["a", "p", "vs", "app", "dss", "gx", "win", "gp"];
  const g = x.missing.has("sum") ? undefined : p?.league;
  const { place } = x;
  const r = x.rank;
  const info = r !== "z" ? home?.ranks[r] : undefined;
  let league = `<section class="card"><h2>테트라 리그</h2><p class="note">이번 시즌 리그 기록이 없어요.</p></section>`;
  if (!me && g?.gp)
    league = `<section class="card"><h2>테트라 리그 <small>배치 ${Math.min(10, g.gp)}/10</small></h2>
      <div class="stats">${([["APM", num(g.a || 0, 1)], ["PPS", (g.p || 0).toFixed(2)], ["VS", num(g.vs || 0, 1)], ["승률", `${Math.round((g.gw / g.gp) * 100)}%`]]).map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join("")}</div>
      <p class="note">배치 10판을 다 하면 TR과 랭크가 나와요.</p></section>`;
  if (me) {
    const where = r === "z"
      ? x.hiddenPlace ? `예상 세계 ≈${num(x.hiddenPlace)}위 <small>공식 순위 없음</small>` : `<small>${(g?.gp ?? 0) < 10 ? `배치 ${g?.gp ?? 0}/10` : "공식 순위 없음"}</small>`
      : `세계 <b>#${num(place)}</b>${g && g.sl > 0 ? ` · ${flag(p!.c)}<b>#${num(g.sl)}</b>` : ""} <small>${topText((place / l.size) * 100)}</small>`;
    league = `<section class="card"><h2>테트라 리그 ${g?.dc ? `<i class="warn">오래 쉬어서 점수 하락 중</i>` : ""}</h2>
      <div class="league">${rankBadge(r, true)}<div><b class="tr">${num(me.tr, g ? 1 : 0)}</b><i class="unit">TR</i><div class="where">${where}</div></div></div>
      ${r === "z" && me.gp >= 10 ? `<p class="note">랭크가 ?인 건 레이팅 오차(±${Math.round(x.rd)})가 100보다 커서예요. 몇 판 하면 다시 나와요.</p>` : nextRank(x)}
      <div class="stats">${wide.map((k) => {
        const v = stat(me, k);
        return `<div><small>${STATS[k].label}</small><b>${showStat(k, v)}</b><em>${v ? `${topText(topShare(l, k, v))}` : ""}</em></div>`;
      }).join("")}</div>
      ${g ? `<p class="note">Glicko ${num(g.gl)} ± ${Math.round(g.rd)}${g.br && g.br !== "z" ? ` · 최고 랭크 ${g.br.toUpperCase()}` : ""} · ${num(g.gp)}판 ${num(g.gw)}승</p>` : ""}
    </section>
    <section class="card"><div class="flow"></div></section>
    ${info ? `<section class="card"><h2>플레이 스타일 <small>${r.toUpperCase()} 랭크 평균과 비교</small></h2><div class="style"><div class="radar"></div>${versusAverage(me, info)}</div></section>` : ""}`;
  }
  if (x.missing.has("sum")) {
    el.innerHTML = `${me ? league : ""}${skeleton(4)}`;
    for (const later of [".flow", ".radar"]) el.querySelector(later)?.closest(".card")?.remove();
    return;
  }
  el.innerHTML = `${league}
    ${p ? `<div class="modes">${(["40l", "blitz", "zenith", "zenithex"] as RecordMode[]).map((m) => modeCard(m, p.modes[m])).join("")}</div>` : ""}
    ${p ? bestAch(p) : `<section class="card"><h2>자세한 기록</h2><p class="note">경기 기록, 40라인, 업적은 각 부문 상위권만 미리 받아둬요.${hasLive() ? "" : " 나머지는 공식 사이트에서 볼 수 있어요."}</p><a class="btn" href="https://ch.tetr.io/u/${encodeURIComponent(x.name)}" target="_blank" rel="noopener noreferrer">공식 프로필 ↗</a></section>`}
    <div class="actions"><a class="btn" href="#/vs/${encodeURIComponent(x.name)}">다른 유저랑 비교</a>${x.row >= 0 ? `<a class="btn" href="#/map?u=${encodeURIComponent(x.name)}">지도에서 보기</a>` : ""}</div>
    <p class="note end-note">${esc(showable(p?.at || l.at))} 기준</p>`;
  const flow = el.querySelector<HTMLElement>(".flow");
  if (flow) trChart(flow, p?.flow || []);
  const web = el.querySelector<HTMLElement>(".radar");
  if (web && me && info) {
    const keys: Stat[] = ["a", "p", "vs", "app", "dss"];
    const avg: Numbers = { tr: 0, a: info.apm, p: info.pps, vs: info.vs, gx: 0, gp: 0, gw: 0 };
    // Full reach is what the best one in a thousand gets
    const full = keys.map((k) => l.size && column(l, k).slice().sort()[Math.floor(l.size * 0.999)]);
    radar(web, keys.map((k) => STATS[k].label), keys.map((k, i) => stat(me, k) / full[i]), keys.map((k, i) => stat(avg, k) / full[i]));
  }
  void fillTop(el);
}

function nextRank(x: Ctx): string {
  const order = ["d", "d+", "c-", "c", "c+", "b-", "b", "b+", "a-", "a", "a+", "s-", "s", "s+", "ss", "u", "x", "x+"];
  const i = order.indexOf(x.rank);
  const ranks = x.home?.ranks;
  if (i < 0 || !ranks || !x.me) return "";
  const here = ranks[x.rank];
  const next = ranks[order[i + 1]];
  if (!next || !here) return `<p class="note">제일 높은 랭크예요. ${here ? `X+ 커트라인보다 ${num(x.me.tr - here.tr)} TR 위.` : ""}</p>`;
  const k = Math.max(0, Math.min(1, (x.me.tr - here.tr) / (next.tr - here.tr)));
  const gap = next.tr - x.me.tr;
  return `<div class="progress"><i style="width:${(k * 100).toFixed(1)}%"></i></div><p class="note">${gap > 0 ? `${order[i + 1].toUpperCase()}까지 약 ${num(Math.ceil(gap))} TR` : `${order[i + 1].toUpperCase()} 커트라인을 넘었어요`} <span>(${num(here.tr)} → ${num(next.tr)})</span></p>`;
}

function versusAverage(me: Numbers, r: { apm: number; pps: number; vs: number; tr: number }): string {
  const avg: Numbers = { tr: 0, a: r.apm, p: r.pps, vs: r.vs, gx: 0, gp: 0, gw: 0 };
  return `<div class="avg">${(["a", "p", "vs", "app", "dss"] as Stat[])
    .map((k) => {
      const [m, o] = [stat(me, k), stat(avg, k)];
      const diff = o ? (m / o - 1) * 100 : 0;
      const w = Math.min(50, Math.abs(diff));
      return `<div><span>${STATS[k].label}</span><div class="mid"><i class="${diff < 0 ? "neg" : ""}" style="width:${w.toFixed(1)}%"></i></div><b>${diff >= 0 ? "+" : "−"}${Math.abs(diff).toFixed(0)}%</b><small>평균 ${showStat(k, o)}</small></div>`;
    })
    .join("")}</div>`;
}

const RANGES: [number, string][] = [[30, "30일"], [90, "90일"], [365, "1년"], [0, "전체"]];
let range = 90;
function trChart(el: HTMLElement, flow: [number, number][]) {
  if (flow.length < 2) {
    el.closest(".card")!.remove();
    return;
  }
  const draw = () => {
    const last = flow[flow.length - 1][0];
    let pts = range ? flow.filter(([d]) => d >= last - range) : flow;
    if (pts.length < 2) pts = flow.slice(-2);
    el.innerHTML = `<div class="plot"></div><div class="seg small">${RANGES.map(([n, t]) => `<button data-n="${n}" class="${n === range ? "on" : ""}">${t}</button>`).join("")}</div>`;
    lineChart(el.querySelector(".plot")!, { title: "TR 변화", sub: "하루 마지막 경기 기준", points: pts, fmt: (v) => num(v), when: (d) => day(d * 86400000) });
    el.querySelectorAll<HTMLElement>("[data-n]").forEach((b) =>
      b.addEventListener("click", () => {
        range = Number(b.dataset.n);
        draw();
      })
    );
  };
  draw();
}

function modeCard(m: RecordMode, d: Mode | undefined): string {
  const r = d?.cur || d?.best;
  if (!d || !r) return `<section class="card mode"><h3>${MODE_NAME[m]}</h3><p class="note">기록 없음</p></section>`;
  const week = m.startsWith("zenith");
  const place = d.cur && d.rank > 0 ? `세계 #${num(d.rank)}` : "";
  return `<section class="card mode"><h3>${MODE_NAME[m]}${playButton(m, r.r)}</h3><b class="big">${result(m, r.v)}</b>
    <small>${week ? (d.cur ? "이번 주" : "역대 최고") : ""} ${place}</small><small>${r.p.toFixed(2)} PPS${week ? ` · ${num(r.a || 0)} APM` : ""}</small>
    ${week && d.cur && d.best ? `<small>역대 최고 ${result(m, d.best.v)}</small>` : ""}</section>`;
}

function bestAch(p: Profile): string {
  const top = p.ach.filter((a) => a[3] >= 0 && a[4] > 100).sort((a, b) => a[3] - b[3]).slice(0, 4);
  if (!top.length) return "";
  return `<section class="card"><h2>제일 자랑할 만한 업적</h2><div class="ach-top" data-top='${esc(JSON.stringify(top))}'>${top.map(() => `<p class="note">…</p>`).join("")}</div></section>`;
}
/** Achievement names live in their own file; fill them in once it is here. */
async function fillTop(el: HTMLElement) {
  const box = el.querySelector<HTMLElement>("[data-top]");
  if (!box) return;
  const metas = new Map((await loadAch()).list.map((m) => [m.k, m]));
  const top: Profile["ach"] = JSON.parse(box.dataset.top!);
  box.removeAttribute("data-top");
  box.innerHTML = top.map((a) => achRow(metas.get(a[0]), a)).join("");
}

function achRow(m: AchMeta | undefined, [k, v, a, pos, total, rank]: Profile["ach"][number]): string {
  if (!m) return "";
  const [cls, name] = MEDALS[rank] || MEDALS[0];
  return `<a class="ach" href="#/ach/${k}"><i class="medal ${cls}" title="${name}"></i><span><b>${esc(m.name)}${placeMark(m, pos)}</b><small>${esc(m.object || m.desc)}</small></span>
    <span class="val"><b>${achValue(m, v, a)}</b>${pos >= 0 && total ? `<small>${num(pos + 1)}위 / ${short(total)}명</small>` : ""}</span></a>`;
}

// ---------------------------------------------------------------- matches

async function games(el: HTMLElement, x: Ctx, alive: () => boolean) {
  const list = x.p!.recent;
  const done = list.filter((m) => m.me[0] !== m.op[0]);
  const won = done.filter((m) => m.me[0] > m.op[0]).length;
  let streak = 0;
  for (const m of done) {
    const w = m.me[0] > m.op[0];
    if (streak === 0) streak = w ? 1 : -1;
    else if (w === streak > 0) streak += w ? 1 : -1;
    else break;
  }
  const foes = new Map<string, [number, number]>();
  for (const m of done) {
    const f = foes.get(m.o) || [0, 0];
    f[m.me[0] > m.op[0] ? 0 : 1]++;
    foes.set(m.o, f);
  }
  const often = [...foes].filter(([, [a, b]]) => a + b > 1).sort((a, b) => b[1][0] + b[1][1] - a[1][0] - a[1][1]).slice(0, 4);
  el.innerHTML = `${list.length ? `<section class="card"><h2>최근 ${list.length}경기</h2>
      <div class="stats three"><div><small>전적</small><b>${won}승 ${done.length - won}패</b></div><div><small>흐름</small><b>${Math.abs(streak)}연${streak >= 0 ? "승" : "패"}</b></div><div><small>라운드</small><b>${list.reduce((s, m) => s + m.me[0], 0)} : ${list.reduce((s, m) => s + m.op[0], 0)}</b></div></div>
      <div class="form">${list.slice().reverse().map((m) => `<i class="${m.me[0] > m.op[0] ? "w" : "l"}" title="${esc(m.o)} ${m.me[0]}-${m.op[0]}"></i>`).join("")}</div>
      ${often.length ? `<p class="note">자주 만난 상대: ${often.map(([n, [a, b]]) => `<a href="#/u/${encodeURIComponent(n)}">${esc(n)}</a> ${a}승 ${b}패`).join(" · ")}</p>` : ""}</section>
      <ol class="rows matches">${list.map((m) => matchRow(m, x.name)).join("")}</ol>` : `<p class="note pad">최근 리그 경기가 없어요.</p>`}
    <div class="kept"></div><p class="note end-note">${esc(showable(x.p!.at))} 기준</p>`;
  const kept = (await loadArchive())?.replays.filter((r) => r.p === x.p!.id) || [];
  if (!alive() || !kept.length) return;
  const box = el.querySelector<HTMLElement>(".kept");
  if (!box) return;
  const known = new Set(list.map((m) => m.r));
  const league = kept.filter((r) => r.m === "league" && !known.has(r.id));
  const solo = kept.filter((r) => r.m === "40l");
  box.innerHTML = `<h2 class="head">보관해 둔 리플레이 <small>만료돼도 안 지워져요</small></h2><ol class="rows matches">${[...league, ...solo]
    .slice(0, 60)
    .map((r) => {
      const win = (r.w ?? 0) > (r.l ?? 0);
      return r.m === "league"
        ? `<li class="match"><a href="watch.html#R:${esc(r.id)}"><i class="wl ${win ? "w" : "l"}">${win ? "승" : "패"}</i><span class="who"><b>${esc(r.opp || "?")}</b><small>${day(r.ts)} · ${num(r.apm || 0)} APM · ${(r.pps || 0).toFixed(2)} PPS</small></span><span class="val"><b>${r.w} : ${r.l}</b></span><span class="play">▶</span></a></li>`
        : `<li class="match"><a href="watch.html#R:${esc(r.id)}"><i class="wl">40L</i><span class="who"><b>${(r.sec || 0).toFixed(3)}초</b><small>${day(r.ts)} · ${(r.pps || 0).toFixed(2)} PPS</small></span><span class="play">▶</span></a></li>`;
    })
    .join("")}</ol>`;
}

function matchRow(m: Match, name: string): string {
  const win = m.me[0] > m.op[0];
  const l = replayLink("league", m.r);
  const d = m.tr && m.tr[0] != null && m.tr[1] != null ? m.tr[1] - m.tr[0] : null;
  const inner = `<i class="wl ${win ? "w" : "l"}">${win ? "승" : "패"}</i><span class="who"><b>${esc(m.o)}</b><small>${ago(m.t)}${d != null ? ` · <span class="${d >= 0 ? "up" : "down"}">${d >= 0 ? "+" : "−"}${Math.abs(d).toFixed(1)} TR</span>` : ""}</small>
    <small class="duo">${num(m.me[1])} / ${m.me[2].toFixed(2)} / ${num(m.me[3])} <i>vs</i> ${num(m.op[1])} / ${m.op[2].toFixed(2)} / ${num(m.op[3])}</small></span>
    <span class="val"><b>${m.me[0]} : ${m.op[0]}</b></span><span class="play ${l ? "" : "off"}">${l ? "▶" : "만료"}</span>`;
  return `<li class="match">${l ? `<a href="${l.href}" aria-label="${esc(`${name} 대 ${m.o} 리플레이`)}">${inner}</a>` : `<div>${inner}</div>`}</li>`;
}

// ---------------------------------------------------------------- records

function records(el: HTMLElement, x: Ctx) {
  const p = x.p!;
  const list = (["40l", "blitz", "zenith", "zenithex"] as RecordMode[]).flatMap((m) => {
    const d = p.modes[m];
    if (!d) return [];
    const out: string[] = [];
    const week = m.startsWith("zenith");
    if (d.cur) out.push(runCard(m, d.cur, week ? "이번 주" : "최고 기록", d.rank, d.local, p.c));
    if (d.best) out.push(runCard(m, d.best, "역대 최고", d.best.rank, -1, "", true));
    return out;
  });
  el.innerHTML = `${list.join("") || `<p class="note pad">솔로 기록이 없어요.</p>`}<section class="card"><div class="pb"></div></section>
    ${p.zen ? `<section class="card"><h2>젠</h2><div class="stats three"><div><small>레벨</small><b>${num(p.zen.level)}</b></div><div><small>점수</small><b>${short(p.zen.score)}</b></div></div></section>` : ""}`;
  const pb = el.querySelector<HTMLElement>(".pb")!;
  if (p.pbs.length < 2) pb.parentElement!.remove();
  else lineChart(pb, { title: "40라인 기록 단축", sub: "신기록만", points: p.pbs, invert: true, step: true, fmt: (v) => duration(v), tick: (v) => duration(v, 0), when: (d) => day(d * 86400000) });
}

function runCard(m: RecordMode, r: Run, label: string, rank: number, local: number, c: string, thatWeek = false): string {
  const cells: [string, string][] =
    m === "40l" ? [["PPS", r.p.toFixed(2)], ["블록", `${r.n}`], ["KPP", r.k.toFixed(2)], ["피네스", `${r.f}%`]]
    : m === "blitz" ? [["PPS", r.p.toFixed(2)], ["줄", `${r.l}`], ["쿼드", `${r.q}`], ["T스핀", `${r.ts}`], ["KPP", r.k.toFixed(2)], ["피네스", `${r.f}%`]]
    : [["층", `F${r.fl}`], ["시간", minutes(r.d || 0)], ["APM", num(r.a || 0, 1)], ["PPS", r.p.toFixed(2)], ["VS", num(r.vs || 0, 1)], ["KO", `${r.ko}`], ["최대 B2B", `${r.b}`], ["최고 등반 속도", `${(r.sp || 0).toFixed(1)}`]];
  const splits = (r.x || []).filter(Boolean);
  return `<section class="card run"><h2>${MODE_NAME[m]} <small>${label}</small>${playButton(m, r.r)}</h2>
    <b class="big">${result(m, r.v)}</b>${r.m?.length ? `<div class="mods">${mods(r.m)}</div>` : ""}
    <p class="note">${rank > 0 ? `${thatWeek ? "역대 순위 " : "세계 "}#${num(rank)}` : ""}${local > 0 ? ` · ${flag(c)}#${num(local)}` : ""} ${rank > 0 ? "· " : ""}${day(r.t)}${r.r ? "" : " · 리플레이 만료"}</p>
    <div class="stats">${cells.map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join("")}</div>
    ${splits.length ? `<details><summary>층별 시간</summary><div class="splits">${splits.map((t, i) => `<span>F${i + 2}<b>${minutes(t)}</b><small>+${minutes(t - (splits[i - 1] || 0))}</small></span>`).join("")}</div></details>` : ""}</section>`;
}

// ---------------------------------------------------------------- achievements

let onlyBest = false;
async function achievements(el: HTMLElement, x: Ctx, alive: () => boolean) {
  const p = x.p!;
  el.innerHTML = skeleton(5);
  const metas = new Map((await loadAch()).list.map((m) => [m.k, m]));
  if (!alive() || lastTab !== "ach") return;
  const count = (r: number) => p.ach.filter((a) => a[5] === r).length;
  const draw = () => {
    const mine = p.ach.filter((a) => a[5] > 0 && (!onlyBest || placeMark(metas.get(a[0]), a[3])));
    el.innerHTML = `<section class="card"><h2>업적 점수 ${num(p.ar)}</h2><div class="medals">${[5, 4, 3, 2, 1, 100].map((r) => `<span><i class="medal ${MEDALS[r][0]}"></i>${MEDALS[r][1]} <b>${count(r)}</b></span>`).join("")}</div></section>
      <div class="bar"><div class="seg"><button data-b="0" class="${onlyBest ? "" : "on"}">전부</button><button data-b="1" class="${onlyBest ? "on" : ""}">TOP 100만</button></div><small>${mine.length}개</small></div>
      ${CATEGORIES.map(([c, title]) => {
        const rows = mine.filter((a) => metas.get(a[0])?.category === c).sort((a, b) => metas.get(a[0])!.o - metas.get(b[0])!.o);
        return rows.length ? `<h2 class="head">${title}</h2><div class="ach-list">${rows.map((a) => achRow(metas.get(a[0]), a)).join("")}</div>` : "";
      }).join("")}`;
    el.querySelectorAll<HTMLElement>("[data-b]").forEach((b) =>
      b.addEventListener("click", () => {
        onlyBest = b.dataset.b === "1";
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
    ...(p.old.length ? [["예전 닉네임", p.old.map(esc).join(", ")] as [string, string]] : [])
  ];
  el.innerHTML = `<section class="card"><dl class="facts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl></section>
    ${p.league.past.length ? `<section class="card"><h2>지난 시즌</h2>${p.league.past.map(([s, pl, r, tr, a, pp, vs]) => `<div class="past">${rankBadge(r)}<span><b>시즌 ${esc(s)} · ${pl > 0 ? `${num(pl)}위` : "순위 없음"}</b><small>${num(tr)} TR · ${num(a || 0, 1)} APM · ${(pp || 0).toFixed(2)} PPS · ${num(vs || 0, 1)} VS</small></span></div>`).join("")}</section>` : ""}
    ${p.badges.length ? `<section class="card"><h2>배지 ${p.badges.length}개</h2><ul class="badge-list">${p.badges.map((b) => `<li><img src="https://tetr.io/res/badges/${esc(b.id)}.png" alt="" loading="lazy" data-pic /><span>${esc(b.label)}${b.ts ? `<small>${day(b.ts)}</small>` : ""}</span></li>`).join("")}</ul></section>` : ""}
    ${p.news.length ? `<section class="card"><h2>소식</h2><ul class="news">${p.news.map((n) => `<li><time>${ago(n[1])}</time>${newsText(n)}</li>`).join("")}</ul></section>` : ""}
    <div class="actions"><a class="btn" href="https://ch.tetr.io/u/${encodeURIComponent(x.name)}" target="_blank" rel="noopener noreferrer">공식 프로필 ↗</a></div>`;
}

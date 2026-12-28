import { esc } from "../duel";
import {
  column, loadField, loadRecords, loadSeason1, loadUsers, placeText, met, rowNumbers, showable, stars, stat, STATS,
  type Field, type RecordMode, type RecordRow, type Stat
} from "./data";
import { me } from "../me";
import { avatar, bigResult, countryName, flag, mods, num, playButton, rankBadge, runLine, short, showStat, skeleton, tier } from "./format";
import { choice, lastChoice, lasting, replaceOld, type Page } from "./page";
const SORTS: Stat[] = ["tr", "gl", "a", "p", "vs", "app", "dss", "gx", "win", "gp", "lv", "ar"];

// The leaderboards.

export const BOARDS: [id: string, label: string][] = [
  ["league", "테트라 리그"],
  ["40l", "40라인"],
  ["blitz", "블리츠"],
  ["zenith", "퀵플레이"],
  ["zenithex", "엑스퍼트 QP"],
  ["xp", "레벨"],
  ["ar", "업적 점수"],
  ["s1", "시즌 1"]
];

const link = (u: string) => `#/u/${encodeURIComponent(u)}`;

export interface Item {
  place: string;
  cls?: string;
  pic: { i?: string; u: string; av?: number };
  c: string;
  badge?: string;
  sub: string;
  value: string;
  unit?: string;
  extra?: string;
  star?: boolean;
}

const STAR = `<i class="fav">★</i>`;
export function row(o: Item): string {
  const wide = o.place.length > 6 ? "longer" : o.place.length > 5 ? "long" : "";
  // "≈" is a place they would have: the same colours, only faint
  const [, about, n] = /^(≈?)([\d,]+)$/.exec(o.place) ?? [];
  const top = n ? tier(Number(n.replace(/,/g, ""))) : "";
  return `<li class="row ${top && `shine ${about && "faint"} ${top}`} ${o.cls ?? ""} ${o.pic.u === me() ? "me" : ""}"><a href="${link(o.pic.u)}"><span class="place ${wide}">${o.place}</span>${avatar(o.pic)}
    <span class="who"><b>${flag(o.c)}${esc(o.pic.u)}${o.star ? STAR : ""}</b><small>${o.sub}</small></span>${o.badge ?? ""}
    <span class="val"><b>${o.value}</b>${o.unit ? `<small>${o.unit}</small>` : ""}</span></a>${o.extra ?? ""}</li>`;
}

const abc = (a: number, p: number, vs: number) => `${num(a)} APM · ${p.toFixed(2)} PPS<span class="wide"> · ${num(vs, 1)} VS</span>`;

/** Adds rows as the end of the list comes near, so tens of thousands stay light. Coming back, as many as there were. */
function endless(list: HTMLElement, count: number, item: (i: number) => Item, page: Page) {
  let shown = 0;
  const end = document.createElement("li");
  end.className = "end";
  list.replaceChildren(end);
  const more = (rows = 60) => {
    const to = Math.min(count, shown + rows);
    let s = "";
    for (; shown < to; shown++) s += row(item(shown));
    end.insertAdjacentHTML("beforebegin", s);
    page.state.rows = shown;
    if (shown >= count) seen.disconnect();
  };
  const seen = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && more(), { rootMargin: "900px" });
  more(Math.min(2000, page.state.rows ?? 60));
  if (shown < count) seen.observe(end);
}

interface LeagueView {
  sort: Stat;
  country: string;
  rank: string;
  low: boolean;
  hidden: boolean;
}
const ALL: LeagueView = { sort: "tr", country: "", rank: "", low: false, hidden: true };

export async function boardPage(el: HTMLElement, id: string, query: URLSearchParams, page: Page) {
  el.innerHTML = `<nav class="chips scroll" aria-label="순위 종류">${BOARDS.map(([k, label]) => `<a href="#/lb/${k}" class="${k === id ? "on" : ""}">${label}</a>`).join("")}</nav><div class="board">${skeleton(8)}</div>`;
  const on = el.querySelector<HTMLElement>(".chips .on");
  if (on) on.parentElement!.scrollLeft = on.offsetLeft - 60;
  const box = el.querySelector<HTMLElement>(".board")!;
  if (id === "league") {
    const known = "league" in page.state; // coming back: what was chosen here since counts more than the address
    const [rank, country] = [query.get("rank") ?? "", query.get("c") ?? ""];
    const linked = !!(rank || country);
    // Someone who followed a link to one rank or country finds their own choice again on the plain page
    if (linked && !known) page.state.league = { ...ALL, hidden: lastChoice("league", ALL).hidden, rank, country };
    const view = linked ? { get v(): LeagueView { return page.state.league; }, set v(x) { page.state.league = x; } } : choice(page, "league", ALL);
    const korea = lastChoice("korea", false);
    if (!linked && !known && korea !== (view.v.country === "KR")) view.v = { ...view.v, country: korea ? "KR" : "" };
    const f = await loadField();
    if (!page.alive()) return;
    const markStars = leagueBoard(box, f, view, page, !linked);
    page.refresh = () => (markStars(), replaceOld(page, loadField, f));
  } else if (id === "xp" || id === "ar") {
    const d = await loadUsers(id);
    if (!page.alive()) return;
    page.refresh = () => replaceOld(page, () => loadUsers(id), d);
    regionBoard(box, d.at, page, (kr) => {
      const list = kr ? d.kr : d.all;
      return [list.length, (i) => {
        const p = list[i];
        const sub = [id === "ar" ? `Lv ${num(p.lv)}` : "", p.g >= 0 ? `${short(p.g)}판` : "", p.h > 0 ? `${short(p.h)}시간` : ""].filter(Boolean).join(" · ") || "플레이 기록 비공개";
        return { place: `${i + 1}`, pic: p, c: p.c, sub, value: id === "xp" ? `Lv ${num(p.lv)}` : num(p.v), unit: id === "xp" ? `${short(p.v)} XP` : "AR" };
      }];
    });
  } else if (id === "s1") {
    const d = await loadSeason1();
    if (!page.alive()) return;
    box.innerHTML = `<p class="note">시즌 1 최종 순위 300위까지. 이름이 바뀐 유저는 당시 이름도 적어 뒀어요.</p><ol class="rows"></ol>`;
    endless(box.querySelector<HTMLElement>("ol.rows")!, d.all.length, (i) => {
      const p = d.all[i];
      return { place: `${p.pl}`, pic: { i: p.i, u: p.now ?? p.u }, c: p.c, badge: rankBadge(p.rk), sub: p.now ? `당시 ${esc(p.u)}<span class="wide"> · ${abc(p.a, p.p, p.vs)}</span>` : abc(p.a, p.p, p.vs), value: num(p.v) };
    }, page);
  } else {
    const mode = id as RecordMode;
    const d = await loadRecords(mode);
    if (!page.alive()) return;
    page.refresh = () => replaceOld(page, () => loadRecords(mode), d);
    regionBoard(
      box,
      d.at,
      page,
      (kr) => {
        const list = kr ? d.kr : d.all;
        return [list.length, (i) => recordItem(mode, list[i], i)];
      },
      mode.startsWith("zenith") ? "이번 주 기록이에요. 매주 초기화돼요." : "",
      " 그 아래 순위는 그 유저 프로필의 기록 탭에 나와요."
    );
  }
}

function recordItem(mode: RecordMode, p: RecordRow, i: number): Item {
  return {
    place: `${i + 1}`,
    cls: p.r ? "has-play" : "",
    pic: p,
    c: p.c,
    sub: `${runLine(mode, p)}${p.m?.length ? `<span class="mods wide">${mods(p.m)}</span>` : ""}`,
    value: mode === "blitz" ? num(p.v) : bigResult(mode, p.v),
    extra: playButton(mode, p.r)
  };
}

const worldOrKorea = (kr: boolean | null) =>
  `<div class="seg">${["세계", "한국"].map((t, i) => `<button data-k="${i}" class="${kr === !!i ? "on" : ""}" aria-pressed="${kr === !!i}">${t}</button>`).join("")}</div>`;
/** Notes which control is in use by keyboard, to give it the focus back once the list has been drawn anew. */
function focused(box: HTMLElement): () => void {
  const a = document.activeElement as HTMLElement | null;
  const [key, v] = (a && box.contains(a) && Object.entries(a.dataset)[0]) || [];
  return () => key && [...box.querySelectorAll<HTMLElement>(`[data-${key}]`)].find((x) => x.dataset[key] === v)?.focus({ preventScroll: true });
}

function regionBoard(box: HTMLElement, at: string, page: Page, get: (kr: boolean) => [number, (i: number) => Item], note = "", below = "") {
  const korea = choice(page, "korea", false);
  const draw = () => {
    const [count, item] = get(korea.v);
    const refocus = focused(box);
    box.innerHTML = `<div class="bar">${worldOrKorea(korea.v)}<small>${esc(showable(at))} 기준</small></div>
      ${note ? `<p class="note">${note}</p>` : ""}<ol class="rows"></ol>
      <p class="note end-note">${count ? `${korea.v ? "한국 " : ""}${num(count)}위까지만 모아요.${below}` : "아직 기록이 없어요."}</p>`;
    refocus();
    endless(box.querySelector<HTMLElement>("ol.rows")!, count, item, page);
    box.querySelectorAll<HTMLElement>("[data-k]").forEach((b) =>
      b.addEventListener("click", () => {
        korea.v = b.dataset.k === "1";
        lasting("korea", korea.v);
        page.state.rows = undefined;
        draw();
      })
    );
  };
  draw();
}

const RANKS = ["x+", "x", "u", "ss", "s+", "s", "s-", "a+", "a", "a-", "b+", "b", "b-", "c+", "c", "c-", "d+", "d", "z"];

const ABOVE = 30; // how many are shown above the reader's own row

function leagueBoard(box: HTMLElement, f: Field, view: { v: LeagueView }, page: Page, own: boolean) {
  const counts = new Map<string, number>();
  for (const c of f.c) if (c) counts.set(c, (counts.get(c) || 0) + 1);
  const countries = [...counts].sort((a, b) => b[1] - a[1]);
  let fav = new Set(stars());
  const seen = met();
  const myRow = f.row.get(me());

  const change = (x: Partial<LeagueView>) => {
    view.v = { ...view.v, ...x };
    if (own && x.country != null) lasting("korea", x.country === "KR");
    page.state.rows = page.state.from = undefined;
    draw();
  };
  const draw = () => {
    const league = view.v;
    const values = column(f, league.sort);
    const rows: number[] = [];
    for (let i = 0; i < f.size; i++)
      if ((!league.country || f.c[i] === league.country) && (!league.rank || f.r[i] === league.rank) && (league.hidden || league.rank === "z" || f.r[i] !== "z")) rows.push(i);
    if (league.sort !== "tr") rows.sort((a, b) => values[b] - values[a]);
    // Places within what is listed. Those without an official one (below 0 here) do not push the others down.
    const whole = !league.country && !league.rank && league.sort === "tr";
    const nth = new Int32Array(f.size);
    let n = 0;
    if (!whole) for (const i of rows) nth[i] = f.r[i] === "z" && league.rank !== "z" ? -(n + 1) : ++n;
    if (league.low) rows.reverse();
    const open = rows.reduce((s, i) => s + (f.r[i] === "z" ? 1 : 0), 0);
    const from = Math.min(page.state.from ?? 0, rows.length);
    const refocus = focused(box);

    box.innerHTML = `<div class="bar">${worldOrKorea(league.country === "KR" ? true : league.country ? null : false)}<span>${myRow === undefined ? "" : `<button data-mine>내 자리</button>`}<a href="#/map">지도</a><a href="#/league">분포</a></span></div>
      <div class="filters">
        <select data-f="sort" aria-label="정렬">${SORTS.map((k) => `<option value="${k}" ${k === league.sort ? "selected" : ""}>${STATS[k].label} 순</option>`).join("")}</select>
        <select data-f="country" aria-label="나라"><option value="">모든 나라</option>${countries.map(([c, n]) => `<option value="${esc(c)}" ${c === league.country ? "selected" : ""}>${esc(countryName(c))} (${num(n)})</option>`).join("")}</select>
        <select data-f="rank" aria-label="랭크"><option value="">모든 랭크</option>${RANKS.map((r) => `<option value="${r}" ${r === league.rank ? "selected" : ""}>${r === "z" ? "? (랭크 숨김)" : r.toUpperCase()}</option>`).join("")}</select>
        <button data-low class="${league.low ? "on" : ""}" title="${league.low ? "낮은 순" : "높은 순"}" aria-label="${league.low ? "낮은 순" : "높은 순"}">${league.low ? "↑" : "↓"}</button>
      </div>
      <div class="info"><small>${num(rows.length)}명 · ${esc(showable(f.at))} 기준</small>
        ${league.rank && league.rank !== "z" ? "" : `<label class="toggle"><small>? 유저${open ? ` ${num(open)}명` : ""} (≈ 예상 순위)</small><input type="checkbox" data-hidden aria-label="? 유저도 보기" ${league.hidden || league.rank === "z" ? "checked" : ""} ${league.rank === "z" ? "disabled" : ""} /></label>`}</div>
      ${from ? `<button class="btn more" data-top>맨 위부터 보기</button>` : ""}<ol class="rows"></ol>`;
    refocus();
    const item = (x: number): Item => {
      const m = rowNumbers(f, x);
      const est = f.r[x] === "z";
      const sub = whole ? abc(m.a, m.p, m.vs) : `세계 ${placeText(f, x)}위<span class="wide"> · ${abc(m.a, m.p, m.vs)}</span>`;
      const place = whole ? placeText(f, x) : nth[x] < 0 ? `≈${num(-nth[x])}` : num(nth[x]);
      return { place, cls: est ? "est" : "", pic: seen.get(f.u[x]) || { i: f.id(x), u: f.u[x] }, c: f.c[x], badge: rankBadge(f.r[x]), sub, value: showStat(league.sort, stat(m, league.sort)), unit: league.sort === "tr" ? "" : STATS[league.sort].label, star: fav.has(f.u[x]) };
    };
    endless(box.querySelector<HTMLElement>("ol.rows")!, rows.length - from, (k) => item(rows[from + k]), page);
    box.querySelector("[data-hidden]")?.addEventListener("change", () => change({ hidden: !league.hidden }));
    box.querySelectorAll<HTMLSelectElement>("[data-f]").forEach((s) => s.addEventListener("change", () => change({ [s.dataset.f!]: s.value })));
    box.querySelector("[data-low]")!.addEventListener("click", () => change({ low: !league.low }));
    box.querySelectorAll<HTMLElement>("[data-k]").forEach((b) => b.addEventListener("click", () => change({ country: b.dataset.k === "1" ? "KR" : "" })));
    box.querySelector("[data-top]")?.addEventListener("click", () => {
      page.state.rows = page.state.from = undefined;
      draw();
      scrollTo(0, 0);
    });
    // The list then starts a little above the reader: adding rows on top would make it jump
    box.querySelector("[data-mine]")?.addEventListener("click", () => {
      const at = rows.indexOf(myRow!);
      if (at < 0) {
        change({ ...ALL });
        return box.querySelector<HTMLElement>("[data-mine]")!.click();
      }
      page.state.rows = undefined;
      page.state.from = Math.max(0, at - ABOVE);
      draw();
      box.querySelector(".row.me")?.scrollIntoView({ block: "center" });
    });
  };
  draw();
  /** Puts the stars where they are now: one may have been given on the player's page. */
  return () => {
    fav = new Set(stars());
    for (const a of box.querySelectorAll(".row > a")) {
      a.querySelector(".fav")?.remove();
      if (fav.has(decodeURIComponent(a.getAttribute("href")!.slice(4)))) a.querySelector(".who b")!.insertAdjacentHTML("beforeend", STAR);
    }
  };
}

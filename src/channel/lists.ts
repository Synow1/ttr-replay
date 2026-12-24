import { getAvatarUrl, getRankStyle } from "../directory";
import { esc } from "../duel";
import {
  column, loadField, loadRecords, loadSeason1, loadUsers, placeText, rowNumbers, showable, stars, stat, STATS,
  type Field, type RecordMode, type RecordRow, type Stat
} from "./data";
import { avatar, countryName, flag, mods, num, playButton, rankBadge, result, runLine, short, showStat, skeleton } from "./format";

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
  tint?: string; // rank whose color lights the podium
  sub: string;
  value: string;
  unit?: string;
  extra?: string;
  star?: boolean;
}

export function row(o: Item): string {
  return `<li class="row ${o.cls ?? ""}"><a href="${link(o.pic.u)}"><span class="place">${o.place}</span>${avatar(o.pic)}
    <span class="who"><b>${flag(o.c)}${esc(o.pic.u)}${o.star ? `<i class="fav">★</i>` : ""}</b><small>${o.sub}</small></span>${o.badge ?? ""}
    <span class="val"><b>${o.value}</b>${o.unit ? `<small>${o.unit}</small>` : ""}</span></a>${o.extra ?? ""}</li>`;
}

const abc = (a: number, p: number, vs: number) => `${num(a, 1)} APM · ${p.toFixed(2)} PPS<span class="wide"> · ${num(vs, 1)} VS</span>`;

/** The first three, large, lit by their own picture and rank color. */
function podium(items: Item[]): string {
  return `<ol class="podium">${items
    .map(
      (o, i) => `<li class="pod p${i + 1}" style="--c:${getRankStyle(o.tint || "z").fg}">${o.pic.i ? `<img class="glow" src="${esc(getAvatarUrl({ id: o.pic.i, av: o.pic.av }))}" alt="" data-pic data-who="${esc(o.pic.i)}" />` : ""}
      <a href="${link(o.pic.u)}"><span class="place">${o.place}</span>${avatar(o.pic, "lg")}<b class="name">${flag(o.c)}${esc(o.pic.u)}${o.star ? `<i class="fav">★</i>` : ""}</b>
      <span class="val"><b>${o.value}</b>${o.unit ? `<small>${o.unit}</small>` : ""}</span><small class="sub">${o.sub}</small>${o.badge ?? ""}</a>${o.extra ?? ""}</li>`
    )
    .join("")}</ol>`;
}
/** Fills a list whose first three stand on the podium above it. */
function ranked(list: HTMLElement, count: number, item: (i: number) => Item) {
  const top = count >= 3 ? 3 : 0;
  if (top) list.insertAdjacentHTML("beforebegin", podium([0, 1, 2].map(item)));
  endless(list, count - top, (i) => row(item(i + top)));
}

/** Adds rows as the end of the list comes near, so tens of thousands stay light. */
function endless(list: HTMLElement, count: number, html: (i: number) => string, page = 60) {
  let shown = 0;
  const end = document.createElement("li");
  end.className = "end";
  list.replaceChildren(end);
  const more = () => {
    const to = Math.min(count, shown + page);
    let s = "";
    for (; shown < to; shown++) s += html(shown);
    end.insertAdjacentHTML("beforebegin", s);
    if (shown >= count) seen.disconnect();
  };
  const seen = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && more(), { rootMargin: "900px" });
  more();
  if (shown < count) seen.observe(end);
}

interface LeagueView {
  sort: Stat;
  country: string;
  rank: string;
  low: boolean;
  hidden: boolean;
}
const league: LeagueView = { sort: "tr", country: "", rank: "", low: false, hidden: true };

export async function boardPage(el: HTMLElement, id: string, query: URLSearchParams, alive: () => boolean) {
  el.innerHTML = `<nav class="chips scroll" aria-label="순위 종류">${BOARDS.map(([k, label]) => `<a href="#/lb/${k}" class="${k === id ? "on" : ""}">${label}</a>`).join("")}</nav><div class="board">${skeleton(8)}</div>`;
  const on = el.querySelector<HTMLElement>(".chips .on");
  if (on) on.parentElement!.scrollLeft = on.offsetLeft - 60;
  const box = el.querySelector<HTMLElement>(".board")!;
  if (id === "league") {
    if (query.has("rank")) Object.assign(league, { rank: query.get("rank"), country: "", sort: "tr", low: false });
    if (query.has("c")) Object.assign(league, { country: query.get("c"), rank: "", sort: "tr", low: false });
    const f = await loadField();
    if (alive()) leagueBoard(box, f);
  } else if (id === "xp" || id === "ar") {
    const d = await loadUsers(id);
    if (!alive()) return;
    regionBoard(box, d.at, (kr) => {
      const list = kr ? d.kr : d.all;
      return [list.length, (i) => {
        const p = list[i];
        const sub = [`Lv ${num(p.lv)}`, p.g >= 0 ? `${short(p.g)}판` : "", p.h >= 0 ? `${short(p.h)}시간` : ""].filter(Boolean).join(" · ");
        return { place: `${i + 1}`, pic: p, c: p.c, sub, value: id === "xp" ? `Lv ${num(p.lv)}` : num(p.v), unit: id === "xp" ? `${short(p.v)} XP` : "AR" };
      }];
    });
  } else if (id === "s1") {
    const d = await loadSeason1();
    if (!alive()) return;
    box.innerHTML = `<p class="note">시즌 1 최종 순위 300위까지. 닉네임은 그때 이름이라 지금과 다를 수 있어요.</p><ol class="rows"></ol>`;
    ranked(box.querySelector<HTMLElement>("ol.rows")!, d.all.length, (i) => {
      const p = d.all[i];
      return { place: `${p.pl}`, pic: p, c: p.c, tint: p.rk, badge: rankBadge(p.rk), sub: abc(p.a, p.p, p.vs), value: num(p.v), unit: "TR" };
    });
  } else {
    const mode = id as RecordMode;
    const d = await loadRecords(mode);
    if (!alive()) return;
    regionBoard(
      box,
      d.at,
      (kr) => {
        const list = kr ? d.kr : d.all;
        return [list.length, (i) => recordItem(mode, list[i], i)];
      },
      mode.startsWith("zenith") ? "이번 주 기록이에요. 매주 초기화돼요." : ""
    );
  }
}

function recordItem(mode: RecordMode, p: RecordRow, i: number): Item {
  return {
    place: `${i + 1}`,
    cls: p.r ? "has-play" : "",
    pic: p,
    c: p.c,
    sub: `${runLine(mode, p)}${p.m?.length ? `<span class="mods">${mods(p.m)}</span>` : ""}`,
    value: result(mode, p.v),
    extra: playButton(mode, p.r)
  };
}

let korea = false;
function regionBoard(box: HTMLElement, at: string, get: (kr: boolean) => [number, (i: number) => Item], note = "") {
  const draw = () => {
    box.innerHTML = `<div class="bar"><div class="seg"><button data-k="0" class="${korea ? "" : "on"}">세계</button><button data-k="1" class="${korea ? "on" : ""}">한국</button></div><small>${esc(showable(at))} 기준</small></div>
      ${note ? `<p class="note">${note}</p>` : ""}<ol class="rows"></ol>`;
    ranked(box.querySelector<HTMLElement>("ol.rows")!, ...get(korea));
    box.querySelectorAll<HTMLElement>("[data-k]").forEach((b) =>
      b.addEventListener("click", () => {
        korea = b.dataset.k === "1";
        draw();
      })
    );
  };
  draw();
}

const RANKS = ["x+", "x", "u", "ss", "s+", "s", "s-", "a+", "a", "a-", "b+", "b", "b-", "c+", "c", "c-", "d+", "d", "z"];

function leagueBoard(box: HTMLElement, f: Field) {
  const counts = new Map<string, number>();
  for (const c of f.c) if (c) counts.set(c, (counts.get(c) || 0) + 1);
  const countries = [...counts].sort((a, b) => b[1] - a[1]);
  const fav = new Set(stars());

  const draw = () => {
    const values = column(f, league.sort);
    const rows: number[] = [];
    for (let i = 0; i < f.size; i++)
      if ((!league.country || f.c[i] === league.country) && (!league.rank || f.r[i] === league.rank) && (league.hidden || league.rank === "z" || f.r[i] !== "z")) rows.push(i);
    if (league.sort !== "tr") rows.sort((a, b) => values[b] - values[a]);
    // Places within what is listed. Those without an official one do not push the others down.
    const whole = !league.country && !league.rank && league.sort === "tr";
    const guest = (i: number) => f.r[i] === "z" && league.rank !== "z";
    let n = 0;
    let last = 0;
    const nth = new Map<number, string>();
    for (const i of rows) nth.set(i, whole ? placeText(f, i) : guest(i) ? `≈${num((last = Math.max(last, n) + 1))}` : num(++n));
    if (league.low) rows.reverse();
    const open = rows.reduce((s, i) => s + (f.r[i] === "z" ? 1 : 0), 0);
    // The podium is for official places; whoever is above the first stands over it
    let above: number[] = [];
    const top: number[] = [];
    for (const i of rows) if (top.length < 3 && !guest(i)) top.push(i);
    if (!league.low && top.length === 3) {
      above = rows.splice(0, rows.indexOf(top[0]));
      rows.splice(0, rows.length, ...top, ...rows.filter((i) => !top.includes(i)));
    }

    box.innerHTML = `<div class="filters">
        <select data-f="sort" aria-label="정렬">${(Object.keys(STATS) as Stat[]).map((k) => `<option value="${k}" ${k === league.sort ? "selected" : ""}>${STATS[k].label} 순</option>`).join("")}</select>
        <select data-f="country" aria-label="나라"><option value="">모든 나라</option>${countries.map(([c, n]) => `<option value="${esc(c)}" ${c === league.country ? "selected" : ""}>${esc(countryName(c))} (${num(n)})</option>`).join("")}</select>
        <select data-f="rank" aria-label="랭크"><option value="">모든 랭크</option>${RANKS.map((r) => `<option value="${r}" ${r === league.rank ? "selected" : ""}>${r === "z" ? "? (랭크 숨김)" : r.toUpperCase()}</option>`).join("")}</select>
        <button data-low class="${league.low ? "on" : ""}" title="거꾸로">${league.low ? "낮은 순" : "높은 순"}</button>
      </div>
      <div class="bar"><small>${num(above.length + rows.length)}명 · ${esc(showable(f.at))} 기준</small><span><a href="#/map">지도</a><a href="#/league">분포</a></span></div>
      ${league.rank && league.rank !== "z" ? "" : `<label class="toggle"><input type="checkbox" data-hidden ${league.hidden || league.rank === "z" ? "checked" : ""} ${league.rank === "z" ? "disabled" : ""} /><span>? 유저도 보기${open ? ` <b>${num(open)}명</b>` : ""}<small>공식 순위가 없어서 TR로 잡은 예상 순위 ≈</small></span></label>`}
      ${above.length ? `<ol class="rows above"></ol>` : ""}<ol class="rows main"></ol>`;
    const item = (x: number): Item => {
      const me = rowNumbers(f, x);
      const est = f.r[x] === "z";
      const sub = whole ? abc(me.a, me.p, me.vs) : `세계 ${est ? "" : "#"}${placeText(f, x)}<span class="wide"> · ${abc(me.a, me.p, me.vs)}</span>`;
      return { place: nth.get(x)!, cls: est ? "est" : "", pic: { i: f.id(x), u: f.u[x] }, c: f.c[x], tint: est ? f.br[x] : f.r[x], badge: rankBadge(f.r[x]), sub, value: showStat(league.sort, stat(me, league.sort)), unit: STATS[league.sort].label, star: fav.has(f.u[x]) };
    };
    const ol = box.querySelector<HTMLElement>("ol.main")!;
    if (above.length) box.querySelector("ol.above")!.innerHTML = above.map((x) => row(item(x))).join("");
    if (league.low) endless(ol, rows.length, (k) => row(item(rows[k])));
    else ranked(ol, rows.length, (k) => item(rows[k]));
    box.querySelector("[data-hidden]")?.addEventListener("change", () => {
      league.hidden = !league.hidden;
      draw();
    });
    box.querySelectorAll<HTMLSelectElement>("[data-f]").forEach((s) =>
      s.addEventListener("change", () => {
        (league as any)[s.dataset.f!] = s.value;
        draw();
      })
    );
    box.querySelector("[data-low]")!.addEventListener("click", () => {
      league.low = !league.low;
      draw();
    });
  };
  draw();
}

import { APP, APP_NAME, newestApp, updateApp, type App } from "../app";
import { getAvatarUrl, getChProxyUrl, setChProxyUrl } from "../directory";
import { duelRows, namesRow } from "../duel";
import { extractReplayId } from "../presets";
import type { Profile } from "../shape.mjs";
import { columns, lineChart } from "./chart";
import {
  addRecent, hasLive, loadAch, loadAchTop, loadField, loadHome, loadKnown, loadLadder, loadProfile, loadTops, meetMissing, placeText, recents, rowNumbers, showable, stars, stat, STATS,
  type AchMeta, type Field, type Known, type Ladder, type Numbers, type Stat
} from "./data";
import { achValue, ago, avatar, CATEGORIES, countryName, day, esc, flag, MEDALS, MODE_NAME, newsText, num, outcome, rankBadge, result, short, skeleton } from "./format";
import { row } from "./lists";
import { LadderMap } from "./map";
import { failure, replaceOld, type Page } from "./page";

const enc = encodeURIComponent;

// ---------------------------------------------------------------- home

export async function homePage(el: HTMLElement, page: Page) {
  el.innerHTML = `${skeleton(6)}`;
  const [h, tops] = await Promise.all([loadHome(), loadTops().catch(() => null)]);
  if (!page.alive()) return;
  const s = h.stats;
  const tiles: [string, string, string][] = [
    ["전체 계정", short(s.usercount), `하루 +${short(Math.round(s.usercount_delta * 86400))}`],
    ["지금까지 한 판", short(s.gamesplayed), `초당 ${s.gamesplayed_delta.toFixed(1)}판`],
    ["총 플레이 시간", `${short(s.gametime / 3600 / 24 / 365)}년`, "전부 합쳐서"],
    ["놓은 블록", short(s.piecesplaced), ""],
    ["누른 키", short(s.inputs), ""]
  ];
  el.innerHTML = `<section class="lead"><canvas class="lead-gl" aria-hidden="true"></canvas>
      <div class="lead-text"><h1><span class="count">${num(s.rankedcount)}</span>명의 랭커</h1><p>점 하나가 한 명, 색은 랭크. 흰 점은 랭크가 ?인 유저.</p><a class="lead-link" href="#/map">지도 열기</a></div>
      <a class="search-link" href="#/search">${SEARCH}<span>닉네임이나 리플레이 링크</span></a></section>
    ${APP ? `<div class="update-card" hidden></div><button class="play-card"><span><b>테트리오 플레이</b><small>터치 버튼으로 바로 시작</small></span>${PAD}</button>${APP_NAME ? `<p class="app-version">앱 버전 <b>${esc(APP_NAME)}</b><span></span></p>` : ""}` : ""}
    <section class="starred" hidden><h2 class="head">즐겨찾기</h2><div></div></section>
    ${tops ? `<h2 class="head">지금 1위</h2><div class="tops scroll">${tops.list.map((t) => `<a class="top" href="#/lb/${t.m}">${t.i ? `<img class="glow" src="${esc(getAvatarUrl({ id: t.i, av: t.av }))}" alt="" data-pic data-who="${esc(t.i)}" />` : ""}<small>${MODE_NAME[t.m]}${t.m.startsWith("zenith") ? " · 주간" : ""}</small>${avatar(t, "lg")}<em>${t.m === "league" ? num(t.v) : result(t.m, t.v)}</em><b>${flag(t.c)}${esc(t.u)}</b></a>`).join("")}</div>` : ""}
    <div class="links"><a href="#/league"><b>랭크 커트라인과 분포</b><small>랭크별 평균, 나라별 랭커</small></a><a href="#/vs"><b>두 명 비교</b><small>스탯과 예상 승률</small></a></div>
    <section class="block"><div class="act"></div></section>
    <dl class="tiles">${tiles.map(([k, v, n]) => `<div><dt>${k}</dt><dd>${v}</dd><small>${n}</small></div>`).join("")}</dl>
    <h2 class="head">소식</h2><section class="block"><ul class="news">${h.news.slice(0, 40).map((n) => `<li><time>${ago(n[1])}</time>${newsText(n)}</li>`).join("")}</ul></section>
    <p class="note end-note">${esc(showable(h.at))} 기준 · 데이터는 TETRA CHANNEL API, 비공식 팬 사이트</p>`;
  el.querySelector(".play-card")?.addEventListener("click", () => APP!.play());
  if (APP) void offerUpdate(APP, el.querySelector<HTMLElement>(".update-card")!);
  // One value every 30 seconds for two days, newest first
  const end = Date.parse(h.at.replace("Z", ":00Z"));
  const pts: [number, number][] = [];
  for (let i = h.activity.length - 1; i >= 0; i -= 20) pts.push([end - i * 30000, h.activity[i]]);
  const clock = (t: number) => new Date(t).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  lineChart(el.querySelector(".act")!, { title: "활동 중인 유저", sub: "최근 이틀", points: pts, zero: true, h: 120, fmt: (v) => `${num(v)}명`, tick: (v) => num(v), when: clock });
  countUp(el.querySelector(".count")!, s.rankedcount, num);
  let map: LadderMap | null = null;
  let rows = "";
  let asking = Promise.resolve();
  const starred = el.querySelector<HTMLElement>(".starred")!;
  const list = starred.querySelector("div")!;
  /** What needs the ladder: the map and the favourites, as they are now. */
  const ranked = async () => {
    const mine = stars();
    starred.hidden = !mine.length;
    const got = await Promise.all([loadField(), loadKnown()]).catch(() => null);
    if (!got && !rows) failure(list, ranked);
    if (!got) return;
    const [l, known] = got;
    await new Promise((ok) => setTimeout(ok)); // the page first, then tens of thousands of points
    if (!page.alive()) return;
    if (!map) {
      const lead = el.querySelector<HTMLCanvasElement>(".lead-gl")!;
      map = new LadderMap(lead, l, true);
      lead.classList.toggle("ready", map.ok);
    }
    if (map.ok) map.draw(); // it stands still while nobody looks
    const now = `<ol class="rows">${mine.map((u) => ladderRow(l, known, u)).join("")}</ol>`;
    if (now !== rows) list.innerHTML = rows = now;
    // One after the other, so that nobody is asked for twice
    asking = asking.then(() => meetMissing(mine, page.alive, (u, k) => redraw(list, l, k, u))).catch(() => {});
  };
  page.refresh = () => {
    void ranked();
    replaceOld(page, loadHome, h);
  };
  await ranked();
}

export const PAD = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7h10a5 5 0 015 5v2.5a3 3 0 01-5.4 1.8L15.5 15h-7l-1.1 1.3A3 3 0 012 14.5V12a5 5 0 015-5zM7.5 9.5v3M6 11h3M15.5 11h.01M17.5 12.5h.01"/></svg>`;
const SEARCH = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/></svg>`;

/** Runs a number up to its value once. */
export function countUp(el: HTMLElement, to: number, show: (v: number) => string) {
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

/** A player by name, whether or not they are on the ladder. */
function ladderRow(l: Field, known: Map<string, Known>, u: string): string {
  const i = l.row.get(u);
  const k = known.get(u);
  const abc = (a: number, p: number) => `${num(a, 1)} APM · ${p.toFixed(2)} PPS`;
  if (i === undefined && k?.tr && k.tr > 0) return row({ place: "–", pic: k, c: k.c, badge: rankBadge(k.r), sub: abc(k.a, k.p), value: num(k.tr), unit: "TR" });
  if (i === undefined) return row({ place: "–", pic: k || { u }, c: k?.c || "", sub: k?.gp && k.gp < 10 ? `배치 ${k.gp}/10 · ${abc(k.a, k.p)}` : k?.at === 0 ? "" : "리그 순위 없음", value: "" });
  return row({ place: placeText(l, i), cls: l.r[i] === "z" ? "est" : "", pic: k || { i: l.id(i), u }, c: k?.c || l.c[i], badge: rankBadge(l.r[i]), sub: abc(l.a[i], l.p[i]), value: num(l.tr[i]), unit: "TR" });
}

/** Someone just looked up gets their picture where they already stand. */
function redraw(box: HTMLElement, l: Field, known: Map<string, Known>, u: string) {
  box.querySelectorAll(`a[href="#/u/${enc(u)}"]`).forEach((a) => ((a.closest("li") as HTMLElement).outerHTML = ladderRow(l, known, u)));
}

// ---------------------------------------------------------------- search

/** Names that start with the text come first, then names that contain it; both in ladder order. */
function find(l: Ladder, others: string[], q: string, max: number): string[] {
  const starts: string[] = [];
  const inside: string[] = [];
  for (const names of [l.u, others])
    for (const u of names) {
      if (u.startsWith(q)) starts.push(u);
      else if (inside.length < max && u.includes(q)) inside.push(u);
      if (starts.length >= max) break;
    }
  return [...new Set([...(starts.includes(q) ? [q] : []), ...starts, ...inside])].slice(0, max);
}
async function everyone(): Promise<[Field, string[], Map<string, Known>]> {
  const [l, known] = await Promise.all([loadField(), loadKnown()]);
  return [l, [...known.keys()].filter((u) => !l.row.has(u)), known];
}
const clean = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");

export async function searchPage(el: HTMLElement, page: Page) {
  el.innerHTML = `<form class="search" role="search"><input type="search" placeholder="닉네임 또는 리플레이 링크" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" aria-label="닉네임 또는 리플레이 링크" /></form><div class="found"></div>
    <details class="card live" ${APP ? "hidden" : ""}><summary>모든 유저 실시간 조회 ${hasLive() ? "<b>켜짐</b>" : "(선택 설정)"}</summary>
      <p class="note">공식 API는 다른 사이트에서 바로 못 불러요. 개인 중계 서버(무료 Cloudflare Worker)를 만들어 주소를 넣으면 랭크 없는 유저까지 그 자리에서 조회돼요. 만드는 법은 <a href="https://github.com/Synow1/ttr-replay/blob/main/worker/ch-proxy.js" target="_blank" rel="noopener noreferrer">이 파일</a> 맨 위에 있어요.</p>
      <form class="proxy"><input type="url" placeholder="https://….workers.dev" value="${esc(getChProxyUrl())}" aria-label="중계 서버 주소" /><button class="btn">저장</button></form></details>`;
  const input = el.querySelector<HTMLInputElement>("input[type=search]")!;
  input.value = page.state.typed ?? "";
  const out = el.querySelector<HTMLElement>(".found")!;
  if (matchMedia("(pointer: fine)").matches) input.focus();
  el.querySelector(".proxy")!.addEventListener("submit", (e) => {
    e.preventDefault();
    setChProxyUrl(el.querySelector<HTMLInputElement>(".proxy input")!.value);
    el.querySelector(".live summary")!.innerHTML = `모든 유저 실시간 조회 ${hasLive() ? "<b>켜짐</b>" : "(선택 설정)"}`;
  });
  // Enter may come before the list of players does; it then counts once that is there
  let ready = false;
  let sent = false;
  const open = () => {
    const first = out.querySelector<HTMLAnchorElement>("a[href]");
    if (input.value.trim() && first) location.href = first.href;
  };
  el.querySelector(".search")!.addEventListener("submit", (e) => {
    e.preventDefault();
    if (ready) open();
    else sent = true;
  });
  const [l, others, before] = await everyone();
  if (!page.alive()) return;
  let known = before;
  const draw = () => {
    const raw = (page.state.typed = input.value.trim());
    const id = /R:|[?&]r=/i.test(raw) ? extractReplayId(raw) : null;
    if (id) {
      out.innerHTML = `<a class="card goto" href="watch.html#R:${enc(id)}"><b>▶ 리플레이 열기</b><small>${esc(id)}</small></a>`;
      return;
    }
    const q = clean(raw);
    if (!q) {
      const block = (title: string, names: string[]) => (names.length ? `<h2 class="head">${title}</h2><ol class="rows">${names.map((u) => ladderRow(l, known, u)).join("")}</ol>` : "");
      out.innerHTML = block("즐겨찾기", stars()) + block("최근 본 유저", recents()) || `<p class="note pad">유저 ${num(l.size)}명 중에서 찾아요.</p>`;
      return;
    }
    const hits = find(l, others, q, 40);
    out.innerHTML = `<ol class="rows">${hits.map((u) => ladderRow(l, known, u)).join("")}</ol>${hits.includes(q) ? "" : `<p class="note pad"><a href="#/u/${enc(q)}">${esc(q)}</a> 이름 그대로 열기</p>`}`;
  };
  input.addEventListener("input", draw);
  draw();
  page.refresh = () => void loadKnown().then((k) => ((known = k), draw())); // someone was looked at or given a star
  ready = true;
  if (sent) open();
  void meetMissing([...stars(), ...recents()], page.alive, (u, k) => ((known = k), redraw(out, l, k, u)));
}

// ---------------------------------------------------------------- league overview

export async function leaguePage(el: HTMLElement, page: Page) {
  el.innerHTML = `${skeleton(6)}`;
  const [h, l] = await Promise.all([loadHome(), loadLadder()]);
  if (!page.alive()) return;
  const ranks = Object.entries(h.ranks).filter(([k, v]) => k !== "total" && v.count).sort((a, b) => b[1].tr - a[1].tr);
  const total = h.stats.rankedcount;
  const step = 500;
  const bins = Array.from({ length: 50 }, (_, i) => ({ label: `${num(i * step)}~${num((i + 1) * step)} TR`, v: 0, text: "" }));
  for (const t of l.tr) bins[Math.min(49, Math.floor(t / step))].v++;
  for (const b of bins) b.text = `${num(b.v)}명`;
  const by = new Map<string, { n: number; top: number; tr: number }>();
  l.c.forEach((c, i) => {
    if (!c) return;
    const x = by.get(c) || { n: 0, top: 0, tr: 0 };
    x.n++;
    x.tr += l.tr[i];
    if (i < 1000) x.top++;
    by.set(c, x);
  });
  const countries = [...by].sort((a, b) => b[1].n - a[1].n);
  const mostTop = [...by].sort((a, b) => b[1].top - a[1].top).slice(0, 12);
  const list = (rows: typeof countries, val: (x: { n: number; top: number; tr: number }) => number) => {
    const max = Math.max(...rows.map(([, x]) => val(x)));
    return `<ul class="hbars">${rows.map(([c, x]) => `<li><a href="#/lb/league?c=${c}"><span>${flag(c)}${esc(countryName(c))}</span><i><u style="width:${((val(x) / max) * 100).toFixed(1)}%"></u></i><b>${num(val(x))}</b></a></li>`).join("")}</ul>`;
  };
  el.innerHTML = `<h1 class="page">테트라 리그 한눈에</h1>
    <section class="card"><h2>랭크별 커트라인이랑 평균</h2><div class="table"><table><thead><tr><th>랭크</th><th>커트라인</th><th>상위</th><th>APM</th><th>PPS</th><th>VS</th><th>인원</th></tr></thead>
      <tbody>${ranks.map(([r, v]) => `<tr><th><a href="#/lb/league?rank=${enc(r)}">${rankBadge(r)}</a></th><td><b>${num(v.tr)}</b></td><td>${(v.percentile * 100).toFixed(1).replace(/\.0$/, "")}%</td><td>${num(v.apm, 1)}</td><td>${v.pps.toFixed(2)}</td><td>${num(v.vs, 1)}</td><td>${num(v.count)}</td></tr>`).join("")}</tbody></table></div>
      <p class="note">커트라인은 지금 그 랭크 맨 아래 TR이라 계속 움직여요. 랭크를 누르면 그 랭크 유저만 보여요.</p></section>
    <section class="card dist"></section>
    <section class="card"><h2>랭커가 많은 나라</h2>${list(countries.slice(0, 12), (x) => x.n)}</section>
    <section class="card"><h2>상위 1000위에 많은 나라</h2>${list(mostTop, (x) => x.top)}</section>
    <p class="note end-note">랭크 있는 유저 ${num(total)}명 · ${esc(showable(l.at))} 기준</p>`;
  columns(el.querySelector(".dist")!, "TR 분포", "500 TR씩, 눌러서 보기", bins);
}

// ---------------------------------------------------------------- achievements

export async function achPage(el: HTMLElement, page: Page) {
  el.innerHTML = `${skeleton(6)}`;
  const { list, at } = await loadAch();
  if (!page.alive()) return;
  el.innerHTML = `<h1 class="page">업적 <small>${list.length}개</small></h1>${CATEGORIES.map(([c, title]) => {
    const rows = list.filter((m) => m.category === c).sort((a, b) => a.o - b.o);
    return rows.length
      ? `<h2 class="head">${title}</h2><div class="ach-list">${rows.map((m) => `<a class="ach" href="#/ach/${m.k}"><span><b>${esc(m.name)}${m.event_past ? ` <small>종료</small>` : ""}</b><small>${esc(m.object || m.desc)}</small></span><span class="val">${m.first?.[0] ? `<b>${achValue(m, m.first[0][1], m.first[0][2])}</b><small>1위 ${esc(m.first[0][0])}</small>` : `<small>${num(m.total)}명</small>`}</span></a>`).join("")}</div>`
      : "";
  }).join("")}<p class="note end-note">${esc(showable(at))} 기준</p>`;
}

const LEVELS: [string, number][] = [["diamond", 5], ["platinum", 4], ["gold", 3], ["silver", 2], ["bronze", 1]];
function cutoffs(m: AchMeta): string {
  const c = m.cut;
  if (!c || m.rt === 2 || !LEVELS.some(([k]) => k in c)) return "";
  // Quick play medals go by height
  const goal = (v: number | null) => (v == null ? "기록만 있으면" : m.rt === 3 ? `${num(v)}m` : achValue(m, v, null));
  return `<section class="card"><h2>메달 기준</h2><ul class="cuts">${LEVELS.map(([k, r]) => (k in c ? `<li><i class="medal ${k}"></i><span>${MEDALS[r][1]}</span><b>${goal(c[k])}</b><small>${c[`${k}_count`] ? `${num(c[`${k}_count`])}명` : ""}</small></li>` : "")).join("")}</ul></section>`;
}

export async function achOnePage(el: HTMLElement, k: number, page: Page) {
  el.innerHTML = `${skeleton(6)}`;
  const m = (await loadAch()).list.find((x) => x.k === k);
  if (!m) {
    if (page.alive()) el.innerHTML = `<div class="empty"><p>이런 업적이 없어요.</p><a class="btn" href="#/ach">업적 목록</a></div>`;
    return;
  }
  let lost = false;
  const top = m.nolb ? null : await loadAchTop(k).catch(() => ((lost = true), null));
  if (!page.alive()) return;
  el.innerHTML = `<h1 class="page">${esc(m.name)}</h1><section class="card"><p>${esc(m.object || "")}</p>${m.desc && m.desc !== m.object ? `<p class="note">${esc(m.desc)}</p>` : ""}<p class="note">가진 사람 ${num(m.total)}명${m.event_past ? " · 끝난 이벤트" : ""}</p></section>
    ${cutoffs(m)}
    ${top?.top.length ? `<h2 class="head">순위 ${top.top.length}위까지</h2><ol class="rows">${top.top.map((p, i) => row({ place: `${i + 1}`, pic: p, c: p.c, sub: day(p.t), value: achValue(m, p.v, p.a) })).join("")}</ol><p class="note end-note">${esc(showable(top.at))} 기준</p>` : lost ? `<div class="rest"></div>` : `<p class="note pad">순위가 없는 업적이에요.</p>`}`;
  if (lost) failure(el.querySelector(".rest")!, page.redraw, "순위를 불러오지 못했어요");
}

// ---------------------------------------------------------------- comparison

interface Side {
  name: string;
  c: string;
  rank: string;
  me: Numbers;
  gl: number;
  rd: number;
  p: Profile | null;
  i: string;
}
/** null: no league record. Throws when that could not be found out. */
async function side(name: string, l: Ladder, alive: () => boolean): Promise<Side | null> {
  const i = l.row.get(name);
  const x = await loadProfile(name, alive, false).catch((err) => {
    if (i === undefined) throw err;
    return null;
  });
  if (x?.failed.has("sum") && i === undefined) throw new Error(`${name} could not be fetched`);
  const p = x && !x.failed.has("sum") ? x.p : null;
  const g = p?.league;
  if (g?.gp && g.tr > 0) return { name, c: p!.c, rank: g.r, me: { tr: g.tr, a: g.a || 0, p: g.p || 0, vs: g.vs || 0, gx: g.gx, gp: g.gp, gw: g.gw, lv: p!.lv, ar: p!.ar }, gl: g.gl, rd: g.rd, p, i: p!.id };
  return i === undefined ? null : { name, c: l.c[i], rank: l.r[i], me: rowNumbers(l, i), gl: l.gl[i], rd: l.rd[i], p, i: l.id(i) };
}

const TURNED = { win: "loss", loss: "win", none: "none" } as const;

/** Expected score between two Glicko ratings, each with its own uncertainty. */
export function winChance(a: { gl: number; rd: number }, b: { gl: number; rd: number }): number {
  const q = Math.LN10 / 400;
  const g = 1 / Math.sqrt(1 + (3 * q * q * (a.rd ** 2 + b.rd ** 2)) / Math.PI ** 2);
  return 1 / (1 + 10 ** ((-g * (a.gl - b.gl)) / 400));
}

export async function vsPage(el: HTMLElement, a: string, b: string, page: Page) {
  const names = [clean(a), clean(b)];
  el.innerHTML = `<h1 class="page">두 명 비교</h1><form class="pick">${names.map((n, i) => `<label><i class="key-dot" style="background:var(--p${i + 1})"></i><input list="vs-names" value="${esc(n)}" placeholder="닉네임" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="${i + 1}번째 닉네임" /></label>`).join("<b>vs</b>")}<button class="btn primary">비교</button><datalist id="vs-names"></datalist></form><div class="versus"></div>`;
  const inputs = [...el.querySelectorAll<HTMLInputElement>(".pick input")];
  el.querySelector(".pick")!.addEventListener("submit", (e) => {
    e.preventDefault();
    location.hash = `#/vs/${inputs.map((x) => enc(clean(x.value))).join("/")}`;
  });
  const [l, others] = await everyone();
  if (!page.alive()) return;
  const options = el.querySelector("datalist")!;
  for (const x of inputs)
    x.addEventListener("input", () => {
      const q = clean(x.value);
      options.innerHTML = q ? find(l, others, q, 12).map((u) => `<option value="${esc(u)}"></option>`).join("") : "";
    });
  const out = el.querySelector<HTMLElement>(".versus")!;
  if (!names[0] || !names[1]) {
    const pool = [...new Set([...stars(), ...recents()])].filter((u) => !names.includes(u)).slice(0, 12);
    out.innerHTML = `<p class="note pad">비교할 두 명을 적어 주세요.</p>${pool.length ? `<div class="chips">${pool.map((u) => `<button data-u="${esc(u)}">${esc(u)}</button>`).join("")}</div>` : ""}`;
    out.querySelectorAll<HTMLElement>("[data-u]").forEach((x) =>
      x.addEventListener("click", () => {
        const empty = inputs.find((i) => !i.value) || inputs[1];
        empty.value = x.dataset.u!;
      })
    );
    return;
  }
  out.innerHTML = `${skeleton(6)}`;
  const lost: string[] = [];
  const sides = await Promise.all(names.map((n) => side(n, l, page.alive).catch(() => (lost.push(n), null))));
  if (!page.alive()) return;
  if (lost.length) return failure(out, page.redraw, `${lost.map(esc).join(", ")}: 지금은 불러오지 못했어요`);
  const gone = names.filter((_, i) => !sides[i]);
  if (gone.length) {
    out.innerHTML = `<p class="note pad">${gone.map(esc).join(", ")}: 리그 기록을 못 찾았어요.</p>`;
    return;
  }
  const [x, y] = sides as [Side, Side];
  names.forEach(addRecent);
  const w = winChance(x, y);
  const keys: Stat[] = ["tr", "a", "p", "vs", "app", "dss", "gx", "win", "gp", "lv", "ar"];
  const rows = keys.map((k) => ({ label: STATS[k].label, hint: STATS[k].hint, d: STATS[k].d, unit: STATS[k].unit, flat: k === "gp", v: [stat(x.me, k), stat(y.me, k)] }));
  const solo = x.p && y.p
    ? (["40l", "blitz"] as const).flatMap((m) => {
        const v = [x.p!.modes[m]?.cur?.v ?? null, y.p!.modes[m]?.cur?.v ?? null];
        if (v.every((z) => z == null)) return [];
        return [{ label: MODE_NAME[m], hint: "최고 기록", low: m === "40l", d: m === "40l" ? 3 : 0, unit: m === "40l" ? "초" : "", v: m === "40l" ? v.map((z) => (z == null ? null : z / 1000)) : v }];
      })
    : [];
  const met = (x.p?.recent || []).filter((m) => m.o === y.name).map(outcome).concat(x.p ? [] : (y.p?.recent || []).filter((m) => m.o === x.name).map((m) => TURNED[outcome(m)]));
  out.innerHTML = `<section class="card"><div class="heads">${[x, y].map((s) => `<a href="#/u/${enc(s.name)}">${avatar({ i: s.i, av: s.p?.av }, "lg")}<b>${flag(s.c)}${esc(s.name)}</b>${rankBadge(s.rank)}</a>`).join("")}</div>
      <div class="chance"><b>${(w * 100).toFixed(0)}%</b><span>예상 승률</span><b>${(100 - Number((w * 100).toFixed(0)))}%</b></div>
      <div class="split"><i style="width:${(w * 100).toFixed(1)}%;background:var(--p1)"></i><i style="flex:1;background:var(--p2)"></i></div>
      <p class="note">Glicko 레이팅(${num(x.gl)}±${Math.round(x.rd)}, ${num(y.gl)}±${Math.round(y.rd)})으로 계산한 한 경기 추정이에요. 공식 수치 아님.</p>
      ${met.length ? `<p class="note">최근 맞대결: ${esc(x.name)} ${met.filter((m) => m === "win").length}승 ${met.filter((m) => m === "loss").length}패</p>` : ""}</section>
    <section class="card">${namesRow(names)}${duelRows([...rows, ...solo])}</section>`;
}

async function offerUpdate(app: App, card: HTMLElement) {
  const v = await newestApp();
  if (!v || !card.isConnected) return;
  const newer = v.code > app.version();
  const said = card.parentElement!.querySelector(".app-version span");
  if (said) said.textContent = newer ? ` · 새 버전 ${v.name} 나옴` : " · 최신";
  if (!newer) return;
  card.innerHTML = `<b>새 버전 ${esc(v.name)}</b><ul>${v.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul><button class="btn primary">업데이트</button>`;
  const b = card.querySelector("button")!;
  b.addEventListener("click", () => updateApp(app, (t) => (b.textContent = t)));
  card.hidden = false;
}

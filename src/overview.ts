import type { Pace } from "./analysis";
import { countryToFlag, getAvatarUrl, getRankIconUrl, getRankStyle, isRankIconReady } from "./directory";
import { esc } from "./duel";
import { firstTo, type MatchInfo, type MatchPlayer, type Three } from "./match";
import { result } from "./channel/format";
import { paceHtml } from "./pace";
import { BUNDLED, type RecentReplayItem } from "./presets";
import { clock, derived, MEANING } from "./replay";
import { standingOf, type Standing } from "./standing";

// What a match was, before it is played: who against whom, how it went, round by round. The site's match page and the
// viewer's sheet both show this.

export const MODE_NAMES: Record<string, string> = {
  league: "TETRA LEAGUE", custom: "CUSTOM GAME", "40l": "40 LINES", blitz: "BLITZ", zen: "ZEN", zenith: "QUICK PLAY", zenithex: "EXPERT QUICK PLAY"
};
const KOREAN: Record<string, string> = { league: "테트라 리그", "40l": "40라인", blitz: "블리츠", zenith: "퀵플레이", zenithex: "엑스퍼트 퀵플레이", zen: "젠" };
/** As TETR.IO writes it on the screen. */
export const modeName = (mode: string, players: number) => MODE_NAMES[mode] || (players > 1 ? "VERSUS" : mode.toUpperCase());
/** As the rest of the site calls it. */
export const modeKorean = (mode: string, players: number) => KOREAN[mode] || (players > 1 ? "커스텀 경기" : mode);

export const picture = (p: { id: string; av?: number }) =>
  BUNDLED || !p.id || p.id === "solo" ? "" : `<span class="face"><img src="${esc(getAvatarUrl(p))}" alt="" decoding="async" data-pic data-who="${esc(p.id)}" /></span>`;
export const trText = (s: { tr: number }) => Math.round(s.tr).toLocaleString();

const when = (ts: string) => {
  const d = new Date(ts);
  return Number.isNaN(+d) ? "" : d.toLocaleString("ko-KR", { year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
};
const long = (sec: number) => (sec < 60 ? `${Math.round(sec)}초` : `${Math.floor(sec / 60)}분 ${Math.round(sec % 60)}초`);
const rankText = (rank: string) => {
  const st = getRankStyle(rank);
  const src = getRankIconUrl(rank);
  const img = src ? `<img class="rank-img" src="${esc(src)}" alt="" decoding="async" data-pic data-rank-img />` : "";
  return `<b class="mt-rank${isRankIconReady(src) ? " has-img" : ""}" style="color:${st.fg}" aria-label="${esc(st.label)}"><span class="rank-txt" aria-hidden="true">${st.label}</span>${img}</b>`;
};
const tier = (place: number) => (place < 1 ? "" : place === 1 ? "pl1" : place <= 10 ? "pl10" : place <= 100 ? "pl100" : "");

/** Rank and TR as they were after the match; where that is not known, fill() puts today's there, and says so. */
function standing(p: MatchPlayer): string {
  const g = p.league;
  if (g === null) return `${rankText("z")}<span>배치 중</span>`;
  if (!g) return "";
  const d = g.was ? g.tr - g.was : 0;
  return `${rankText(g.rank)}<span><b>${trText(g)}</b> TR</span>${
    g.was ? `<span class="${Math.abs(d) < 0.05 ? "" : d > 0 ? "up" : "down"}">${Math.abs(d) < 0.05 ? "±0" : `${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(1)}`}</span>` : ""
  }${g.place > 0 ? `<span class="${tier(g.place)}">${g.place.toLocaleString()}위</span>` : ""}`;
}

function player(p: MatchPlayer, i: number, link: boolean, won = false): string {
  const inside = `${picture(p)}<strong>${countryToFlag(p.c)} ${esc(p.name)}</strong>${p.then ? `<small class="mt-then">그때 닉 ${esc(p.then)}</small>` : ""}`;
  return `<div class="mt-player p${i + 1} ${won ? "won" : ""}" data-i="${i}">
    ${link && p.id !== "solo" ? `<a href="./#/u/${encodeURIComponent(p.name)}">${inside}</a>` : `<div>${inside}</div>`}
    <div class="mt-stand num">${standing(p)}</div></div>`;
}

/** What the match did to their ratings, as on TETR.IO's own page of it. RD is only how sure the rating is: neither good nor bad. */
function moves(who: MatchPlayer[]): string {
  if (!who.some((p) => p.league?.more)) return "";
  type Line = { was: number | null; is: number } | null;
  const lines: [label: string, d: number, better: 1 | -1 | 0, get: (g: NonNullable<MatchPlayer["league"]>) => Line | undefined][] = [
    ["TR", 1, 1, (g) => ({ was: g.was || null, is: g.tr })],
    ["Glicko", 0, 1, (g) => g.more && { was: g.more[0]?.gl ?? null, is: g.more[1].gl }],
    ["RD", 1, 0, (g) => g.more && { was: g.more[0]?.rd ?? null, is: g.more[1].rd }],
    ["순위", 0, -1, (g) => (g.more?.[1].place ? { was: g.more[0]?.place || null, is: g.more[1].place } : null)]
  ];
  const text = (v: number, d: number) => v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  const side = (p: MatchPlayer, [, d, better, get]: (typeof lines)[number]) => {
    const x = p.league ? get(p.league) : null;
    if (!x) return `<span class="mt-move"><b>—</b></span>`;
    const by = x.was == null ? null : Number((x.is - x.was).toFixed(d));
    const size = by == null ? "" : text(Math.abs(by), d);
    const change = by == null ? text(x.is, d) : !by ? "±0" : better < 0 ? `${by < 0 ? "▲" : "▼"}${size}` : `${by > 0 ? "+" : "−"}${size}`;
    return `<span class="mt-move"><b class="${by && better ? (by * better > 0 ? "up" : "down") : ""}">${change}</b><small>${x.was == null ? "처음 받은 값" : by ? `${text(x.was, d)} → ${text(x.is, d)}` : text(x.is, d)}</small></span>`;
  };
  return `<div class="mt-moves num"><div class="mt-h"><b>레이팅 변동</b></div>${lines.map((l) => `<div class="mt-stat">${side(who[0], l)}<span class="mt-label">${l[0]}</span>${side(who[1], l)}</div>`).join("")}</div>`;
}

const STATS: [label: string, d: number, get: (v: Three) => number][] = [
  ["APM", 1, (v) => v[0]],
  ["PPS", 2, (v) => v[1]],
  ["VS", 1, (v) => v[2]],
  ["APP", 3, (v) => derived({ apm: v[0], pps: v[1], vs: v[2] }).app],
  ["DS/S", 3, (v) => derived({ apm: v[0], pps: v[1], vs: v[2] }).dss]
];

export interface OverviewOptions {
  link: boolean; // names lead to the players' pages
  plays: boolean; // rounds can be started from
}

export function overviewHtml(m: MatchInfo, { link, plays }: OverviewOptions): string {
  const { who, rounds } = m;
  const ft = firstTo(m);
  const total = rounds?.reduce((a, r) => a + r.sec, 0) ?? 0;
  const head = `<div class="mt-mode"><b>${esc(modeKorean(m.mode, who.length))}${ft ? ` · ${ft}선승` : ""}</b><small>${esc(when(m.t))}</small></div>`;

  if (who.length < 2) {
    const n = m.solo;
    if (!n) return head;
    const cells: [string, string][] = [
      ["PPS", n.pps.toFixed(2)],
      ["블록", `${n.pieces}`],
      ["입력", `${n.inputs}`],
      ["KPP", (n.pieces ? n.inputs / n.pieces : 0).toFixed(2)],
      ["피네스", `${(n.pieces ? (n.perfect / n.pieces) * 100 : 0).toFixed(1)}%`],
      ["실수", `${n.faults}`],
      ["쿼드", `${n.clears.quads || 0}`],
      ["최대 B2B", `${n.b2b}`]
    ];
    return `<div class="mt-top solo">${head}${player(who[0], 0, link)}<b class="mt-time num">${clock(n.sec).join("")}</b></div>
      <div class="ov-cells">${cells.map(([k, v]) => `<div ${MEANING[k] ? `data-about="${k}"` : ""}><small>${k}</small><b class="num">${v}</b></div>`).join("")}</div>
      ${m.mode === "40l" ? `<div id="ovPace" class="pace-box"></div>` : ""}`;
  }

  const [a, b] = who;
  const score = `<div class="mt-score num" aria-label="${a.wins} 대 ${b.wins}"><b class="${a.wins < b.wins ? "less" : ""}">${a.wins}</b><i></i><b class="${b.wins < a.wins ? "less" : ""}">${b.wins}</b></div>`;
  const stats = STATS.map(([label, d, get]) => {
    const [x, y] = who.map((p) => (p.v ? get(p.v) : null));
    const text = (v: number | null) => (v == null ? "—" : v.toFixed(d));
    const max = Math.max(x ?? 0, y ?? 0, 1e-9);
    const same = text(x) === text(y);
    const side = (v: number | null, other: number | null, i: number) =>
      `<span class="mt-num ${same || (v ?? 0) > (other ?? 0) ? "" : "less"}"><b class="num">${text(v)}</b><small class="num" data-usual="${i}:${label}"></small></span>`;
    return `<div class="mt-stat" data-about="${label}">${side(x, y, 0)}<span class="mt-label">${label}</span>${side(y, x, 1)}
      <div class="mt-bars">${[x, y].map((v, i) => `<i class="p${i + 1} ${same || (v ?? 0) >= max ? "" : "less"}" style="--w:${(((v ?? 0) / max) * 100).toFixed(1)}%"></i>`).join("")}</div></div>`;
  }).join("");

  const count = [0, 0];
  const longest = Math.max(1, ...(rounds ?? []).map((r) => r.sec));
  const tag = plays ? "button" : "div";
  const flow: string[] = [];
  const list = (rounds ?? []).map((r, k) => {
    if (r.won >= 0) count[r.won]++;
    flow.push(`<i class="${r.won >= 0 ? `p${r.won + 1}` : ""}" style="flex-grow:${Math.max(r.sec, longest / 5).toFixed(1)}"><b>${r.won >= 0 ? count[r.won] : "–"}</b></i>`);
    const three = (i: 0 | 1) => {
      const v = r.v[i];
      const cells = [v?.[1].toFixed(2), v?.[0].toFixed(0), v?.[2].toFixed(0)].map((t, n) => `<span class="${n ? "" : "first"}">${t ?? "—"}</span>`);
      return `<span class="mt-three ${r.won === i ? "won" : ""}">${(i ? cells.reverse() : cells).join("")}</span>`;
    };
    return `<${tag} class="mt-round w${r.won + 1} num" ${plays ? `data-round="${k}" aria-label="${k + 1}라운드부터 보기${r.won >= 0 ? `, ${esc(who[r.won].name)} 승` : ""}"` : ""}>
      ${three(0)}<span class="mt-mid"><b>${count[0]} : ${count[1]}</b><small>${clock(r.sec)[0]}</small></span>${three(1)}</${tag}>`;
  });
  return `<section class="mt-top">${head}<div class="mt-vs">${player(a, 0, link, a.wins > b.wins)}${score}${player(b, 1, link, b.wins > a.wins)}</div></section>
    <section class="mt-stats">${stats}<p class="mt-note" hidden>작은 숫자는 지금 리그 평균</p>${moves(who)}</section>
    <section class="mt-rounds">${
      rounds?.length
        ? `<div class="mt-h"><b>라운드</b><small>${long(total)}${plays ? " · 누르면 거기부터 봐요" : ""}</small></div>
          <div class="mt-flow num" aria-hidden="true">${flow.join("")}</div>
          <div class="mt-round mt-cols" aria-hidden="true"><span class="mt-three"><span>PPS</span><span>APM</span><span>VS</span></span><span></span><span class="mt-three"><span>VS</span><span>APM</span><span>PPS</span></span></div>
          ${list.join("")}`
        : ""
    }</section>`;
}

/** How the two usually play, and where they stand if the match does not say: that comes from elsewhere, a moment later. */
export function fillStandings(box: HTMLElement, m: MatchInfo) {
  m.who.forEach((p, i) => {
    if (p.id === "solo") return;
    void standingOf(p.id, p.name).then((s) => {
      const at = box.querySelector(`[data-i="${i}"] .mt-stand`);
      if (!s || !at) return;
      if (p.league === undefined) at.innerHTML = now(s);
      // Beside a solo run these would look like its own numbers
      if (m.who.length < 2 || !s.pps) return;
      for (const [label, d, get] of STATS) box.querySelector(`[data-usual="${i}:${label}"]`)!.textContent = get([s.apm, s.pps, s.vs]).toFixed(d);
      box.querySelector<HTMLElement>(".mt-note")!.hidden = false;
    });
  });
}
/** Where a run was slow. That takes a moment to work out, and is left out if it cannot be. */
export async function fillPace(box: HTMLElement, pace: () => Promise<Pace | null>, start: (frame: number) => void) {
  const at = box.querySelector("#ovPace");
  if (!at) return;
  const p = await pace().catch(() => null);
  if (!p) return at.remove();
  at.innerHTML = paceHtml(p);
  at.querySelectorAll<HTMLElement>("[data-at]").forEach((b) => b.addEventListener("click", () => start(Number(b.dataset.at))));
}

/** Its line in the list of matches seen lately. */
export function recentItem(m: MatchInfo): RecentReplayItem {
  const [a, b] = m.who;
  return {
    id: m.id,
    title: b ? `${a.name} vs ${b.name}` : `${a.name} · ${modeKorean(m.mode, 1)}`,
    score: b ? `${a.wins} - ${b.wins}` : m.mode === "40l" && m.solo ? result("40l", m.solo.sec * 1000) : "",
    date: m.t.slice(0, 10),
    ts: Date.now()
  };
}

const now = (s: Standing) =>
  `<span>지금</span>` + rankText(s.rank) + (s.tr ? `<span><b>${trText(s)}</b> TR</span>${s.place ? `<span>${s.place}</span>` : ""}` : `<span>${s.games && s.games < 10 ? `배치 ${s.games}/10` : "TR 없음"}</span>`);

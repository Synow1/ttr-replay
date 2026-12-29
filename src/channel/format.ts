import { countryToFlag, getAvatarUrl, getRankIconUrl, getRankStyle, isRankIconReady } from "../directory";
import { esc } from "../duel";
import { DESKTOP, officialLink, officialUrl } from "../official";
import { loadRenderSettings } from "../presets";
import type { Match, Run } from "../shape.mjs";
import { digits, placeOf, topShare, STATS, type AchMeta, type Ladder, type RecordMode, type Stat } from "./data";

export { esc };

// Made once per number of decimals: toLocaleString with options is slow enough to feel in a long list
const plain: Intl.NumberFormat[] = [];
export const num = (v: number, d = 0) => (plain[d] ??= new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })).format(v);
export const showStat = (k: Stat, v: number) => (v ? `${num(v, digits(k, v))}${STATS[k].unit ?? ""}` : "—");

/** TETRA CHANNEL's own colours for a place: the first violet, up to 10 gold, up to 100 silver. */
export const tier = (place: number) => (place < 1 ? "" : place === 1 ? "pl1" : place <= 10 ? "pl10" : place <= 100 ? "pl100" : "");
/** "세계 7위", on its colour within the first hundred. */
export const placeTag = (place: number, before = "세계 ") => `<span class="${tier(place) && `pl ${tier(place)}`}">${before}${num(place)}위</span>`;
/** How one number stands among everyone with a rank: a line as long as the share it beats, then the place itself within the
 *  first hundred or a share. For those without a rank (`open`) it is only what it would be: "≈", and without the colours of a place. */
export function among(l: Ladder, k: Stat, v: number, own?: string, open = false): string {
  if (!v || !l.size) return "<em></em>";
  const place = placeOf(l, k, v, own);
  const share = topShare(l, k, v, own);
  const color = open ? "" : tier(place);
  // Many games are neither good nor bad
  const line = k === "gp" ? "" : `<i class="reach ${color}"><i style="width:${Math.max(2, 100 - share).toFixed(1)}%"></i></i>`;
  return `${line}<em class="${color}">${open ? "≈" : ""}${place <= 100 ? `${place}위` : topText(share)}</em>`;
}

export const topText = (v: number) => `상위 ${v < 0.001 ? v.toFixed(4) : v < 0.1 ? v.toFixed(3) : v < 10 ? v.toFixed(1) : Math.round(v)}%`;

/** The share of all with a record who are not behind this place. 0 when unknown: Quick Play counts from Monday 0:00 UTC anew. */
export function recordShare(mode: RecordMode, place: number, at: string, total?: [count: number, at: string]): number {
  if (!total || !(place > 0) || place > total[0]) return 0;
  const week = (t: string) => Math.floor((Date.parse(t) / 86400000 - 4) / 7);
  return mode.startsWith("zenith") && week(at) !== week(total[1]) ? 0 : (place / total[0]) * 100;
}

export function short(v: number): string {
  if (v >= 1e8) return `${num(v / 1e8, v >= 1e10 ? 0 : 1)}억`;
  if (v >= 1e4) return `${num(v / 1e4, v >= 1e6 ? 0 : 1)}만`;
  return num(v);
}

/** 15.938, 1:02.345 */
export function duration(ms: number, d = 3): string {
  const s = ms / 1000;
  const m = Math.floor(s / 60);
  return m ? `${m}:${(s - m * 60).toFixed(d).padStart(d ? 3 + d : 2, "0")}` : s.toFixed(d);
}
export function minutes(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function ago(ts: string): string {
  const s = (Date.now() - Date.parse(ts)) / 1000;
  if (!Number.isFinite(s)) return "";
  if (s < 90) return "방금";
  if (s < 3600) return `${Math.round(s / 60)}분 전`;
  if (s < 86400) return `${Math.round(s / 3600)}시간 전`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)}일 전`;
  return day(ts);
}
/** The exact time, for a mouse that rests on "3일 전". */
export const exact = (ts: string) => `title="${new Date(ts).toLocaleString("ko-KR", { dateStyle: "long", timeStyle: "short" })}"`;
export function day(ts: string | number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
}

/** Quiet bars where a page is about to be. */
export const skeleton = (n: number) => `<div class="skel" role="status" aria-label="불러오는 중">${"<i></i>".repeat(n)}</div>`;

export const flag = (c: string) => (c ? `<span class="flag" title="${esc(c)}">${countryToFlag(c) || esc(c)}</span>` : "");
const regions = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["ko"], { type: "region" }) : null;
const NAMES: Record<string, string> = { AU: "호주", "GB-ENG": "잉글랜드", "GB-SCT": "스코틀랜드", "GB-WLS": "웨일스", "GB-NIR": "북아일랜드" };
export function countryName(c: string): string {
  if (NAMES[c]) return NAMES[c];
  try {
    return regions?.of(c) || c;
  } catch {
    return c;
  }
}

export function rankBadge(r: string, big = false): string {
  const st = getRankStyle(r);
  const [, letter, sign] = st.label.match(/^(.+?)([+-]?)$/)!;
  const src = getRankIconUrl(r);
  const img = src ? `<img class="rank-img" src="${esc(src)}" alt="" decoding="async" data-pic data-rank-img />` : "";
  return `<span class="rank ${big ? "big" : ""}${isRankIconReady(src) ? " has-img" : ""}" style="--c:${st.fg};--d:${st.border}" aria-label="${esc(st.label)}"><span class="rank-txt" aria-hidden="true">${letter}${sign ? `<sup>${sign === "-" ? "−" : sign}</sup>` : ""}</span>${img}</span>`;
}

export const RANK_ORDER = ["d", "d+", "c-", "c", "c+", "b-", "b", "b+", "a-", "a", "a+", "s-", "s", "s+", "ss", "u", "x", "x+"];
export interface RankEdges {
  up: string; // "" for the highest rank
  down: string; // "" for the lowest
  best: number; // the best place within the rank
  worst: number;
  k: number; // from 0, the worst, to 1
  move: -1 | 0 | 1; // past an edge the next loss takes the rank away, or the next win gives the higher one
}
/** Ranks change only with a match, so a place can lie outside the rank by then. Without the player's own numbers the cuts of the day do. */
export function rankEdges(rank: string, place: number, g?: { up: string; upAt: number; down: string; downAt: number }, cuts?: Record<string, { pos: number }>): RankEdges | null {
  const i = RANK_ORDER.indexOf(rank);
  if (i < 0 || !(place > 0)) return null;
  const own = !!g && g.upAt > 0 && g.downAt > 0;
  const up = own ? g.up : RANK_ORDER[i + 1] ?? "";
  const down = own ? g.down : RANK_ORDER[i - 1] ?? "";
  const best = own ? g.upAt : up ? (cuts?.[up]?.pos ?? -1) + 1 : 1;
  const worst = own ? g.downAt : cuts?.[rank]?.pos ?? 0;
  if (best < 1 || worst < best) return null;
  const k = 1 - (place - best) / Math.max(1, worst - best);
  return { up, down, best, worst, k: Math.max(0, Math.min(1, k)), move: k < 0 && down ? -1 : k > 1 && up ? 1 : 0 };
}

/** Profile picture. Without one a plain block mark stands in; while no pictures load at all, nothing is shown. */
export function avatar(p: { i?: string; av?: number }, cls = ""): string {
  const pic = p.i ? `<img src="${esc(getAvatarUrl({ id: p.i, av: p.av }))}" alt="" loading="lazy" decoding="async" data-pic data-who="${esc(p.i)}" />` : "";
  return `<span class="ava ${cls}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h6v6h6v6H3v-6h6z"/></svg>${pic}</span>`;
}

const MODS: Record<string, string> = {
  expert: "엑스퍼트",
  nohold: "노홀드",
  messy: "메시 가비지",
  gravity: "그래비티",
  volatile: "볼러타일",
  doublehole: "더블홀",
  invisible: "인비저블",
  allspin: "올스핀",
  duo: "듀오",
  snowman: "스노볼",
  pento: "펜토"
};
export const modName = (m: string) => (m.endsWith("_reversed") ? `역 ${MODS[m.slice(0, -9)] || m.slice(0, -9)}` : MODS[m] || m);
export const mods = (list: string[] | undefined) => (list || []).map((m) => `<i class="mod">${esc(modName(m))}</i>`).join("");

export const MODE_NAME: Record<string, string> = {
  league: "테트라 리그",
  "40l": "40라인",
  blitz: "블리츠",
  zenith: "퀵플레이",
  zenithex: "엑스퍼트 QP",
  zen: "젠"
};

export function result(mode: string, v: number): string {
  if (mode === "40l") return `${duration(v)}초`.replace(/^(\d+:.*)초$/, "$1");
  if (mode === "blitz") return `${num(v)}점`;
  if (mode.startsWith("zenith")) return `${num(v, 1)}m`;
  return num(v);
}
/** The same as HTML for big digits, where the unit would shout. */
export const bigResult = (mode: string, v: number) => result(mode, v).replace(/[^\d.,:]+$/, (u) => `<i class="u">${u}</i>`);
/** The end of the line shows only where there is room. */
export function runLine(mode: RecordMode, r: Run): string {
  const [short, rest] =
    mode === "40l" ? [`${r.p.toFixed(2)} PPS · KPP ${r.k.toFixed(2)}`, `피네스 ${r.f}%`]
    : mode === "blitz" ? [`${r.p.toFixed(2)} PPS · 쿼드 ${r.q}`, `${r.l}줄 · T스핀 ${r.ts}`]
    : [`${num(r.a || 0)} APM · ${r.p.toFixed(2)} PPS`, `F${r.fl} · ${r.ko} KO`];
  return `${short}<span class="wide"> · ${rest}</span>`;
}

/** How a match ended for the player; "none" when it did not count. */
export function outcome(m: Match): "win" | "loss" | "none" {
  const word = /victory|defeat/.exec(m.res)?.[0];
  if (word) return word === "victory" ? "win" : "loss";
  return m.res === "nocontest" || m.me[0] === m.op[0] ? "none" : m.me[0] > m.op[0] ? "win" : "loss";
}

/** "18승 7패", each in the colour that stands for it everywhere. */
export const record = (won: number, lost: number) => `<span class="won">${won}승</span> <span class="lost">${lost}패</span>`;

/** Where a replay opens: league and 40L on their own page here (or at once in the viewer, if so chosen there), the rest in the official client. */
export function replayLink(mode: string, id: string): { href: string; out: boolean } | null {
  if (!id) return null;
  return mode === "league" || mode === "40l"
    ? { href: loadRenderSettings().showOverview ? `#/match/${encodeURIComponent(id)}` : `watch.html?play=0#R:${encodeURIComponent(id)}`, out: false }
    : { href: officialUrl(id), out: true };
}
export function playButton(mode: string, id: string): string {
  const l = replayLink(mode, id);
  if (!l) return "";
  const what = l.out ? (DESKTOP ? "테트리오 데스크톱에서 보기 (Ctrl+클릭은 웹)" : "테트리오에서 보기") : "리플레이 보기";
  return `<a class="play" ${l.out ? officialLink(id) : `href="${l.href}"`} title="${what}" aria-label="${what}">${l.out ? "↗" : "▶"}</a>`;
}

// ---------------------------------------------------------------- achievements

export const MEDALS: Record<number, [cls: string, name: string]> = {
  0: ["none", "없음"],
  1: ["bronze", "브론즈"],
  2: ["silver", "실버"],
  3: ["gold", "골드"],
  4: ["platinum", "플래티넘"],
  5: ["diamond", "다이아"],
  100: ["issued", "획득"]
};
export const CATEGORIES: [string, string][] = [
  ["event", "이벤트"],
  ["general", "일반"],
  ["solo", "솔로"],
  ["league", "테트라 리그"],
  ["zenith", "퀵플레이"],
  ["legacy", "지난 이벤트"]
];
export function achValue(m: AchMeta, v: number, a: number | null): string {
  switch (m.vt) {
    case 2:
    case 3:
      return duration(Math.abs(v));
    case 4:
      return `${num(v, 1)}m${a != null ? ` <small>F${a}</small>` : ""}`;
    case 5:
      return day(-v);
    case 6:
      return num(-v, m.deci || 0);
    case 0:
      return "달성";
    default:
      return num(v, m.deci || 0);
  }
}
export const firstText = (m: AchMeta) => ((m.tie ?? 1) > 1 ? "공동 1위" : "1위");
/** Leaderboard places count only for the competitive ones. */
export function placeMark(m: AchMeta | undefined, pos: number): string {
  if (!m || pos < 0) return "";
  // TETR.IO itself stops at TOP 3; the very first has a mark of our own, whatever kind the achievement is
  if (pos === 0) return `<i class="pl pl1 first">${firstText(m)}</i>`;
  if (m.art !== 2) return "";
  const t = [3, 5, 10, 25, 50, 100].find((x) => pos < x);
  return t ? `<i class="topn t${t}">TOP ${t}</i>` : "";
}

// ---------------------------------------------------------------- news

/** One piece of news in two lines: who (left out on their own page), and what. The value stands at the right. */
export function newsText([type, ts, d]: [string, string, any], own = false): string {
  const mode = MODE_NAME[d.gametype] || esc(d.gametype || "");
  const play = d.replayid ? playButton(d.gametype, d.replayid) : "";
  const [what, value] = ((): [string, string] => {
    switch (type) {
      case "leaderboard":
        return [`${mode} ${placeTag(d.rank)}`, bigResult(d.gametype, d.result)];
      case "personalbest":
        return [`${mode} 신기록`, bigResult(d.gametype, d.result)];
      case "badge":
        return [`배지 · ${esc(d.label || "")}`, ""];
      case "rankup":
        return ["최고 랭크 갱신", rankBadge(d.rank || "z")];
      case "supporter":
        return ["서포터 시작", ""];
      case "supporter_gift":
        return ["서포터 선물 받음", ""];
      default:
        return [esc(type), ""];
    }
  })();
  const who = !own && d.username ? `<b>${esc(d.username)}</b>` : "";
  const text = `<span>${who ? `${who}<small ${exact(ts)}>${what} · ${ago(ts)}</small>` : `<b>${what}</b><small ${exact(ts)}>${ago(ts)}</small>`}</span><span class="val">${value && `<b>${value}</b>`}</span>`;
  return `<li>${who ? `<a class="what" href="#/u/${encodeURIComponent(d.username)}">${text}</a>` : `<div class="what">${text}</div>`}${play}</li>`;
}

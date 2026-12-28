import { identicon } from "./identicon";
import { APP } from "./app";
import { gunzipSync, strFromU8 } from "fflate";
import { DIRECTORY_GZ_B64 } from "./directory_data";
import { BUNDLED } from "./presets";

// [replayid, date(MM-DD), oppUsername, myWins, oppWins, myApm, myPps, myVs]
export type DirectoryTLMatch = [string, string, string, number, number, number, number, number];
// [replayid, seconds, pps]
export type Directory40L = [string, number, number];

export interface DirectoryPlayer {
  id: string;
  u: string;
  c: string;
  s: number; // global standing (0 if none, e.g. hidden rank)
  r: string; // rank lowercase: x+, x, u, ss, ..., z
  tr: number;
  apm: number;
  pps: number;
  vs: number;
  av: number; // avatar_revision
  gx?: number; // GXE
  gl?: number; // Glicko
  rd?: number; // its deviation
  gp?: number; // games played
  gw?: number; // games won
  br?: string; // best rank
  pr?: string; // the rank their TR would give (hidden rank only)
  s1?: number; // placement in season 1
  last?: string; // day of the latest league game
  tl: DirectoryTLMatch[];
  s40: Directory40L | null;
}

export interface DirectoryPayload {
  syncedAt: string;
  players: DirectoryPlayer[];
  isLive?: boolean;
}

export interface SearchMatchHit {
  replayId: string;
  date: string;
  p1: string;
  p2: string;
  p1Wins: number;
  p2Wins: number;
  p1Apm: number;
  p1Pps: number;
  p1Vs: number;
}

export interface RankStyle {
  label: string;
  fg: string;
  bg: string;
  border: string;
}

const RANK_STYLES: Record<string, RankStyle> = {
  "x+": { label: "X+", fg: "#e5b8ff", bg: "rgba(167, 75, 255, 0.24)", border: "#b966ff" },
  x: { label: "X", fg: "#ff7be5", bg: "rgba(255, 69, 211, 0.20)", border: "#ff5cd8" },
  u: { label: "U", fg: "#ff925c", bg: "rgba(255, 115, 51, 0.20)", border: "#ff7333" },
  ss: { label: "SS", fg: "#ffe166", bg: "rgba(247, 201, 48, 0.18)", border: "#e6b822" },
  "s+": { label: "S+", fg: "#d8ea54", bg: "rgba(195, 214, 46, 0.16)", border: "#b4c926" },
  s: { label: "S", fg: "#f1d44b", bg: "rgba(224, 192, 40, 0.16)", border: "#c7a920" },
  "s-": { label: "S-", fg: "#c8bc52", bg: "rgba(181, 168, 52, 0.16)", border: "#9c902a" },
  "a+": { label: "A+", fg: "#4ef082", bg: "rgba(56, 214, 108, 0.16)", border: "#32b85f" },
  a: { label: "A", fg: "#46d970", bg: "rgba(53, 196, 94, 0.16)", border: "#2ea350" },
  "a-": { label: "A-", fg: "#3eb867", bg: "rgba(46, 160, 83, 0.16)", border: "#288a48" },
  "b+": { label: "B+", fg: "#63abff", bg: "rgba(76, 157, 255, 0.16)", border: "#428ce8" },
  b: { label: "B", fg: "#5992f5", bg: "rgba(67, 129, 232, 0.16)", border: "#3b74d1" },
  "b-": { label: "B-", fg: "#7988eb", bg: "rgba(91, 111, 214, 0.16)", border: "#5564bd" },
  "c+": { label: "C+", fg: "#b48aff", bg: "rgba(155, 107, 255, 0.16)", border: "#895ce6" },
  c: { label: "C", fg: "#9c72f0", bg: "rgba(130, 85, 219, 0.16)", border: "#734ac7" },
  "c-": { label: "C-", fg: "#8963d6", bg: "rgba(108, 68, 184, 0.16)", border: "#603ca6" },
  "d+": { label: "D+", fg: "#bd8bb3", bg: "rgba(164, 110, 152, 0.16)", border: "#8f5f85" },
  d: { label: "D", fg: "#a87e9e", bg: "rgba(140, 98, 130, 0.16)", border: "#7a5371" },
  z: { label: "?", fg: "#a19bb0", bg: "rgba(161, 155, 176, 0.14)", border: "#524c63" }
};

export function getRankStyle(rank: string): RankStyle {
  const key = (rank || "z").toLowerCase();
  return RANK_STYLES[key] || RANK_STYLES.z;
}

const READY_RANK_ICONS = new Set<string>();

/** Official TETR.IO rank icon URL, empty in bundled offline builds. */
export function getRankIconUrl(rank: string): string {
  if (BUNDLED) return "";
  const key = (rank || "z").toLowerCase();
  const safe = Object.prototype.hasOwnProperty.call(RANK_STYLES, key) ? key : "z";
  return `https://tetr.io/res/league-ranks/${safe}.png`;
}

export function markRankIconReady(src: string): void {
  if (src) READY_RANK_ICONS.add(src);
}

export function isRankIconReady(src: string): boolean {
  return !!src && READY_RANK_ICONS.has(src);
}

/** TETR.IO shows "?" and no standing while a rating is too uncertain, although the TR is still there. */
export function isHidden(p: DirectoryPlayer): boolean {
  return p.r === "z" && p.s === 0 && p.tr > 0;
}

/**
 * Where a hidden player's TR would put them, or 0 if that is below the ranked players we know.
 * Each on their own: two of them can have the same (loadField does the same).
 */
export function estimatedPlace(all: DirectoryPlayer[], p: DirectoryPlayer): number {
  if (!isHidden(p)) return 0;
  const ranked = all.filter((q) => q.s > 0 && q.s <= 100).map((q) => q.tr);
  if (!ranked.length || p.tr < Math.min(...ranked)) return 0;
  return ranked.filter((tr) => tr > p.tr).length + 1;
}

/** `av` 0 means that the player has no picture; leave it out when that is not known. */
export function getAvatarUrl(p: { id: string; av?: number }): string {
  if (!p.id) return "";
  if (p.av === 0) return identicon(p.id);
  const base = `https://tetr.io/user-content/avatars/${encodeURIComponent(p.id)}.jpg`;
  return p.av ? `${base}?rv=${p.av}` : base;
}

export function countryToFlag(code: string): string {
  // England, Scotland and Wales have flags of their own
  const part = /^GB-(ENG|SCT|WLS)$/i.exec(code);
  if (part) return String.fromCodePoint(0x1f3f4, ...[...`gb${part[1].toLowerCase()}`].map((x) => 0xe0000 + x.charCodeAt(0)), 0xe007f);
  if (/^GB-/i.test(code)) return countryToFlag("GB");
  if (!code || code.length !== 2) return "";
  const up = code.toUpperCase();
  if (!/^[A-Z]{2}$/.test(up) || up === "XM" || up === "XX") return "";
  return String.fromCodePoint(0x1f1e6 + up.charCodeAt(0) - 65, 0x1f1e6 + up.charCodeAt(1) - 65);
}

const PROXY_KEY = "ttr_viewer_ch_proxy_v1";
/** The worker (worker/ch-proxy.js) that this site's visitors use, unless one of their own is kept. It answers only on the site's address. */
export const SHARED_PROXY = globalThis.location?.origin === "https://synow1.github.io" ? "https://ttr-proxy.yumingon0603.workers.dev" : "";

let turn = 0;
/** TETR.IO asks for one request a second. The app makes them wait by itself. */
export async function liveTurn(): Promise<void> {
  if (APP) return;
  const now = Date.now();
  turn = Math.max(now, turn + 1000);
  if (turn > now) await new Promise((ok) => setTimeout(ok, turn - now));
}

export function getChProxyUrl(): string {
  if (BUNDLED) return ""; // no outside requests there
  if (APP) return new URL("live", location.href).href; // the app answers there itself
  try {
    return (localStorage.getItem(PROXY_KEY) || SHARED_PROXY).trim().replace(/\/+$/, "");
  } catch {
    return SHARED_PROXY;
  }
}

export function setChProxyUrl(url: string) {
  try {
    const clean = url.trim().replace(/\/+$/, "");
    if (!clean) localStorage.removeItem(PROXY_KEY);
    else localStorage.setItem(PROXY_KEY, clean);
  } catch {
    // ignore
  }
}

let cachedDirectory: DirectoryPayload | null = null;

export async function loadDirectory(): Promise<DirectoryPayload> {
  if (cachedDirectory) return cachedDirectory;
  const binStr = atob(DIRECTORY_GZ_B64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
  const text = strFromU8(gunzipSync(bytes));
  cachedDirectory = JSON.parse(text) as DirectoryPayload;
  return cachedDirectory;
}

export function searchDirectory(
  dir: DirectoryPayload,
  rawQuery: string
): { players: DirectoryPlayer[]; matches: SearchMatchHit[] } {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return { players: [], matches: [] };

  const exact: DirectoryPlayer[] = [];
  const prefix: DirectoryPlayer[] = [];
  const partial: DirectoryPlayer[] = [];

  for (const p of dir.players) {
    const u = p.u.toLowerCase();
    if (u === q) exact.push(p);
    else if (u.startsWith(q)) prefix.push(p);
    else if (u.includes(q)) partial.push(p);
  }

  const seenReplay = new Set<string>();
  const matches: SearchMatchHit[] = [];

  for (const p of dir.players) {
    const uMatch = p.u.toLowerCase().includes(q);
    for (const m of p.tl) {
      const [replayId, date, opp, myWins, oppWins, apm, pps, vs] = m;
      if (seenReplay.has(replayId)) continue;
      if (uMatch || opp.toLowerCase().includes(q)) {
        seenReplay.add(replayId);
        matches.push({
          replayId,
          date,
          p1: p.u,
          p2: opp,
          p1Wins: myWins,
          p2Wins: oppWins,
          p1Apm: apm,
          p1Pps: pps,
          p1Vs: vs
        });
      }
    }
  }

  // Newest first. The dates are MM-DD: one later than today (the day ahead is for time zones) is last year's.
  const today = new Date(Date.now() + 86400_000).toISOString().slice(5, 10);
  const when = (d: string) => (d > today ? "0" : "1") + d;
  matches.sort((a, b) => when(b.date).localeCompare(when(a.date)));

  return {
    players: [...exact, ...prefix, ...partial],
    matches: matches.slice(0, 40)
  };
}

async function fetchProxyJson(proxyBase: string, apiPath: string): Promise<any> {
  await liveTurn();
  const r = await fetch(`${proxyBase}${apiPath}`, { mode: "cors" });
  if (!r.ok) {
    throw new Error(`프록시 API 오류 (HTTP ${r.status})`);
  }
  return r.json();
}

export async function fetchLiveUserViaProxy(rawUsername: string): Promise<DirectoryPlayer> {
  const proxy = getChProxyUrl();
  if (!proxy) {
    throw new Error("실시간 닉네임 조회를 위해 설정에서 Tetra Channel 프록시 URL을 등록해주세요.");
  }
  const name = rawUsername.trim().toLowerCase();
  if (!name) throw new Error("닉네임을 입력해주세요.");

  const uRes = await fetchProxyJson(proxy, `/api/users/${encodeURIComponent(name)}`);
  if (!uRes?.success || !uRes.data) {
    throw new Error(`'${rawUsername}' 유저를 찾을 수 없습니다.`);
  }
  const u = uRes.data;
  const uid = u._id;

  const [lgRes, tlRes, s40Res] = await Promise.all([
    fetchProxyJson(proxy, `/api/users/${encodeURIComponent(uid)}/summaries/league`).catch(() => null),
    fetchProxyJson(proxy, `/api/users/${encodeURIComponent(uid)}/records/league/recent?limit=10`).catch(() => null),
    fetchProxyJson(proxy, `/api/users/${encodeURIComponent(uid)}/records/40l/top?limit=1`).catch(() => null)
  ]);

  const lg = lgRes?.success ? lgRes.data : {};
  const tl: DirectoryTLMatch[] = [];
  if (tlRes?.success && Array.isArray(tlRes.data?.entries)) {
    for (const e of tlRes.data.entries) {
      const lb = e.results?.leaderboard;
      if (!Array.isArray(lb) || lb.length !== 2 || !e.replayid || e.stub) continue; // a stub's replay is gone
      const me = lb.find((x: any) => x.id === uid) || lb[0];
      const opp = lb.find((x: any) => x.id !== uid) || lb[1];
      tl.push([
        e.replayid,
        (e.ts || "").slice(5, 10),
        opp.username || "?",
        me.wins ?? 0,
        opp.wins ?? 0,
        Math.round((me.stats?.apm || 0) * 10) / 10,
        Math.round((me.stats?.pps || 0) * 100) / 100,
        Math.round(me.stats?.vsscore || 0)
      ]);
    }
  }

  let s40: Directory40L | null = null;
  if (s40Res?.success && s40Res.data?.entries?.[0]?.replayid && !s40Res.data.entries[0].stub) {
    const e = s40Res.data.entries[0];
    s40 = [
      e.replayid,
      Math.round(e.results?.stats?.finaltime || 0) / 1000,
      Math.round((e.results?.aggregatestats?.pps || 0) * 100) / 100
    ];
  }

  return {
    id: uid,
    u: u.username,
    c: u.country || "",
    s: lg.standing > 0 ? lg.standing : 0,
    r: (lg.rank || "z").toLowerCase(),
    tr: Math.round((lg.tr || 0) * 10) / 10,
    apm: Math.round((lg.apm || 0) * 10) / 10,
    pps: Math.round((lg.pps || 0) * 100) / 100,
    vs: Math.round((lg.vs || 0) * 10) / 10,
    gp: lg.gamesplayed || 0,
    av: u.avatar_revision || 0,
    tl,
    s40
  };
}

export async function fetchLiveLeaderboardViaProxy(): Promise<DirectoryPlayer[]> {
  const proxy = getChProxyUrl();
  if (!proxy) throw new Error("프록시 URL이 설정되지 않았습니다.");
  const res = await fetchProxyJson(proxy, "/api/users/by/league?limit=50");
  if (!res?.success || !Array.isArray(res.data?.entries)) {
    throw new Error("실시간 리더보드 로드 실패");
  }
  return res.data.entries.map((u: any, idx: number) => {
    const lg = u.league || {};
    return {
      id: u._id,
      u: u.username,
      c: u.country || "",
      s: idx + 1,
      r: (lg.rank || "x+").toLowerCase(),
      tr: Math.round((lg.tr || 0) * 10) / 10,
      apm: Math.round((lg.apm || 0) * 10) / 10,
      pps: Math.round((lg.pps || 0) * 100) / 100,
      vs: Math.round((lg.vs || 0) * 10) / 10,
      av: u.avatar_revision || 0,
      tl: [],
      s40: null
    };
  });
}

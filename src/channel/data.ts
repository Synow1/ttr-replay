import { getChProxyUrl } from "../directory";
import { loadLocal, saveLocal } from "../localstore";
import { SHAPE, shapeProfile, type News, type Profile, type Run } from "../shape.mjs";

// Everything the pages read: files collected by scripts/sync_channel.mjs, plus live lookups when a proxy is set.

export type RecordMode = "40l" | "blitz" | "zenith" | "zenithex";

export interface RankInfo {
  pos: number;
  percentile: number;
  tr: number;
  targettr: number;
  apm: number;
  pps: number;
  vs: number;
  count: number;
}

export interface Home {
  at: string;
  stats: Record<string, number>;
  activity: number[]; // newest first, last two days
  news: News[];
  ranks: Record<string, RankInfo>;
}

export type RecordRow = Run & { i: string; u: string; c: string; av: number };
export interface RecordBoard {
  at: string;
  all: RecordRow[];
  kr: RecordRow[];
}
export interface UserRow {
  i: string;
  u: string;
  c: string;
  v: number;
  lv: number;
  g: number;
  h: number;
  n?: Record<string, number>;
  s: string;
}
export interface SeasonRow {
  i: string;
  u: string;
  c: string;
  v: number;
  rk: string;
  a: number;
  p: number;
  vs: number;
  pl: number;
}

export interface AchMeta {
  k: number;
  category: string;
  o: number;
  rt: number;
  vt: number;
  art: number;
  deci?: number;
  name: string;
  object: string;
  desc: string;
  hidden?: boolean;
  nolb?: boolean;
  event_past?: boolean;
  total: number;
  cut?: Record<string, any>; // score needed per medal, null when any will do
  first?: [string, number, number | null][];
}
export interface AchTop {
  at: string;
  top: { i: string; u: string; c: string; v: number; a: number | null; t: string }[];
}

const files = new Map<string, Promise<any>>();
function file<T>(path: string): Promise<T> {
  let hit = files.get(path);
  if (!hit) {
    hit = fetch(path).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    });
    files.set(path, hit);
    hit.catch(() => files.delete(path));
  }
  return hit;
}

export const loadHome = () => file<Home>("data/home.json");
export const loadRecords = (m: RecordMode) => file<RecordBoard>(`data/b/${m}.json`);
export const loadUsers = (m: "xp" | "ar") => file<{ at: string; all: UserRow[]; kr: UserRow[] }>(`data/b/${m}.json`);
export const loadSeason1 = () => file<{ at: string; all: SeasonRow[] }>("data/b/s1.json");
export const loadAch = () => file<{ at: string; list: AchMeta[] }>("data/ach.json");
export const loadAchTop = (k: number) => file<AchTop>(`data/a/${k}.json`);

// ---------------------------------------------------------------- the ladder

/** Everyone with a rank, as columns; row i holds the player at place i + 1. */
export interface Ladder {
  at: string;
  size: number;
  u: string[];
  c: string[];
  r: string[];
  br: string[];
  tr: number[];
  a: number[];
  p: number[];
  vs: number[];
  gx: number[];
  gl: number[];
  rd: number[];
  gp: number[];
  gw: number[];
  lv: number[];
  ar: number[];
  row: Map<string, number>;
  id(row: number): string;
}

function unpack(d: any): Ladder {
  const u: string[] = d.u ? d.u.split(" ") : [];
  // Two letters each, except the parts of the United Kingdom: GB-ENG
  const c = (d.c.match(/[A-Z]{2}-[A-Z]{3}|../g) || []).map((x: string) => (x === "--" ? "" : x));
  return {
    ...d,
    size: u.length,
    u,
    c,
    r: d.r.split(" "),
    br: d.br.split(" "),
    row: new Map(u.map((name, i) => [name, i])),
    id: (i: number) => d.id.slice(i * 24, i * 24 + 24)
  };
}

let ladder: Promise<Ladder> | null = null;
export function loadLadder(): Promise<Ladder> {
  ladder ??= file<any>("data/ladder.json").then(unpack);
  ladder.catch(() => (ladder = null));
  return ladder;
}

/** The ladder with the players shown as "?" slotted in by TR. */
export interface Field extends Ladder {
  ranked: number; // how many have an official place
  place: number[]; // official place, or for a "?" the one their TR would give; no two "?" share one
}
let field: Promise<Field> | null = null;
export function loadField(): Promise<Field> {
  field ??= Promise.all([loadLadder(), file<any>("data/hidden.json").then(unpack).catch(() => null)]).then(([l, h]) => {
    const order: [Ladder, number][] = [];
    const place: number[] = [];
    const extra = h ? h.u.map((_, i) => i).filter((i) => !l.row.has(h.u[i])) : []; // back on the ladder since
    let e = 0;
    let last = 0;
    const slot = (above: number) => {
      order.push([h!, extra[e++]]);
      place.push((last = Math.max(last, above) + 1));
    };
    for (let i = 0; i < l.size; i++) {
      while (e < extra.length && h!.tr[extra[e]] > l.tr[i]) slot(i);
      order.push([l, i]);
      place.push(i + 1);
    }
    while (e < extra.length) slot(l.size);
    const col = <T>(f: (x: Ladder) => T[]) => order.map(([x, i]) => f(x)[i]);
    const u = col((x) => x.u);
    return {
      at: l.at, size: order.length, ranked: l.size, place, u, c: col((x) => x.c), r: col((x) => x.r), br: col((x) => x.br),
      tr: col((x) => x.tr), a: col((x) => x.a), p: col((x) => x.p), vs: col((x) => x.vs), gx: col((x) => x.gx), gl: col((x) => x.gl),
      rd: col((x) => x.rd), gp: col((x) => x.gp), gw: col((x) => x.gw), lv: col((x) => x.lv), ar: col((x) => x.ar),
      row: new Map(u.map((name, i) => [name, i])),
      id: (i: number) => order[i][0].id(order[i][1])
    };
  });
  field.catch(() => (field = null));
  return field;
}
/** "12", or "≈12" for someone without an official place. */
export const placeText = (f: Field, i: number) => `${f.r[i] === "z" ? "≈" : ""}${f.place[i].toLocaleString("en-US")}`;

export type Stat = "tr" | "a" | "p" | "vs" | "app" | "dss" | "gx" | "win" | "gp" | "lv" | "ar";
export const STATS: Record<Stat, { label: string; hint: string; d: number; unit?: string }> = {
  tr: { label: "TR", hint: "테트라 레이팅", d: 0 },
  a: { label: "APM", hint: "분당 공격", d: 1 },
  p: { label: "PPS", hint: "초당 블록", d: 2 },
  vs: { label: "VS", hint: "공격 + 쓰레기 처리", d: 1 },
  app: { label: "APP", hint: "블록당 공격", d: 3 },
  dss: { label: "DS/S", hint: "초당 지운 쓰레기 줄", d: 3 },
  gx: { label: "GXE", hint: "평균 유저 상대 승률", d: 2, unit: "%" },
  win: { label: "승률", hint: "리그 전체", d: 1, unit: "%" },
  gp: { label: "판수", hint: "리그 전체", d: 0 },
  lv: { label: "레벨", hint: "", d: 0 },
  ar: { label: "AR", hint: "업적 점수", d: 0 }
};

export interface Numbers {
  tr: number;
  a: number;
  p: number;
  vs: number;
  gx: number;
  gp: number;
  gw: number;
  lv?: number;
  ar?: number;
}
export function stat(x: Numbers, k: Stat): number {
  if (k === "app") return x.p ? x.a / 60 / x.p : 0;
  if (k === "dss") return Math.max(0, x.vs / 100 - x.a / 60);
  if (k === "win") return x.gp ? (x.gw / x.gp) * 100 : 0;
  return x[k] ?? 0;
}
export function rowNumbers(l: Ladder, i: number): Numbers {
  return { tr: l.tr[i], a: l.a[i], p: l.p[i], vs: l.vs[i], gx: l.gx[i], gp: l.gp[i], gw: l.gw[i], lv: l.lv[i], ar: l.ar[i] };
}

const cache = new WeakMap<Ladder, Map<Stat, Float64Array>>();
export function column(l: Ladder, k: Stat): Float64Array {
  let columns = cache.get(l);
  if (!columns) cache.set(l, (columns = new Map()));
  let c = columns.get(k);
  if (!c) {
    c = Float64Array.from(l.u, (_, i) => stat(rowNumbers(l, i), k));
    columns.set(k, c);
  }
  return c;
}
/** Share of ranked players with a higher value, 0..100. */
export function topShare(l: Ladder, k: Stat, v: number): number {
  let above = 0;
  for (const x of column(l, k)) if (x > v) above++;
  return ((above + 1) / (l.size + 1)) * 100;
}

// ---------------------------------------------------------------- profiles

export const hasLive = () => Boolean(getChProxyUrl());

async function api(path: string): Promise<any> {
  const r = await fetch(`${getChProxyUrl()}/api/${path}`);
  const j = await r.json();
  return j.success ? j.data : null;
}

export interface Known {
  u: string;
  i: string;
  av: number;
  c: string;
  r: string;
  tr: number;
  a: number;
  p: number;
  gp?: number; // league games this season
}
/** Players whose full profile was collected. */
async function loadCollected(): Promise<Map<string, Known>> {
  const d = await file<{ users: Known[] }>("data/index.json").catch(() => ({ users: [] as Known[] }));
  return new Map(d.users.map((x) => [x.u, x]));
}
/** Those, and everyone this device has looked up. */
export async function loadKnown(): Promise<Map<string, Known>> {
  const all = await loadCollected();
  for (const [u, m] of met()) {
    const k = all.get(u);
    if (!k) all.set(u, m);
    else if (m.av > k.av) all.set(u, { ...k, av: m.av });
  }
  return all;
}

const MET = "ttr_ch_met";
const MET_MOST = 80;
/** Players looked up on this device: the lists have pictures of the first thousand only. */
export function met(): Map<string, Known> {
  try {
    const v = JSON.parse(localStorage.getItem(MET) || "[]");
    return new Map((Array.isArray(v) ? v : []).filter((x) => x?.u && x.i).map((x: Known) => [x.u, x]));
  } catch {
    return new Map();
  }
}
function meet(x: Known) {
  const all = met();
  all.delete(x.u);
  try {
    localStorage.setItem(MET, JSON.stringify([x, ...all.values()].slice(0, MET_MOST)));
  } catch {
    // private mode: they are looked up again
  }
}
const asked = new Set<string>();
/** Looks up those in the list nothing is known of, one request a second, and says when each is there. */
export async function meetMissing(names: string[], alive: () => boolean, there: (name: string, known: Map<string, Known>) => void) {
  if (!hasLive()) return;
  const [known, f] = await Promise.all([loadKnown(), loadField()]);
  const rest = () => new Promise((ok) => setTimeout(ok, 1000));
  for (const name of new Set(names)) {
    const row = f.row.get(name) ?? -1;
    if (asked.has(name) || known.get(name)?.i || (row >= 0 && f.id(row))) continue;
    if (!alive()) return;
    asked.add(name);
    const u = await api(`users/${encodeURIComponent(name)}`).catch(() => null);
    await rest();
    if (!u) continue;
    const lg = row < 0 && alive() ? await api(`users/${u._id}/summaries/league`).catch(() => null) : null;
    meet({ u: name, i: u._id, av: u.avatar_revision || 0, c: u.country || "", r: lg?.rank || "z", tr: lg?.tr ?? 0, a: lg?.apm || 0, p: lg?.pps || 0, gp: lg?.gamesplayed || 0 });
    if (alive()) there(name, await loadKnown());
    if (lg) await rest();
  }
}

/** What a profile is put together from, in the order it is asked for. */
export type Piece = "sum" | "recent" | "flow" | "pbs" | "news";
const NONE: ReadonlySet<Piece> = new Set();
/** Shows a profile as far as it is there; false when nobody is looking any more. */
export type Step = (p: Profile, missing: ReadonlySet<Piece>) => boolean;

/** The full profile, or null when only the ladder row is known. */
export async function loadProfile(name: string, step?: Step): Promise<Profile | null> {
  if ((await loadCollected()).has(name)) return file<Profile>(`data/u/${name}.json`).catch(() => null);
  return hasLive() ? lookUp(name, step) : null;
}

interface Kept {
  name: string;
  got: number;
  p: Profile;
}
const KEPT = "profiles";
const KEPT_MOST = 30;
const FRESH = 120_000; // the API's answers are good for a few minutes
let looked: Promise<Map<string, Kept>> | null = null;
/** Profiles looked up before, on this device, most recent first. */
const lookedUp = () =>
  (looked ??= loadLocal<{ v: number; list: Kept[] }>(KEPT)
    .catch(() => undefined)
    .then((d) => new Map((d?.v === SHAPE ? d.list : []).map((x) => [x.name, x]))));
async function keep(x: Kept) {
  const all = await lookedUp();
  all.delete(x.name);
  const list = [x, ...all.values()].slice(0, KEPT_MOST);
  looked = Promise.resolve(new Map(list.map((k) => [k.name, k])));
  await saveLocal(KEPT, { v: SHAPE, list }).catch(() => {}); // private mode: until the page closes
}

/**
 * The API takes one request a second and a profile needs six. So what was seen last time is shown at once, and
 * otherwise each part as it comes: who it is, then the numbers, then matches and graphs.
 */
async function lookUp(name: string, step?: Step): Promise<Profile | null> {
  const old = (await lookedUp()).get(name);
  if (old && Date.now() - old.got < FRESH) return old.p;
  if (old && step && !step(old.p, NONE)) return old.p;
  const u = await api(`users/${encodeURIComponent(name)}`).catch(() => null);
  if (!u) return old?.p ?? null;
  const raw = { u, s: null as any, flow: null as any, score: null as any, recent: null as any, news: null as any };
  const missing = new Set<Piece>(old ? [] : ["sum", "recent", "flow", "pbs", "news"]);
  const build = (): Profile => {
    const p = shapeProfile({ ...raw, s: raw.s || {} }, new Date().toISOString().slice(0, 16) + "Z");
    if (!old) return p;
    const o = old.p;
    if (!raw.s) Object.assign(p, { at: o.at, league: o.league, modes: o.modes, zen: o.zen, ach: o.ach });
    if (!raw.recent) p.recent = o.recent;
    if (!raw.flow) p.flow = o.flow;
    if (!raw.score) p.pbs = o.pbs;
    if (!raw.news) p.news = o.news;
    return p;
  };
  const asks: [Piece, keyof typeof raw, string][] = [
    ["sum", "s", `users/${u._id}/summaries`],
    ["recent", "recent", `users/${u._id}/records/league/recent?limit=25`],
    ["flow", "flow", `labs/leagueflow/${u._id}`],
    ["pbs", "score", `labs/scoreflow/${u._id}/40l`],
    ["news", "news", `news/user_${u._id}?limit=15`]
  ];
  for (const [piece, key, path] of asks) {
    if (step && !step(build(), missing)) return build();
    if (!step && piece === "flow") return build(); // two players side by side need no graphs
    raw[key] = await api(path).catch(() => null);
    missing.delete(piece);
    if (piece !== "sum") continue;
    if (!raw.s) return old?.p ?? null;
    const g = raw.s.league;
    meet({ u: name, i: u._id, av: u.avatar_revision || 0, c: u.country || "", r: g?.rank || "z", tr: g?.tr ?? 0, a: g?.apm || 0, p: g?.pps || 0, gp: g?.gamesplayed || 0 });
  }
  const p = build();
  await keep({ name, got: Date.now(), p });
  return p;
}

// ---------------------------------------------------------------- kept on this device

function stored(key: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function store(key: string, v: string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    // private mode: lasts until the page closes
  }
}
export const stars = () => stored("ttr_ch_stars");
export function toggleStar(name: string): boolean {
  const all = stars();
  const on = !all.includes(name);
  store("ttr_ch_stars", on ? [...all, name] : all.filter((x) => x !== name));
  return on;
}
export const recents = () => stored("ttr_ch_recent");
export const addRecent = (name: string) => store("ttr_ch_recent", [name, ...recents().filter((x) => x !== name)].slice(0, 12));

/** "2026-12-24T04:32Z" in the reader's own time, short. */
export function showable(at: string): string {
  const d = new Date(at.replace(/(T\d\d:\d\d)Z$/, "$1:00Z"));
  return Number.isNaN(+d) ? at : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export interface Tops {
  list: { m: string; i: string; u: string; c: string; av?: number; v: number }[];
}
export const loadTops = () => file<Tops>("data/tops.json");

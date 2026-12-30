import { getChProxyUrl, liveTurn } from "../directory";
import { loadLocal, saveLocal } from "../localstore";
import { me, setMe } from "../me";
import { ask } from "../net";
import { fillDays, kday, matches, run, SHAPE, shapeProfile, type DayRow, type Match, type News, type Profile, type Run } from "../shape.mjs";

// Everything the pages read: files collected by scripts/sync_channel.mjs, plus live lookups when a proxy is set.
// What a loader resolves to is known for sure; when something could not be fetched it throws.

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
  totals?: Partial<Record<RecordMode, [count: number, at: string]>>; // players with a record
  ladder?: string; // `at` of the ladder published with it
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
  now?: string; // their name today, if it is another one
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
  tie?: number; // how many share the first place
}
export interface AchTop {
  at: string;
  top: { i: string; u: string; c: string; v: number; a: number | null; t: string }[];
}

const HOME = "data/home.json";
const files = new Map<string, Promise<any>>();
function file<T>(path: string): Promise<T> {
  let hit = files.get(path);
  if (!hit) {
    hit = BIG.includes(path) ? big(path) : ask(path).then((r) => r.json());
    files.set(path, hit);
    hit.catch(() => files.delete(path));
  }
  return hit;
}

/** A megabyte together, so they stay on the device: a copy of the last two days is shown at once and renewed meanwhile. */
const BIG = ["data/ladder.json", "data/hidden.json"];
const OLD = 48 * 3600_000;
const SHELF = `ttr-data-${SHAPE}`;
const shelf = () => globalThis.caches?.open(SHELF).catch(() => null); // there is none in a page opened from a file
async function big(path: string): Promise<any> {
  const store = await shelf();
  const old = await store?.match(path).then((r) => r?.json()).catch(() => null);
  if (old && Date.now() - time(old.at) < OLD) {
    if (path === BIG[0]) setTimeout(() => void renewBig().catch(() => {}), 1500);
    return old;
  }
  const r = await ask(path).catch((err) => {
    if (!old) throw err;
  });
  if (!r) return old; // better than nothing
  void store?.put(path, r.clone()).catch(() => {}); // no room: fetched again next time
  for (const name of (await globalThis.caches?.keys().catch(() => [])) ?? []) if (/^ttr-data-/.test(name) && name !== SHELF) void caches.delete(name); // of an older shape
  return r.json();
}
let told = () => {};
/** Calls `f` whenever a newer ladder has come: from then on the loaders give that one. */
export const onNewLadder = (f: () => void) => void (told = f);
/** Fetches the big files again if the ladder has changed. */
async function renewBig() {
  const [h, l] = await Promise.all([loadHome(), loadLadder()]);
  const store = await shelf();
  if (!store || !h.ladder || h.ladder === l.at) return;
  await Promise.all(BIG.map(async (path) => store.put(path, await ask(path, { cache: "no-cache" }))));
  for (const path of BIG) files.delete(path);
  ladder = field = null;
  told();
}

const CHECK = 30 * 60_000;
let checked = Date.now();
/** Asks whether the site has been published anew, at most every half hour unless `now`. If so, what was read is forgotten. */
export async function newer(now = false): Promise<boolean> {
  if (!now && Date.now() - checked < CHECK) return false;
  checked = Date.now();
  const was: Home | null = (await files.get(HOME)?.catch(() => null)) ?? null;
  const h: Home | null = await ask(HOME, { cache: "no-cache" }).then((r) => r.json()).catch(() => null);
  if (!h) checked = 0; // no connection: at the next chance
  if (!h || h.at === was?.at) return false;
  for (const path of files.keys()) if (!BIG.includes(path)) files.delete(path);
  files.set(HOME, Promise.resolve(h));
  if (ladder) void renewBig().catch(() => {});
  return true;
}

export const loadHome = () => file<Home>(HOME);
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
  place: number[]; // official place, or for a "?" the one their TR would give, each on their own: two "?" can share one
}
let field: Promise<Field> | null = null;
export function loadField(): Promise<Field> {
  field ??= Promise.all([loadLadder(), file<any>("data/hidden.json").then(unpack).catch(() => null)]).then(([l, h]) => {
    const at = new Int32Array(l.size + (h?.size ?? 0)); // the row on the ladder, or ~row among the hidden
    const place: number[] = [];
    const extra = h ? h.u.map((_, i) => i).filter((i) => !l.row.has(h.u[i])) : []; // back on the ladder since
    let n = 0;
    let e = 0;
    const slot = (above: number) => {
      at[n++] = ~extra[e++];
      place.push(above + 1);
    };
    for (let i = 0; i < l.size; i++) {
      while (e < extra.length && h!.tr[extra[e]] > l.tr[i]) slot(i);
      at[n++] = i;
      place.push(i + 1);
    }
    while (e < extra.length) slot(l.size);
    const col = <T>(k: keyof Ladder): T[] => {
      const x = l[k] as T[];
      const y = h?.[k] as T[];
      const out = new Array<T>(n);
      for (let i = 0; i < n; i++) out[i] = at[i] < 0 ? y[~at[i]] : x[at[i]];
      return out;
    };
    const u = col<string>("u");
    return {
      at: l.at, size: n, ranked: l.size, place, u, c: col("c"), r: col("r"), tr: col("tr"), a: col("a"), p: col("p"), vs: col("vs"),
      gx: col("gx"), gl: col("gl"), rd: col("rd"), gp: col("gp"), gw: col("gw"), lv: col("lv"), ar: col("ar"),
      row: new Map(u.map((name, i) => [name, i])),
      id: (i: number) => (at[i] < 0 ? h!.id(~at[i]) : l.id(at[i]))
    };
  });
  field.then((f) => followNames((there = f)), () => (field = null));
  return field;
}

let there: Field | null = null;
let called: { of: Field; by: Map<string, string> } | null = null;
/** What a player is called now, as far as is known here: TETR.IO lists a match under the names of that day. */
export function nameNow(id: string | undefined, then: string): string {
  if (!id) return then;
  if (there && called?.of !== there) {
    called = { of: there, by: new Map(there.u.map((u, i) => [there!.id(i), u])) };
    called.by.delete("");
  }
  if (heard.has(id)) return heard.get(id)!;
  const listed = called?.by.get(id); // the ids of some with "?" are not in the list
  const seen = [...met().values()].filter((k) => k.i === id).sort((a, b) => (b.at || 0) - (a.at || 0))[0];
  return listed && !(seen && newerThan(there!, seen)) ? listed : seen?.u ?? then;
}
const heard = new Map<string, string>(); // as TETR.IO itself said since the page was opened
/** Where someone stands in the ladder, whatever they were called when it was collected; -1 for nowhere. */
export function rowOf(f: Field, id: string | undefined, name: string): number {
  const i = f.row.get(name) ?? -1;
  if (!id || (i >= 0 && f.id(i) === id)) return i;
  nameNow(id, name);
  const listed = called?.of === f ? called.by.get(id) : undefined;
  return listed ? f.row.get(listed)! : i >= 0 && f.id(i) ? -1 : i; // someone else had the name then
}
/** "12", or "≈12" for someone without an official place. */
export const placeText = (f: Field, i: number) => `${f.r[i] === "z" ? "≈" : ""}${f.place[i].toLocaleString("en-US")}`;

/** Worked out from APM, PPS and VS alone, with the formulas Tetra Stats (ts.dan63.by) uses. */
type Derived = "dsp" | "appdsp" | "vsapm" | "gbe" | "cheese" | "wapp" | "area" | "opener" | "plonk" | "stride" | "infds";
export type Stat = "tr" | "a" | "p" | "vs" | "app" | "dss" | "gx" | "win" | "gp" | "lv" | "ar" | "gl" | "rd" | Derived;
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
  ar: { label: "AR", hint: "업적 점수", d: 0 },
  gl: { label: "Glicko", hint: "TR의 바탕이 되는 실력 점수", d: 0 },
  rd: { label: "RD", hint: "레이팅 오차", d: 0 },
  dsp: { label: "DS/P", hint: "블록당 지운 쓰레기 줄", d: 3 },
  appdsp: { label: "APP+DS/P", hint: "블록당 공격 + 수비", d: 3 },
  vsapm: { label: "VS/APM", hint: "클수록 수비 비중이 큼", d: 3 },
  gbe: { label: "GbE", hint: "쓰레기를 공격으로 쓰는 효율", d: 3 },
  cheese: { label: "Cheese", hint: "클수록 지저분한 줄을 보냄", d: 1 },
  wapp: { label: "wAPP", hint: "보정한 블록당 공격", d: 3 },
  area: { label: "Area", hint: "여러 스탯을 합친 크기", d: 0 },
  opener: { label: "Opener", hint: "초반에 몰아치는 성향", d: 3 },
  plonk: { label: "Plonk", hint: "느려도 효율로 치는 성향", d: 3 },
  stride: { label: "Stride", hint: "효율보다 속도로 치는 성향", d: 3 },
  infds: { label: "Inf. DS", hint: "쓰레기를 계속 파는 성향", d: 3 }
};
/** How exactly to write a value: the best GXE differ only in the third decimal. */
export const digits = (k: Stat, v: number) => (k === "gx" && v >= 99.9 && v < 100 ? 3 : STATS[k].d);
export const STAT_GROUPS: [string, Stat[]][] = [
  ["실력", ["tr", "gl", "gx", "win", "rd"]],
  ["속도·공격", ["p", "a", "vs", "app", "wapp"]],
  ["수비·쓰레기", ["dss", "dsp", "appdsp", "vsapm", "gbe", "cheese"]],
  ["스타일", ["opener", "plonk", "stride", "infds", "area"]],
  ["계정", ["lv", "ar", "gp"]]
];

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
  gl?: number;
  rd?: number;
}
function derived(x: Numbers, k: Derived): number {
  if (!x.a || !x.p) return 0;
  const app = x.a / 60 / x.p;
  const dsp = Math.max(0, x.vs / 100 - x.a / 60) / x.p;
  const vsapm = x.vs / x.a;
  const gbe = app * dsp * 2;
  const cheese = dsp * 150 + (vsapm - 2) * 50 + (0.6 - app) * 125;
  if (k === "dsp") return dsp;
  if (k === "appdsp") return app + dsp;
  if (k === "vsapm") return vsapm;
  if (k === "gbe") return gbe;
  if (k === "cheese") return cheese;
  if (k === "wapp") return app - 5 * Math.tan(((cheese / -30 + 1) * Math.PI) / 180);
  if (k === "area") return x.a + x.p * 45 + x.vs * 0.444 + app * 185 + dsp * x.p * 175 + dsp * 450 + gbe * 315;
  // The four styles: how far each number is from what is usual at this overall level (r)
  const size = x.p * 135 + app * 290 + dsp * 700;
  const r = Math.max(0.001, 11.2 * Math.atan((size - 93) / 130) + 1);
  const a = x.a / size / (0.069 * 1.0017 ** (r ** 5 / 4700) + r / 360) - 1;
  const p = x.p / size / (0.0084264 * 2.14 ** (-2 * (r / 2.7 + 1.03)) - r / 5750 + 0.0067) - 1;
  const e = app / (0.1368803292 * 1.0024 ** (r ** 5 / 2800) + r / 54) - 1;
  const d = dsp / (0.02136327583 * 14 ** ((r - 14.75) / 3.9) + r / 152 + 0.022) - 1;
  const v = vsapm / (-(((r - 16) / 36) ** 2) + 2.133) - 1;
  if (k === "opener") return (a + p * 0.75 - v * 10 + e * 0.75 - d * 0.25) / 3.5 + 0.5;
  if (k === "plonk") return (gbe / (r / 350 + 0.005948424455 * 3.8 ** ((r - 6.1) / 4) + 0.006) - 1 + e + d * 0.75 - p) / 2.73 + 0.5;
  if (k === "stride") return (a * -0.25 + p - e * 2 - d * 0.5) * 0.79 + 0.5;
  return (d - e * 0.75 + a * 0.5 + v * 1.5 + p * 0.5) * 0.9 + 0.5;
}
export function stat(x: Numbers, k: Stat): number {
  if (k === "app") return x.p ? x.a / 60 / x.p : 0;
  if (k === "dss") return Math.max(0, x.vs / 100 - x.a / 60);
  if (k === "win") return x.gp ? (x.gw / x.gp) * 100 : 0;
  return k in PLAIN ? x[k as keyof Numbers] ?? 0 : derived(x, k as Derived);
}
const PLAIN = { tr: 1, a: 1, p: 1, vs: 1, gx: 1, gp: 1, lv: 1, ar: 1, gl: 1, rd: 1 };
export function rowNumbers(l: Ladder, i: number): Numbers {
  return { tr: l.tr[i], a: l.a[i], p: l.p[i], vs: l.vs[i], gx: l.gx[i], gp: l.gp[i], gw: l.gw[i], lv: l.lv[i], ar: l.ar[i], gl: l.gl[i], rd: l.rd[i] };
}

const cache = new WeakMap<Ladder, Map<Stat, Float64Array>>();
export function column(l: Ladder, k: Stat): Float64Array {
  let columns = cache.get(l);
  if (!columns) cache.set(l, (columns = new Map()));
  let c = columns.get(k);
  if (!c) {
    if (!(k in PLAIN)) {
      c = new Float64Array(l.size);
      const x = { tr: 0, a: 0, p: 0, vs: 0, gx: 0, gp: 0, gw: 0 }; // one for all rows, there are tens of thousands
      for (let i = 0; i < l.size; i++) {
        x.a = l.a[i];
        x.p = l.p[i];
        x.vs = l.vs[i];
        x.gp = l.gp[i];
        x.gw = l.gw[i];
        c[i] = stat(x, k);
      }
    } else c = Float64Array.from(l[k as keyof typeof PLAIN], (v) => v ?? 0);
    columns.set(k, c);
  }
  return c;
}
/** The share of games an average player would lose against this rating, in percent: TETR.IO's own formula. */
const gxe = (gl: number, rd: number) => 100 / (1 + 10 ** (((1500 - gl) * Math.PI) / Math.sqrt(3 * Math.LN10 ** 2 * rd ** 2 + 2500 * (64 * Math.PI ** 2 + 147 * Math.LN10 ** 2))));
/** The numbers of a day of old. TR has its own graph, and what counts all games is not known of then. */
export const dayNumbers = ([, gl, rd, a, p, vs]: DayRow): Numbers => ({ tr: 0, a, p, vs, gx: gl ? gxe(gl, rd) : 0, gp: 0, gw: 0, gl, rd });

/** The place this value has among everyone ranked, for a "?" the one it would have. The row of `own` is up to a day old, so the player is not measured against it. */
export function placeOf(l: Ladder, k: Stat, v: number, own?: string): number {
  const c = column(l, k);
  const row = own === undefined ? undefined : l.row.get(own);
  // Profiles collected before had less of the GXE: the ladder's own is the same one, only exact
  if (k === "gx" && row !== undefined && Math.abs(c[row] - v) <= 0.0005001) v = c[row];
  let above = 0;
  for (const x of c) if (x > v) above++;
  if (row !== undefined && c[row] > v) above--;
  return above + 1;
}
/** Share of ranked players down to this value, 0..100. */
export const topShare = (l: Ladder, k: Stat, v: number, own?: string) => (placeOf(l, k, v, own) / (l.size + (own !== undefined && l.row.has(own) ? 0 : 1))) * 100;

/** The TR that goes with these APM, PPS and VS, and between which half of those who play like this are. The two hundred ranked
 *  players nearest to it show how TR rises with each number there, the nearer the more they count; a plain average would hold
 *  the very best down to those below them. Tried on players left out (2026-12-27), off by for half of them: 57 for the first ten,
 *  about 160 for the first thousand, 300 to the 5,000th, 590 below the 15,000th. Tetra Stats' formula, made for the old TR,
 *  is off by 2,000. Null when hardly anyone plays like it. */
export function likelyTr(l: Ladder, { a, p, vs }: Pick<Numbers, "a" | "p" | "vs">, own?: string): { tr: number; low: number; high: number } | null {
  if (!(a > 0 && p > 0 && vs > 0) || l.size < 1000) return null;
  const at = [Math.log(a), Math.log(p), Math.log(vs)];
  const skip = own === undefined ? undefined : l.row.get(own);
  const far = new Float64Array(l.size);
  for (let i = 0; i < l.size; i++)
    far[i] = i === skip || !(l.a[i] > 0 && l.p[i] > 0 && l.vs[i] > 0) ? Infinity : (Math.log(l.a[i]) - at[0]) ** 2 + (Math.log(l.p[i]) - at[1]) ** 2 + (Math.log(l.vs[i]) - at[2]) ** 2;
  const near = far.slice().sort();
  if (near[4] > 0.3 ** 2) return null;
  // TR squeezes together towards 25,000, so the line is laid through its logit
  const bend = (tr: number) => Math.log(Math.max(1, tr) / Math.max(1, 25000 - tr));
  const back = (y: number) => 25000 / (1 + Math.exp(-y));
  const rows: { x: number[]; y: number; w: number }[] = [];
  for (let i = 0; i < l.size && rows.length < 200; i++)
    if (far[i] <= near[199]) rows.push({ x: [1, Math.log(l.a[i]) - at[0], Math.log(l.p[i]) - at[1], Math.log(l.vs[i]) - at[2]], y: bend(l.tr[i]), w: Math.max(1e-4, (1 - (far[i] / near[199]) ** 1.5) ** 3) });
  // Weighted least squares; the small addition keeps a slope from running wild where all of them play alike
  const m = [0, 1, 2, 3].map((r) => [...[0, 1, 2, 3].map((c) => rows.reduce((sum, q) => sum + q.w * q.x[r] * q.x[c], r === c && r ? 0.05 : 0)), rows.reduce((sum, q) => sum + q.w * q.x[r] * q.y, 0)]);
  for (let c = 0; c < 4; c++) {
    const top = m.slice(c).reduce((best, row) => (Math.abs(row[c]) > Math.abs(best[c]) ? row : best));
    m.splice(m.indexOf(top), 1);
    m.splice(c, 0, top);
    for (const row of m) if (row !== top) for (let k = 4, f = row[c] / top[c]; k >= c; k--) row[k] -= f * top[k];
  }
  const line = m.map((row, c) => row[4] / row[c]);
  // How far those players are off the line, the nearer counting more
  const off = rows.map((q) => ({ d: q.y - q.x.reduce((sum, v, c) => sum + v * line[c], 0), w: q.w })).sort((q, r) => q.d - r.d);
  const all = off.reduce((sum, q) => sum + q.w, 0);
  const quarter = (share: number) => {
    let sum = 0;
    return off.find((q) => (sum += q.w) >= all * share)!.d;
  };
  return { tr: back(line[0]), low: back(line[0] + quarter(0.25)), high: back(line[0] + quarter(0.75)) };
}

// ---------------------------------------------------------------- profiles

export const hasLive = () => Boolean(getChProxyUrl());

/** The answer; null when TETR.IO says that there is no such thing. Throws when it could not be asked. */
async function api(path: string): Promise<any> {
  await liveTurn();
  const j = await (await fetch(`${getChProxyUrl()}/api/${path}`)).json(); // no time limit: the app makes requests wait their turn
  if (j.success) return j.data;
  // The app answers without a reason when it has no connection, and passes on what TETR.IO says when it is too busy
  const why = String(j.error?.msg ?? "");
  const none = /^users\/[^/]+$/.test(path) ? /no such|not found/i.test(why) : why && !/rate|limit|too many|server|internal|time|later/i.test(why);
  if (none) return null;
  throw new Error(why || `no answer: ${path}`);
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
  vs?: number; // not in what was kept before
  gp?: number; // league games this season
  s?: number; // official place, if looked up on this device
  pl?: 1; // the places of old were collected as well
  at?: number; // when it was looked up on this device; 0 while the league part is not there
}
/** Players whose full profile was collected. */
async function loadCollected(): Promise<Map<string, Known>> {
  const d = await file<{ users: Known[] }>("data/index.json").catch(() => ({ users: [] as Known[] }));
  return new Map(d.users.map((x) => [x.u, x]));
}
/** Whether this was looked up after the ladder was collected. */
export const newerThan = (l: Ladder, k?: Known) => !!k && k.tr > 0 && (k.at || 0) > time(l.at);
/** Those, and everyone this device has looked up. */
export async function loadKnown(): Promise<Map<string, Known>> {
  const all = await loadCollected();
  for (const [u, m] of met()) {
    const k = all.get(u);
    if (!k) all.set(u, m);
    else if ((m.at || 0) > Date.now() - 24 * 3600_000) all.set(u, { ...m, av: Math.max(m.av, k.av) }); // those collected are renewed about once a day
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
const AGE = 10 * 60_000; // placement games go on
const MOST_ASKED = 10;
const nobody = new Set<string>();
const knownAs = (u: string, x: any, lg: any): Known => ({
  u, i: x._id, av: x.avatar_revision || 0, c: x.country || "", r: lg?.rank || "z", tr: lg?.tr ?? 0, a: lg?.apm || 0, p: lg?.pps || 0, gp: lg?.gamesplayed || 0, s: lg?.standing > 0 ? lg.standing : 0, at: lg ? Date.now() : 0
});
let turn = 0;
let looking = 0; // profiles on their way, which go first
async function inTurn(path: string) {
  const at = Math.max(turn, Date.now());
  turn = at + 1000;
  await new Promise((ok) => setTimeout(ok, at - Date.now()));
  return api(path);
}
/**
 * Looks up those in the list nothing is known of, and after ten minutes again those not on the ladder.
 * One request a second; says when each is there. With `fresh` everyone whose numbers here are older than ten minutes.
 */
export async function meetMissing(names: string[], alive: () => boolean, there: (name: string, known: Map<string, Known>) => void, fresh = false) {
  if (!hasLive()) return;
  const [collected, f] = await Promise.all([loadCollected(), loadField()]);
  let left = MOST_ASKED;
  for (const name of new Set(names)) {
    const row = f.row.get(name) ?? -1;
    const m = met().get(name);
    const lately = m && Date.now() - (m.at || 0) < AGE;
    const id = m?.i ?? keptIds()[name];
    if (nobody.has(name) || (fresh ? lately : collected.has(name) || (row >= 0 ? m || f.id(row) : lately))) continue;
    if (!alive() || !left--) return;
    try {
      const same = m && Date.now() - (m.at || 0) < 24 * 3600_000; // names and pictures change now and then
      const u = same ? { _id: m.i, avatar_revision: m.av, country: m.c, username: name } : await inTurn(`users/${id ?? encodeURIComponent(name)}`);
      if (!u) nobody.add(name);
      if (!u) continue;
      const now: string = u.username || name;
      heard.set(u._id, now);
      moveName(name, now);
      if (!same) meet(knownAs(now, u, null));
      if ((row < 0 || fresh) && alive()) meet(knownAs(now, u, (await inTurn(`users/${u._id}/summaries/league`)) || {}));
      if (now !== name && alive()) {
        const known = await loadKnown();
        there(name, known.set(name, known.get(now)!)); // the list still has the name of before
      }
    } catch {
      // asked again the next time the list is looked at
    }
    if (alive() && met().has(name)) there(name, await loadKnown());
  }
}

/** What a profile is put together from, in the order it is asked for. */
export type Piece = "sum" | "recent" | "flow" | "pbs" | "news";
/** A profile as far as it is there. */
export interface Found {
  p: Profile;
  missing: ReadonlySet<Piece>; // on its way, with nothing older to show until then
  failed: ReadonlySet<Piece>; // could not be fetched, and there is nothing older to show
  busy: boolean; // still being asked for
  lost: boolean; // something could not be fetched, so what is shown is old or has holes: worth another try
}
/** Is shown each stage; false when nobody is looking any more, which stops the lookup there. */
export type Step = (x: Found) => boolean;
const NONE: ReadonlySet<Piece> = new Set();
const found = (p: Profile, busy = false, lost = false): Found => ({ p, missing: NONE, failed: NONE, busy, lost });

export const FRESH = 120_000; // the API's answers are good for a few minutes, so asking sooner brings nothing new

/**
 * The full profile: what is on the device or on the site at once, then live where that is possible.
 * null: there is no such player, or without live lookups nobody who was collected. Throws when nothing could be fetched.
 * Two players side by side need no graphs: then without the slower half, and a collected one just as collected.
 */
export async function loadProfile(name: string, step: Step, graphs = true): Promise<Found | null> {
  const live = hasLive();
  const read = async () => {
    const { users } = await file<{ users: Known[] }>("data/index.json");
    return users.some((x) => x.u === name) ? file<Profile>(`data/u/${name}.json`) : null;
  };
  const p = await (live ? read().catch(() => null) : read());
  if (p && (!live || !graphs)) return found(p);
  if (!live) return null;
  const old = (await lookedUp()).get(name);
  const got = p ? time(p.at) : 0;
  looking++;
  try {
    return await lookUp(name, p && got > (old?.got ?? 0) ? { name, got, p } : old, step, graphs);
  } finally {
    looking--;
    turn = Date.now() + 1000;
  }
}

interface Kept {
  name: string;
  got: number;
  p: Profile;
}
const KEPT = "profiles";
const KEPT_MOST = 30;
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
async function lookUp(name: string, old: Kept | undefined, step: Step, graphs: boolean): Promise<Found | null> {
  if (old && Date.now() - old.got < FRESH) return found(old.p);
  if (old && !step(found(old.p, true))) return found(old.p, true);
  let u: any;
  try {
    u = await api(`users/${encodeURIComponent(name)}`);
    // TETR.IO leads from the last name to the one of today, but not from those before it, and someone else may have taken it
    const id = keptIds()[name] ?? old?.p.id;
    if (id && u?._id !== id) {
      const meant = await api(`users/${id}`).catch(() => null);
      if (meant?.username) moveName(name, meant.username);
      u ??= meant;
    }
  } catch (err) {
    if (!old) throw err;
    return found(old.p, false, true);
  }
  if (u && old && old.p.id !== u._id) old = undefined; // of the one who had the name before
  if (u?.username) {
    heard.set(u._id, u.username);
    moveName(name, u.username);
    name = u.username;
  }
  if (!u) return old ? found(old.p) : null;
  const raw = { u, s: null as any, flow: null as any, score: null as any, recent: null as any, news: null as any };
  const asks = ([
    ["sum", "s", `users/${u._id}/summaries`],
    ["recent", "recent", `users/${u._id}/records/league/recent?limit=25`],
    ["flow", "flow", `labs/leagueflow/${u._id}`],
    ["pbs", "score", `labs/scoreflow/${u._id}/40l`],
    ["news", "news", `news/user_${u._id}?limit=15`]
  ] as [Piece, keyof typeof raw, string][]).slice(0, graphs ? 5 : 2);
  const missing = new Set<Piece>(old ? [] : asks.map(([piece]) => piece));
  const failed = new Set<Piece>();
  let lost = false;
  const now = (busy: boolean): Found => {
    const p = shapeProfile({ ...raw, s: raw.s || {} }, new Date().toISOString().slice(0, 16) + "Z");
    const o = old?.p;
    if (o && !raw.s) Object.assign(p, { at: o.at, league: o.league, modes: o.modes, zen: o.zen, ach: o.ach });
    if (o && !raw.recent) p.recent = o.recent;
    if (o && !raw.flow) p.flow = o.flow;
    if (o && !raw.score) Object.assign(p, { pbs: o.pbs, runs: o.runs });
    if (o && !raw.news) p.news = o.news;
    return { p, missing: new Set(missing), failed: new Set(failed), busy, lost };
  };
  for (const [piece, key, path] of asks) {
    if (!step(now(true))) return now(true);
    try {
      raw[key] = await api(path).catch(async (err) => {
        if (lost) throw err; // once is enough
        await new Promise((ok) => setTimeout(ok, 1500));
        return api(path);
      });
    } catch {
      lost = true;
      if (!old) failed.add(piece);
    }
    missing.delete(piece);
    if (piece === "sum" && raw.s) meet(knownAs(name, u, raw.s.league || {}));
  }
  const x = now(false);
  if (graphs && !lost) await keep({ name, got: Date.now(), p: x.p });
  return x;
}

/** A day of season 1: its TR, and the rest as in a `DayRow` (no place was kept). */
export type OldDay = [day: number, tr: number, row: DayRow];
/** The lines of the archive: date, games, wins, TR, Glicko, RD, APM, PPS, VS. */
export function oldDays(csv: string): OldDay[] {
  const out: OldDay[] = [];
  for (const line of csv.split("\n")) {
    const [date, , , ...rest] = line.trim().split(",");
    const [tr, gl, rd, a, p, vs] = rest.map((v) => Number(v) || 0);
    if (/^\d{4}-\d\d-\d\d$/.test(date) && tr > 0) out.push([Date.parse(date) / 86400000, Number(tr.toFixed(1)), [0, Number(gl.toFixed(1)), Number(rd.toFixed(1)), a, p, vs]]);
  }
  return out.sort((x, y) => x[0] - y[0]);
}
/**
 * Season 1 day by day, up to March 2024. TETR.IO itself only tells how it ended; this is p1nkl0bst3r's archive, as Tetra Stats
 * hands it to any page. It takes that server ten seconds, so it is asked for one player when someone wants to see it, and kept.
 */
export async function loadOldDays(id: string): Promise<OldDay[]> {
  const key = `season1:${id}`;
  const had = await loadLocal<OldDay[]>(key).catch(() => undefined);
  if (had) return had;
  const r = await fetch(`https://ts.dan63.by/oskware_bridge.php?endpoint=TLHistory&user=${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(45000), referrerPolicy: "no-referrer", credentials: "omit" });
  if (!r.ok && r.status !== 404) throw new Error(`HTTP ${r.status}`);
  const text = r.ok ? (await r.text()).trim() : "";
  const days = oldDays(text);
  if (text && !days.length) throw new Error("not the archive");
  await saveLocal(key, days).catch(() => {}); // it is over and does not change
  return days;
}

/**
 * How the days ended: place, Glicko, APM and so on. What the site has collected comes first, then the rest from TETR.IO,
 * one request a second (see `fillDays`). `count` is about how many matches there were in them.
 * `step` is called before each request and says whether to go on. What was asked once is kept on this device.
 */
export async function loadDays(id: string, name: string, days: number[], count: number, at: Map<number, DayRow>, step: () => boolean) {
  const key = `days3:${id}`;
  const today = kday(Date.now());
  const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
  type Row = [day: number, ...DayRow];
  const add = (list?: Row[]) => {
    for (const [d, ...row] of list || []) if (!at.has(d)) at.set(d, row);
  };
  let rough = false;
  add(await loadLocal<Row[]>(key).catch(() => undefined));
  if ((await loadCollected()).get(name)?.pl) {
    const got = await file<{ id: string; v?: number; d: Row[] }>(`data/pl/${name}.json`).catch(() => null);
    if (got?.id === id && (got.v ?? 0) >= 2) add(got.d);
    rough = got?.v === 2; // counted matches without a contest; to be replaced, so not to be kept here
  }
  if (!hasLive()) return;
  try {
    await fillDays(id, days, count, at, inTurn, async () => {
      while (step()) {
        if (!looking) return true;
        await wait(300);
      }
      return false;
    });
  } finally {
    if (!rough) await saveLocal(key, [...at].filter(([d]) => d < today).map(([d, row]) => [d, ...row])).catch(() => {}); // today goes on
  }
}

const runsOf = new Map<string, { got: number; runs: Run[] }>();
/** The 25 newest 40L runs, newest first (`r` is "" once TETR.IO has deleted the replay); null where nothing can be looked up. */
/** The league matches before a time, newest first, and whether that was all there are. */
export async function olderMatches(id: string, before: number, most = 50): Promise<{ list: Match[]; end: boolean }> {
  const d = await inTurn(`users/${id}/records/league/recent?limit=${most}&after=${before}:0:0`);
  if (!d?.entries) throw new Error("no answer");
  return { list: matches(d, id), end: d.entries.length < most };
}

export async function loadRuns(id: string): Promise<Run[] | null> {
  if (!hasLive()) return null;
  const hit = runsOf.get(id);
  if (hit && Date.now() - hit.got < FRESH) return hit.runs;
  const d = await api(`users/${id}/records/40l/recent?limit=25`);
  const runs = ((d?.entries || []) as any[]).map((e) => run(e, "40l"));
  runsOf.set(id, { got: Date.now(), runs });
  return runs;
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
const IDS = "ttr_ch_ids";
/** Whose the names kept on this device are: names change, ids do not. */
function keptIds(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(IDS) || "{}") || {};
  } catch {
    return {};
  }
}
function keepIds(x: Record<string, string>) {
  try {
    localStorage.setItem(IDS, JSON.stringify(x));
  } catch {
    // private mode
  }
}
/** Someone goes by another name now: what is kept here under the old one goes over to it. */
function moveName(was: string, now: string) {
  if (was === now) return;
  for (const key of ["ttr_ch_stars", "ttr_ch_recent"]) {
    const all = stored(key);
    if (all.includes(was)) store(key, [...new Set(all.map((x) => (x === was ? now : x)))]);
  }
  if (me() === was) setMe(now);
  const ids = keptIds();
  if (ids[was]) {
    ids[now] ??= ids[was];
    delete ids[was];
    keepIds(ids);
  }
  const seen = met();
  if (seen.delete(was)) {
    try {
      localStorage.setItem(MET, JSON.stringify([...seen.values()]));
    } catch {
      // private mode
    }
  }
  void lookedUp().then((all) => all.delete(was));
}
/** With a new ladder: the favourites, those seen lately and oneself under the names of today. */
function followNames(f: Field) {
  const [had, seen] = [keptIds(), met()];
  for (const name of new Set([...stars(), ...recents(), me()])) {
    const now = nameNow(had[name] ?? seen.get(name)?.i, name);
    if (now !== name) moveName(name, now);
  }
  const ids: Record<string, string> = {};
  for (const name of new Set([...stars(), ...recents(), me()])) {
    const id = had[name] ?? seen.get(name)?.i ?? (f.row.has(name) ? f.id(f.row.get(name)!) : "");
    if (id && name) ids[name] = id;
  }
  keepIds(ids);
}

export const stars = () => stored("ttr_ch_stars");
export function toggleStar(name: string): boolean {
  const all = stars();
  const on = !all.includes(name);
  store("ttr_ch_stars", on ? [...all, name] : all.filter((x) => x !== name));
  dispatchEvent(new Event("ttr-stars")); // the list beside the page
  return on;
}
export const recents = () => stored("ttr_ch_recent");
export const addRecent = (name: string) => store("ttr_ch_recent", [name, ...recents().filter((x) => x !== name)].slice(0, 12));

/** "2026-12-24T04:32Z" as a time. */
const time = (at: string) => Date.parse(at.replace(/(T\d\d:\d\d)Z$/, "$1:00Z"));
/** The same in the reader's own time, short. */
export function showable(at: string): string {
  const d = new Date(time(at));
  return Number.isNaN(+d) ? at : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export interface Tops {
  list: { m: string; i: string; u: string; c: string; av?: number; v: number }[];
}
export const loadTops = () => file<Tops>("data/tops.json");

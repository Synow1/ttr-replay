// The fingers on the phone, laid over a replay. The app writes down every touch with the time of day (Touches.java), the
// replay has every key with its frame: where the two rows of keys fall together, they are the same game.
import type { ParsedReplay, ParsedRoundPlayer } from "./replay";

export const TOUCH_HEAD = "TTRTOUCH";

export interface PadButton {
  id: string;
  key: string;
  x: number;
  y: number;
  size: number;
  ratio: number; // width to height
}
export interface PadLayout {
  w: number;
  h: number;
  buttons: PadButton[];
}
/** One finger from coming down to going up. Places in dp, times in ms: of the day at first, of the round in a track. */
export interface Touch {
  t: number;
  end: number;
  x: number;
  y: number;
  button: string; // the last one it was on, "" for none
  stray: boolean; // on no button, or so far between two that the hand-following line decided: where a wrong key is most likely
  slides: { t: number; x: number; y: number; button: string }[];
  pad: PadLayout;
}
interface Press {
  t: number;
  what: string;
}
export interface TouchRecord {
  touches: Touch[];
  presses: Press[];
}

// What the keys do in TETR.IO unless someone has changed them
const DOES: Record<string, string> = {
  LEFT: "moveLeft",
  RIGHT: "moveRight",
  DOWN: "softDrop",
  SPACE: "hardDrop",
  UP: "rotateCW",
  X: "rotateCW",
  Z: "rotateCCW",
  A: "rotate180",
  C: "hold"
};
const AT_MOST = 50; // ms: a finger without an end, when the app was left

/** How far a place is outside a button, in dp; below 0 inside. The same measure as in PadView.java. */
export function beside(b: PadButton, x: number, y: number): number {
  const aside = Math.abs(x - b.x) - (b.size * b.ratio - b.size) / 2;
  return Math.hypot(Math.max(0, aside), y - b.y) - b.size / 2;
}

/** Reads what the app wrote, or null if it is something else. */
export function readTouches(text: string): TouchRecord | null {
  if (!text.startsWith(TOUCH_HEAD)) return null;
  const touches: Touch[] = [];
  const presses: Press[] = [];
  const down = new Map<string, Touch>();
  let day = 0;
  let pad: PadLayout | null = null;
  const press = (t: number, id: string) => {
    const what = DOES[pad!.buttons.find((b) => b.id === id)?.key ?? ""];
    if (what) presses.push({ t, what });
  };
  const close = (f: string, t: number) => {
    const c = down.get(f);
    if (c) c.end = Math.max(c.t, t);
    down.delete(f);
  };
  for (const line of text.split("\n")) {
    const p = line.trim().split(" ");
    const t = day + Number(p[1]);
    if (p[0] === "N") {
      day = Number(p[1]);
      pad = null;
      down.clear();
    } else if (p[0] === "L") {
      const buttons = p.slice(4).map((s) => {
        const [id, key, x, y, size, ratio] = s.split(":");
        return { id, key, x: Number(x), y: Number(y), size: Number(size), ratio: Number(ratio) };
      });
      pad = { w: Number(p[2]), h: Number(p[3]), buttons };
    } else if (!pad || !Number.isFinite(t)) continue;
    else if (p[0] === "d" && p.length >= 7) {
      close(p[2], t);
      const [x, y] = [Number(p[3]), Number(p[4])];
      const button = p[5] === "-" ? "" : p[5];
      const b = pad.buttons.find((o) => o.id === button);
      const c: Touch = { t, end: t + AT_MOST, x, y, button, stray: !b || !["=", "-"].includes(p[6]), slides: [], pad };
      touches.push(c);
      down.set(p[2], c);
      if (button) press(t, button);
    } else if (p[0] === "s" && p.length >= 6) {
      const c = down.get(p[2]);
      if (!c) continue;
      c.slides.push({ t, x: Number(p[3]), y: Number(p[4]), button: p[5] });
      c.end = t + AT_MOST;
      press(t, p[5]);
    } else if (p[0] === "u") close(p[2], t);
    else if (p[0] === "c") for (const f of [...down.keys()]) close(f, t);
  }
  return { touches, presses };
}

/** The keys a player pressed in a round, in ms from its start. */
const keysOf = (p: ParsedRoundPlayer): Press[] =>
  p.events.filter((e) => e.type === "keydown" && e.data?.key).map((e) => ({ t: ((e.frame + (Number(e.data.subframe) || 0)) * 1000) / 60, what: String(e.data.key) }));

const BIN = 10; // ms
const NEAR = 60;

/** The start of the round on the clock of the touches at which the most keys fall together, between two moments. */
function vote(keys: Press[], by: Map<string, number[]>, from: number, to: number): number | null {
  const votes = new Map<number, number>();
  for (const k of keys) {
    const ts = by.get(k.what);
    if (!ts) continue;
    for (let i = lowest(ts, from + k.t); i < ts.length && ts[i] <= to + k.t; i++) {
      const bin = Math.round((ts[i] - k.t) / BIN);
      votes.set(bin, (votes.get(bin) ?? 0) + 1);
    }
  }
  let best: number | null = null;
  let most = 0;
  for (const bin of votes.keys()) {
    let n = 0;
    for (let d = -2; d <= 2; d++) n += votes.get(bin + d) ?? 0;
    if (n > most) [most, best] = [n, bin];
  }
  return best === null ? null : best * BIN;
}

function lowest(ts: number[], t: number): number {
  let [a, b] = [0, ts.length];
  while (a < b) {
    const m = (a + b) >> 1;
    if (ts[m] < t) a = m + 1;
    else b = m;
  }
  return a;
}

/** How far each key is from a press of its kind, and NaN for those without one. */
function apart(keys: Press[], by: Map<string, number[]>, start: number): number[] {
  return keys.map((k) => {
    const ts = by.get(k.what) ?? [];
    const i = lowest(ts, start + k.t);
    const d = [ts[i - 1], ts[i]].map((t) => (t ?? Infinity) - start - k.t).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
    return Math.abs(d) <= NEAR ? d : NaN;
  });
}

const share = (d: number[]) => d.filter((x) => !Number.isNaN(x)).length / Math.max(1, d.length);
const middle = (d: number[]) => d.filter((x) => !Number.isNaN(x)).sort((a, b) => a - b)[Math.floor(d.filter((x) => !Number.isNaN(x)).length / 2)] ?? 0;

const PART = 24; // keys

/** Where a round begins on the clock of the touches, in pieces: after a standstill of the phone the rest comes later. */
function begins(keys: Press[], by: Map<string, number[]>, from: number, to: number): { t: number; at: number }[] | null {
  if (keys.length < 5) return null;
  const some = Math.max(0, Math.floor(keys.length / 2) - 30); // sixty in a row are as good as all
  let start = vote(keys.slice(some, some + 60), by, from, to);
  if (start === null) return null;
  if (some) start = vote(keys.slice(0, 60), by, Math.max(from, start - 3000), Math.min(to, start + 3000)) ?? start; // it stood still before those
  const pieces: { t: number; at: number }[] = [];
  let good = 0;
  let at = start;
  for (let i = 0; i < keys.length; i += PART) {
    const part = keys.slice(i, i + PART);
    let d = apart(part, by, at);
    if (share(d) < 0.7 && part.length >= 8) {
      const other = vote(part, by, at - 3000, at + 3000);
      const e = other === null ? [] : apart(part, by, other);
      if (share(e) > share(d)) [d, at] = [e, other!];
    }
    good += share(d) * part.length;
    if (share(d) >= 0.7) at += middle(d);
    pieces.push({ t: part[0].t, at });
  }
  return good / keys.length >= (keys.length < 20 ? 0.9 : 0.75) ? pieces : null;
}

/** The touches of one round, in ms from its start. */
export class TouchTrack {
  readonly strays: number[]; // ms

  constructor(readonly touches: Touch[]) {
    this.strays = touches.filter((c) => c.stray && c.t > 0).map((c) => c.t);
  }

  /** The buttons as they lay then. */
  pad(ms: number): PadLayout {
    return this.touches[Math.max(0, this.#before(ms) - 1)].pad;
  }

  /** The fingers on the glass, and those that left it less than `after` ms ago. */
  now(ms: number, after: number): Touch[] {
    const r: Touch[] = [];
    for (let i = this.#before(ms) - 1; i >= 0 && this.touches[i].t > ms - 8000; i--) if (this.touches[i].end + after > ms) r.push(this.touches[i]);
    return r;
  }

  /** How many came down up to here. */
  #before(ms: number): number {
    let [a, b] = [0, this.touches.length];
    while (a < b) {
      const m = (a + b) >> 1;
      if (this.touches[m].t <= ms) a = m + 1;
      else b = m;
    }
    return a;
  }
}

export interface TouchMatch {
  userId: string; // whose fingers they are
  rounds: (TouchTrack | null)[];
}

/** Finds the touches that made this replay, or null. `near`: only those around the time the replay gives. */
export function fitTouches(r: ParsedReplay, rec: TouchRecord, near = true): TouchMatch | null {
  const ended = Date.parse(r.ts);
  const all = rec.presses.length;
  if (!all) return null;
  const [lo, hi] = near && ended ? [ended - 3 * 3600e3, ended + 15 * 60e3] : [rec.presses[0].t - 1e4, rec.presses[all - 1].t];
  const by = new Map<string, number[]>();
  for (const p of rec.presses) if (p.t >= lo && p.t <= hi) by.get(p.what)?.push(p.t) ?? by.set(p.what, [p.t]);
  if (!by.size) return null;
  for (const who of r.players) {
    const rounds = r.rounds.map((round, i) => {
      const p = round.players.find((o) => o.userId === who.id);
      return { i, keys: p ? keysOf(p) : [], ms: round.maxFrame / 0.06, found: null as { t: number; at: number }[] | null };
    });
    // The longest round cannot be mistaken; each of the others lies between those found already
    for (const o of [...rounds].sort((a, b) => b.keys.length - a.keys.length)) {
      const before = rounds.slice(0, o.i).reverse().find((q) => q.found);
      const after = rounds.slice(o.i + 1).find((q) => q.found);
      o.found = begins(o.keys, by, before ? before.found![0].at + before.ms - 500 : lo, after ? after.found![0].at - o.ms + 3000 : hi);
      if (!o.found && !before && !after) break; // somebody else
    }
    if (!rounds.some((o) => o.found)) continue;
    return { userId: who.id, rounds: rounds.map((o) => (o.found ? cut(rec.touches, o.found, o.ms) : null)) };
  }
  return null;
}

function cut(touches: Touch[], pieces: { t: number; at: number }[], ms: number): TouchTrack | null {
  const mine: Touch[] = [];
  for (const c of touches) {
    if (c.end < pieces[0].at - 3000 || c.t > pieces[pieces.length - 1].at + ms + 1000) continue;
    const at = (pieces.filter((p) => c.t >= p.at + p.t - NEAR).pop() ?? pieces[0]).at;
    mine.push({ ...c, t: c.t - at, end: c.end - at, slides: c.slides.map((s) => ({ ...s, t: s.t - at })) });
  }
  return mine.length ? new TouchTrack(mine.sort((a, b) => a.t - b.t)) : null;
}

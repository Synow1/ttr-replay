import { RoundRunner, type ParsedReplay, type ParsedRound } from "./engine";

// Plays rounds without showing them, to know what happens when: attack over time, stack height, big moments.

export interface AttackEvent {
  f: number;
  p: number; // index in round.players
  sent: number; // lines that got through, after cancelling
  lines: number;
  combo: number;
  surge: number;
  pc: boolean;
}

export interface Highlight {
  round: number;
  f: number; // first frame of the moment
  to: number; // last one
  p: number;
  label: string;
  score: number;
}

export interface RoundAnalysis {
  round: number;
  frames: number;
  attacks: AttackEvent[];
  /** Sampled every SAMPLE frames, one array per player; attack and pieces are running totals. */
  attack: number[][];
  pieces: number[][];
  height: number[][];
  highlights: Highlight[];
  /** Biggest spike of each player. */
  spike: number[];
}

export const SAMPLE = 15;
const SPIKE_GAP = 60; // as in the game: attacks at most this far apart add up to one spike
const SPIKE_MIN = 10;

const cache = new WeakMap<ParsedRound, Promise<RoundAnalysis>>();

export function analyzeRound(replay: ParsedReplay, index: number): Promise<RoundAnalysis> {
  const rd = replay.rounds[index];
  let hit = cache.get(rd);
  if (!hit) {
    hit = run(replay, index);
    cache.set(rd, hit);
    hit.catch(() => cache.delete(rd));
  }
  return hit;
}

const pause = () => new Promise<void>((r) => setTimeout(r, 0));

async function run(replay: ParsedReplay, index: number): Promise<RoundAnalysis> {
  await pause();
  const runner = new RoundRunner(replay, index);
  const n = runner.players.length;
  const per = () => Array.from({ length: n }, () => [] as number[]);
  const out: RoundAnalysis = { round: index, frames: runner.maxFrame, attacks: [], attack: per(), pieces: per(), height: per(), highlights: [], spike: new Array(n).fill(0) };
  const total = new Array(n).fill(0);

  runner.players.forEach((sim, p) => {
    sim.engine.events.on("falling.lock", (res) => {
      const sum = (g: number[]) => g.reduce((a, b) => a + b, 0);
      if (sim.attacks) total[p] += sum(res.rawGarbage);
      if (!res.lines) return;
      out.attacks.push({
        f: sim.currentFrame,
        p,
        sent: sim.attacks ? sum(res.garbage) : 0,
        lines: res.lines,
        combo: Math.max(0, res.stats.combo),
        surge: res.surge,
        pc: sim.engine.board.perfectClear
      });
    });
  });

  let sliceEnd = performance.now() + 6;
  while (!runner.isEnded) {
    if (runner.frame % SAMPLE === 0) {
      runner.players.forEach((sim, p) => {
        out.attack[p].push(total[p]);
        out.pieces[p].push(sim.engine.stats.pieces);
        out.height[p].push(stackHeight(sim.engine.board.state));
      });
    }
    runner.step(false);
    // Short slices, so playback stays smooth meanwhile
    if (performance.now() > sliceEnd) {
      await pause();
      sliceEnd = performance.now() + 6;
    }
  }
  out.attack.forEach((a, p) => a.push(total[p]));
  out.pieces.forEach((a, p) => a.push(runner.players[p].engine.stats.pieces));
  out.height.forEach((a) => a.push(a[a.length - 1] ?? 0));
  out.highlights = findHighlights(out);
  return out;
}

function stackHeight(state: readonly (readonly unknown[])[]): number {
  for (let r = state.length - 1; r >= 0; r--) if (state[r]?.some(Boolean)) return r + 1;
  return 0;
}

function findHighlights(a: RoundAnalysis): Highlight[] {
  const found: Highlight[] = [];
  const add = (f: number, to: number, p: number, label: string, score: number) => found.push({ round: a.round, f, to, p, label, score });
  for (let p = 0; p < a.attack.length; p++) {
    const mine = a.attacks.filter((e) => e.p === p);
    let first = 0;
    let last = -1e9;
    let sum = 0;
    let surge = 0;
    const close = () => {
      a.spike[p] = Math.max(a.spike[p], sum);
      if (sum >= SPIKE_MIN) add(first, last, p, surge ? `${sum}줄 스파이크 (서지 ${surge})` : `${sum}줄 스파이크`, sum * 1.5);
    };
    for (const e of mine.filter((e) => e.sent > 0)) {
      if (e.f - last > SPIKE_GAP) {
        close();
        first = e.f;
        sum = 0;
        surge = 0;
      }
      sum += e.sent;
      surge = Math.max(surge, e.surge);
      last = e.f;
    }
    close();

    mine.forEach((e, i) => {
      if (e.pc) add(e.f, e.f, p, "올클리어", 30);
      const next = mine[i + 1];
      if (e.combo >= 7 && !(next && next.combo > e.combo)) {
        let start = i;
        while (start > 0 && mine[start - 1].combo < mine[start].combo && mine[start - 1].combo > 0) start--;
        add(mine[start].f, e.f, p, `${e.combo}콤보`, e.combo * 2.5);
      }
    });

    // Close to topping out, then back to a low stack within ten seconds
    const h = a.height[p];
    for (let i = 0; i < h.length; i++) {
      if (h[i] < 17) continue;
      const until = Math.min(h.length, i + 600 / SAMPLE);
      let j = i;
      while (j < until && h[j] > 7) j++;
      if (j < until) {
        add(i * SAMPLE, j * SAMPLE, p, `위기 탈출 (${h[i]}줄 → ${h[j]}줄)`, 24);
        i = j;
      }
    }
  }
  return found.sort((x, y) => x.f - y.f);
}

/** Value per minute (or per second) over a trailing window, from a running total. */
export function rate(total: number[], windowSec: number, per: number): number[] {
  const w = (windowSec * 60) / SAMPLE;
  return total.map((v, i) => {
    const from = Math.max(0, i - w);
    const sec = Math.max(2, ((i - from) * SAMPLE) / 60);
    return ((v - total[from]) / sec) * per;
  });
}

// ---------------------------------------------------------------- numbers for one player

export interface PlayerNumbers {
  apm: number;
  pps: number;
  vs: number;
  sec: number;
  attack: number;
  sent: number;
  received: number;
  dug: number;
  pieces: number;
  inputs: number;
  holds: number;
  perfect: number;
  faults: number;
  spike: number;
  combo: number;
  b2b: number;
  clears: Record<string, number>;
}

/** From the official counters in the file. Rates over several rounds are weighted by play time, as TETR.IO does it. */
export function numbersFor(rounds: ParsedRound[], userId: string): PlayerNumbers | null {
  const ps = rounds.map((r) => r.players.find((p) => p.userId === userId)).filter((p) => p !== undefined);
  if (!ps.length) return null;
  const sum = (f: (s: any) => number | undefined) => ps.reduce((a, p) => a + (f(p.stats) || 0), 0);
  const max = (f: (s: any) => number | undefined) => ps.reduce((a, p) => Math.max(a, f(p.stats) || 0), 0);
  const time = (p: (typeof ps)[number]) => (p.stats.finaltime || (p.stopFrame / 60) * 1000) / 1000;
  const sec = ps.reduce((a, p) => a + time(p), 0);
  const mean = (k: "apm" | "pps" | "vs") => ps.reduce((a, p) => a + p.summary[k] * time(p), 0) / (sec || 1);
  const clears: Record<string, number> = {};
  for (const p of ps) for (const [k, v] of Object.entries(p.stats.clears || {})) clears[k] = (clears[k] || 0) + (Number(v) || 0);
  return {
    apm: mean("apm"),
    pps: mean("pps"),
    vs: mean("vs"),
    sec,
    attack: sum((s) => s.garbage?.attack),
    sent: sum((s) => s.garbage?.sent),
    received: sum((s) => s.garbage?.received),
    dug: sum((s) => s.garbage?.cleared),
    pieces: sum((s) => s.piecesplaced),
    inputs: sum((s) => s.inputs),
    holds: sum((s) => s.holds),
    perfect: sum((s) => s.finesse?.perfectpieces),
    faults: sum((s) => s.finesse?.faults),
    spike: max((s) => s.garbage?.maxspike),
    combo: max((s) => s.topcombo),
    b2b: max((s) => s.topbtb),
    clears
  };
}

/** Ratios the community uses. VS counts attack plus garbage lines cleared per second (x100), which gives the DS ones. */
export function derived(n: { apm: number; pps: number; vs: number }) {
  const dss = Math.max(0, n.vs / 100 - n.apm / 60);
  return {
    app: n.pps ? n.apm / 60 / n.pps : 0,
    dss,
    dsp: n.pps ? dss / n.pps : 0,
    vsapm: n.apm ? n.vs / n.apm : 0
  };
}

import type { RawReplayEvent } from "./engine";

// Finesse as TETR.IO counts it: how many presses beyond the fewest that put a piece in the same place.
// Worked out from the official results in the archive; every 40 LINES run there gives the same three numbers.
//   - Moves (tap or hold to the wall) and turns count one each. The fewest are found without the 180 key.
//   - Hold starts the count again for the new piece.
//   - A piece is let off once soft drop was released on it, since tucks and spins need extra presses.

type Cell = readonly [number, number]; // column, row from the bottom of the piece's box

const PIECES: Record<string, { n: number; cells: Cell[] }> = {
  i: { n: 4, cells: [[0, 2], [1, 2], [2, 2], [3, 2]] },
  j: { n: 3, cells: [[0, 2], [0, 1], [1, 1], [2, 1]] },
  l: { n: 3, cells: [[2, 2], [0, 1], [1, 1], [2, 1]] },
  o: { n: 2, cells: [[0, 1], [1, 1], [0, 0], [1, 0]] },
  s: { n: 3, cells: [[1, 2], [2, 2], [0, 1], [1, 1]] },
  t: { n: 3, cells: [[1, 2], [0, 1], [1, 1], [2, 1]] },
  z: { n: 3, cells: [[0, 2], [1, 2], [1, 1], [2, 1]] }
};
const WIDTH = 10;

/** The same for every way to end up on the same cells, whatever the height. */
function placeId(cells: readonly Cell[]): string {
  const low = Math.min(...cells.map((c) => c[1]));
  return cells.map(([x, y]) => `${x}:${y - low}`).sort().join();
}

function fewestPresses(symbol: string): Map<string, number> {
  const { n, cells } = PIECES[symbol];
  const turned: Cell[][] = [cells];
  for (let r = 1; r < 4; r++) turned.push(turned[r - 1].map(([x, y]) => [y, n - 1 - x]));
  const fits = (x: number, r: number) => turned[r].every(([a]) => x + a >= 0 && x + a < WIDTH);

  const out = new Map<string, number>();
  const seen = new Map<string, number>();
  const queue: [number, number][] = [[symbol === "o" ? 4 : 3, 0]];
  seen.set(queue[0].join(), 0);
  for (let next = queue.shift(); next; next = queue.shift()) {
    const [x, r] = next;
    const presses = seen.get(next.join())!;
    const id = placeId(turned[r].map(([a, b]) => [x + a, b]));
    if (!out.has(id)) out.set(id, presses);

    let left = x;
    while (fits(left - 1, r)) left--;
    let right = x;
    while (fits(right + 1, r)) right++;
    const to: [number, number][] = [[Math.max(left, x - 1), r], [Math.min(right, x + 1), r], [left, r], [right, r]];
    for (const turn of [1, 3]) {
      const r2 = (r + turn) % 4;
      const kicked = [x, x + 1, x - 1].find((q) => fits(q, r2));
      if (kicked !== undefined) to.push([kicked, r2]);
    }
    for (const t of to) {
      if (seen.has(t.join())) continue;
      seen.set(t.join(), presses + 1);
      queue.push(t);
    }
  }
  return out;
}

const tables = new Map<string, Map<string, number>>();
const PRESSES = new Set(["moveLeft", "moveRight", "rotateCW", "rotateCCW", "rotate180"]);

export interface FinesseState {
  combo: number;
  faults: number;
  perfect: number;
  presses: number;
  excused: boolean;
}

export class FinesseCounter {
  state: FinesseState = { combo: 0, faults: 0, perfect: 0, presses: 0, excused: false };

  /** One frame of input, in order, with the pieces that locked during it. */
  frame(events: readonly RawReplayEvent[], locked: { symbol: string; cells: [number, number][] }[]) {
    let next = 0;
    for (const ev of events) {
      const key = ev.data?.key;
      if (ev.type === "keyup") {
        if (key === "softDrop") this.state.excused = true;
      } else if (ev.type === "keydown") {
        if (key === "hold") this.#fresh();
        else if (key === "hardDrop") {
          if (next < locked.length) this.#lock(locked[next++]);
        } else if (PRESSES.has(key)) this.state.presses++;
      }
    }
    while (next < locked.length) this.#lock(locked[next++]); // came down by itself
  }

  #fresh() {
    this.state.presses = 0;
    this.state.excused = false;
  }

  #lock(piece: { symbol: string; cells: [number, number][] }) {
    if (!tables.has(piece.symbol) && PIECES[piece.symbol]) tables.set(piece.symbol, fewestPresses(piece.symbol));
    const extra = this.state.presses - (tables.get(piece.symbol)?.get(placeId(piece.cells)) ?? this.state.presses);
    if (extra > 0 && !this.state.excused) {
      this.state.faults += extra;
      this.state.combo = 0;
    } else {
      this.state.combo++;
      this.state.perfect++;
    }
    this.#fresh();
  }
}

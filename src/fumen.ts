import { encoder, Field, Mino } from "tetris-fumen";
import type { EncodePage } from "tetris-fumen/lib/encoder";
import { RoundRunner, type PlayerSimulator } from "./engine";
import type { ParsedReplay } from "./replay";

// Boards as fumen (tetris board notation), so they can be edited in any fumen editor.

const HEIGHT = 23;
const ROTATIONS = ["spawn", "right", "reverse", "left"] as const;

function fieldText(sim: PlayerSimulator): string {
  let text = "";
  for (let r = HEIGHT - 1; r >= 0; r--) {
    for (let x = 0; x < 10; x++) {
      const t = sim.engine.board.state[r]?.[x];
      const m = t ? String((t as any).mino ?? t).toUpperCase() : "";
      text += !m ? "_" : /^[TIOLJSZ]$/.test(m) ? m : "X";
    }
  }
  return text;
}

function pageOf(sim: PlayerSimulator, field: string, comment: string): EncodePage {
  const e = sim.engine;
  const piece = String(e.falling.symbol).toUpperCase();
  const blocks = e.falling.absoluteBlocks.map(([x, y]) => [x, y] as [number, number]);
  return { field: Field.create(field), operation: operationFor(piece, blocks), comment, flags: { colorize: true, lock: true } };
}

/** Fumen names a piece by rotation and centre; find the one that covers exactly these cells. */
function operationFor(type: string, blocks: [number, number][]): EncodePage["operation"] {
  if (!/^[TIOLJSZ]$/.test(type) || blocks.some(([, y]) => y >= HEIGHT)) return undefined;
  const key = (b: { x: number; y: number }[]) => b.map((q) => `${q.x},${q.y}`).sort().join(" ");
  const want = key(blocks.map(([x, y]) => ({ x, y })));
  for (const rotation of ROTATIONS)
    for (const [x, y] of blocks) {
      for (const dy of [0, 1, -1]) {
        const op = { type: type as any, rotation, x, y: y + dy };
        if (key(Mino.from(op).positions()) === want) return op;
      }
    }
  return undefined;
}

/** The board right now, or with count > 0 the next pieces as placed, one page each. */
export function boardFumen(replay: ParsedReplay, round: number, frame: number, player: number, count = 0): string {
  const runner = new RoundRunner(replay, round);
  runner.seek(frame);
  const sim = runner.players[player];
  const pages: EncodePage[] = [];
  if (!count) pages.push(pageOf(sim, fieldText(sim), sim.data.username));
  else {
    // By the time the engine reports a lock, the piece, line clears and garbage are already on the board
    let before = "";
    sim.engine.events.on("falling.lock", () => (before = fieldText(sim)));
    sim.engine.events.on("falling.lock.pre", () => {
      if (pages.length < count) pages.push(pageOf(sim, before, `${sim.data.username} ${sim.engine.stats.pieces + 1}`));
    });
    while (!runner.isEnded && pages.length < count) {
      before = fieldText(sim);
      runner.step(false);
    }
  }
  return pages.length ? encoder.encode(pages) : "";
}

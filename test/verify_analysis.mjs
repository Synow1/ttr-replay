// Checks the silent playback used by the analysis panel against the official counters in real replay files.
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as esbuild from "esbuild";
import tetrisFumen from "tetris-fumen";

const root = path.resolve(import.meta.dirname, "..");
process.chdir(root);
const tmp = path.join(root, "test/.analysis.tmp.mjs");
await esbuild.build({
  stdin: { contents: 'export * from "./src/analysis"; export * from "./src/engine"; export * from "./src/replay"; export * from "./src/fumen";', resolveDir: root, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: tmp,
  packages: "external"
});
const { analyzeRound, numbersFor, parseReplayJSON, boardFumen, RoundRunner } = await import(pathToFileURL(tmp)).finally(() => fs.unlinkSync(tmp));

const ids = JSON.parse(fs.readFileSync("archive/index.json", "utf8"))
  .replays.filter((r) => r.m === "league")
  .slice(0, 3)
  .map((r) => r.id);
const seen = [];
let rounds = 0;
let slowest = 0;
for (const id of ids) {
  const raw = JSON.parse(zlib.gunzipSync(fs.readFileSync(`archive/${id}.json.gz`)).toString());
  const rp = parseReplayJSON(raw);
  for (const rd of rp.rounds) {
    const t = performance.now();
    const a = await analyzeRound(rp, rd.index);
    slowest = Math.max(slowest, performance.now() - t);
    rounds++;
    rd.players.forEach((p, i) => {
      const where = `${id} round ${rd.index + 1} ${p.username}`;
      assert.equal(a.attack[i].at(-1), p.stats.garbage.attack, `${where}: attack`);
      seen.push([a.spike[i], p.stats.garbage.maxspike, where]);
      assert.equal(a.pieces[i].at(-1), p.stats.piecesplaced, `${where}: pieces`);
    });
    for (const h of a.highlights) assert.ok(h.f >= 0 && h.f <= rd.maxFrame, `${id}: highlight out of range`);
  }
  for (const lb of raw.replay.leaderboard) {
    const n = numbersFor(rp.rounds, lb.id);
    assert.ok(Math.abs(n.apm - lb.stats.apm) < 0.1, `${id}: APM ${n.apm} vs official ${lb.stats.apm}`);
    assert.ok(Math.abs(n.pps - lb.stats.pps) < 0.002 && Math.abs(n.vs - lb.stats.vsscore) < 0.2, `${id}: PPS/VS`);
  }
}
console.log(`PASS analysis: ${rounds} rounds match the official attack, piece, APM, PPS and VS numbers (slowest round ${slowest.toFixed(0)} ms)`);

// Solo runs: the four parts add up to the official time, and the faults to the official count
const solo = JSON.parse(fs.readFileSync("archive/index.json", "utf8"))
  .replays.filter((r) => r.m === "40l")
  .map((r) => ({ ...r, rp: parseReplayJSON(JSON.parse(zlib.gunzipSync(fs.readFileSync(`archive/${r.id}.json.gz`)).toString())) }));
const timed = (r) => r.rp.rounds[0].players[0].stats.finaltime > 0;
const runs = solo.filter(timed).slice(0, 8);
for (const { id, rp } of runs) {
  const { finaltime, piecesplaced, finesse } = rp.rounds[0].players[0].stats;
  const { pace } = await analyzeRound(rp, 0);
  assert.ok(Math.abs(pace.parts.reduce((a, p) => a + p.sec, 0) * 1000 - finaltime) < 1, `${id}: parts`);
  assert.equal(pace.parts[3].to, piecesplaced, `${id}: pieces`);
  assert.equal(pace.faults.reduce((a, x) => a + x.extra, 0), finesse.faults, `${id}: faults`);
  assert.ok(pace.stop.sec * 1000 < finaltime && pace.stop.piece <= piecesplaced, `${id}: longest stop`);
}
// Files of old runs lack that time: the frames of the run stand in for it
const old = solo.filter((r) => !timed(r)).slice(0, 3);
for (const { id, rp, sec } of old) {
  const { pace } = await analyzeRound(rp, 0);
  assert.ok(pace.parts.every((p) => p.sec > 0) && Math.abs(pace.parts.reduce((a, p) => a + p.sec, 0) - sec) < 0.05, `${id}: parts without an official time`);
  assert.ok(pace.slowest >= 0, `${id}: slowest part`);
}
console.log(`PASS pace: ${runs.length} runs of 40 LINES match the official time and finesse faults, ${old.length} old ones without that time work too`);

const off = seen.filter(([ours, official]) => ours !== official);
// One is off by a line: two attacks almost exactly 60 frames apart
assert.ok(off.length <= 1 && off.every(([ours, official]) => Math.abs(ours - official) <= 1), `spikes: ${JSON.stringify(off)}`);
console.log(`PASS spikes: ${seen.length - off.length}/${seen.length} equal the official maximum`);

// Fumen pages must decode back to the same board, and each placed piece must lead to the next page
const rp = parseReplayJSON(JSON.parse(zlib.gunzipSync(fs.readFileSync(`archive/${ids[0]}.json.gz`)).toString()));
const { decoder } = tetrisFumen;
const now = decoder.decode(boardFumen(rp, 0, 1200, 0))[0];
const live = new RoundRunner(rp, 0);
live.seek(1200);
const state = live.players[0].engine.board.state;
for (let y = 0; y < 23; y++)
  for (let x = 0; x < 10; x++) assert.equal(now.field.at(x, y) !== "_", Boolean(state[y]?.[x]), `fumen cell ${x},${y}`);
const pages = decoder.decode(boardFumen(rp, 0, 0, 0, 10));
assert.equal(pages.length, 10);
let linked = 0;
for (let i = 0; i < pages.length; i++) {
  assert.ok(pages[i].operation, `fumen page ${i + 1} names the piece placed`);
  if (i === pages.length - 1) break;
  const f = pages[i].field.copy();
  f.fill(pages[i].operation, true);
  f.clearLine();
  // Garbage may have come up in between: the rest of the board must then sit that much higher
  const rows = (x) => x.str({ garbage: false, reduced: true }).split("\n").filter((r) => /[^_]/.test(r));
  const next = rows(pages[i + 1].field);
  let rise = 0;
  while (next.length > rows(f).length && /^[X_]+$/.test(next.at(-1))) {
    next.pop();
    rise++;
  }
  assert.deepEqual(next, rows(f), `fumen page ${i + 2} follows from page ${i + 1} (garbage ${rise})`);
  linked++;
}
console.log(`PASS fumen: board matches, ${linked}/9 placed pieces lead to the next page`);

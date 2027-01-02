// Lays touches over the replays they made, and over none of the others.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { pathToFileURL } from "node:url";
import * as esbuild from "esbuild";
import { touchFile } from "./touches.mjs";

const root = path.resolve(import.meta.dirname, "..");
process.chdir(root);
const tmp = path.join(root, "test/.touch.tmp.mjs");
await esbuild.build({ stdin: { contents: 'export * from "./src/touch"; export * from "./src/replay";', resolveDir: root, loader: "ts" }, bundle: true, format: "esm", outfile: tmp });
const { readTouches, fitTouches, parseReplayJSON } = await import(pathToFileURL(tmp)).finally(() => fs.unlinkSync(tmp));

const load = (id) => parseReplayJSON(JSON.parse(zlib.gunzipSync(fs.readFileSync(`archive/${id}.json.gz`))));
const kept = JSON.parse(fs.readFileSync("archive/index.json", "utf8")).replays;
const league = kept.filter((r) => r.m === "league").slice(0, 8).map((r) => load(r.id)).filter((r) => r.rounds.length > 3).slice(0, 4); // not one given up at once
const sprint = kept.filter((r) => r.m === "40l").slice(0, 2).map((r) => load(r.id));
assert.equal(readTouches("no"), null);
let rounds = 0;
for (const r of [...league, ...sprint]) {
  const who = r.players.length - 1;
  for (const stall of [0, 1200]) {
    const { text, starts } = touchFile(r, who, { stall });
    const rec = readTouches(text);
    const m = fitTouches(r, rec);
    assert.ok(m, `${r.id}: not found`);
    assert.equal(m.userId, r.players[who].id);
    r.rounds.forEach((round, i) => {
      const keys = round.players.find((p) => p.userId === m.userId).events.filter((e) => e.type === "keydown");
      if (keys.length < 5) return;
      const track = m.rounds[i];
      assert.ok(track, `${r.id} round ${i + 1}: not found`);
      // Every key has its finger on the glass at that very moment, on the right button
      const good = keys.filter((e) => track.now((e.frame + (e.data.subframe || 0)) / 0.06 + 12, 0).some((c) => c.button && Math.abs(c.t - (e.frame + (e.data.subframe || 0)) / 0.06) < 25)).length;
      assert.ok(good / keys.length > (stall && i === 1 ? 0.85 : 0.97), `${r.id} round ${i + 1}, stall ${stall}: ${good} of ${keys.length}`);
      rounds++;
    });
    assert.ok(starts.length === r.rounds.length);
    for (const o of [...league, ...sprint]) if (o !== r) assert.equal(fitTouches(o, rec, false), null, `${r.id}'s touches lie over ${o.id}`);
  }
}
console.log(`PASS touches over ${rounds} rounds of ${league.length + sprint.length} replays, and over none of the others`);

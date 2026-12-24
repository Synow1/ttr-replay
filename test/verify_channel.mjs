// The channel pages' own arithmetic, checked against a real API answer (test/fixtures) and known values.
import assert from "assert";
import fs from "fs";
import path from "path";
import * as esbuild from "esbuild";
import { level, run, shapeProfile } from "../src/shape.mjs";

const root = path.resolve(import.meta.dirname, "..");
const s = JSON.parse(fs.readFileSync(path.join(root, "test/fixtures/summaries_5han.json"), "utf8"));

// Records keep the official numbers
const solo = run(s["40l"].record, "40l");
assert.equal(solo.v, Math.round(s["40l"].record.results.stats.finaltime));
assert.equal(solo.p, Number(s["40l"].record.results.aggregatestats.pps.toFixed(2)));
const climb = run(s.zenithex.best.record, "zenithex");
assert.equal(climb.fl, s.zenithex.best.record.results.stats.zenith.floor);
assert.ok(climb.x.length >= climb.fl - 1);

const u = { _id: "x", username: "5han", xp: 0, role: "user", supporter: false, badges: [], gamesplayed: -1, gameswon: -1, gametime: -1 };
const start = Date.UTC(2026, 0, 1, 12);
const p = shapeProfile(
  { u, s, flow: { startTime: start, points: [[0, 1, 100, 90], [3600000, 2, 95, 120], [86400000, 1, 130, 90]] }, score: null, recent: null, news: null },
  "2026-01-02T00:00Z"
);
const d0 = Math.floor(start / 86400000);
assert.deepEqual(p.flow, [[d0, 95], [d0 + 1, 130]], "one TR a day, after its last match");
assert.equal(p.modes.zenith.cur, null);
assert.ok(p.modes.zenith.best.v > 0);
assert.equal(p.league.tr, Number(s.league.tr.toFixed(2)));
assert.equal(p.ach.length, s.achievements.length);
JSON.parse(JSON.stringify(p)); // nothing that cannot be stored

assert.equal(level(0), 1);
for (let x = 0, l = 0; x < 1e9; x = x * 1.5 + 100) assert.ok(level(x) >= l && (l = level(x)), "levels only go up");

// Browser modules, bundled the way the site does it
globalThis.window = globalThis;
globalThis.document ??= {};
const out = await esbuild.build({
  stdin: { contents: 'export * from "./src/channel/format"; export { topShare, stat } from "./src/channel/data"; export { winChance } from "./src/channel/pages"; export { estimatedPlace } from "./src/directory";', resolveDir: root },
  bundle: true, format: "esm", write: false, logLevel: "error"
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
assert.equal(m.duration(13263), "13.263");
assert.equal(m.duration(62345), "1:02.345");
assert.equal(m.duration(65000, 0), "1:05");
assert.equal(m.short(12345), "1.2만");
assert.equal(m.result("blitz", 1833417), "1,833,417점");
assert.equal(m.achValue({ vt: 3, name: "" }, -13760, null), "13.760");
assert.ok(!m.newsText(["leaderboard", "", { username: "<b>", gametype: "40l", rank: 1, result: 1 }]).includes("<b><"), "names are escaped");
const [a, b] = [{ gl: 2000, rd: 60 }, { gl: 1800, rd: 60 }];
assert.equal(m.winChance(a, a), 0.5);
assert.ok(Math.abs(m.winChance(a, b) + m.winChance(b, a) - 1) < 1e-12);
assert.ok(m.winChance(a, b) > 0.7 && m.winChance(a, b) < 0.76);
const ladder = { size: 4, u: ["a", "b", "c", "d"], tr: [4, 3, 2, 1], a: [], p: [], vs: [], gx: [], gp: [], gw: [], lv: [], ar: [] };
assert.equal(m.topShare(ladder, "tr", 4), 20);
assert.equal(m.topShare(ladder, "tr", 0), 100);
// "?" players: placed by TR among the official places, never two on the same place
const who = (id, tr, s = 0) => ({ id, tr, s, r: s ? "x" : "z" });
const all = [who("a", 99), who("b", 98), who("p1", 90, 1), who("p2", 80, 2), who("c", 75), who("e", 74), who("p3", 70, 3), who("d", 65), who("p4", 60, 4), who("low", 10)];
assert.deepEqual(["a", "b", "c", "e", "d", "low", "p1"].map((id) => m.estimatedPlace(all, all.find((x) => x.id === id))), [1, 2, 3, 4, 5, 0, 0]);
assert.deepEqual([who("x", 95), who("y", 95)].map((p, _, two) => m.estimatedPlace([...two, who("p1", 90, 1)], p)), [1, 2], "a tie still gives two places");
console.log("channel: records, profiles, levels, formats, win chance, estimated places OK");

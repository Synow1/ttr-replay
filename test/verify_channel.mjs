// The channel pages' own arithmetic, checked against a real API answer (test/fixtures) and known values.
import assert from "assert";
import fs from "fs";
import path from "path";
import * as esbuild from "esbuild";
import { fillDays, gxe, kday, level, run, shapeProfile } from "../src/shape.mjs";

const root = path.resolve(import.meta.dirname, "..");
const s = JSON.parse(fs.readFileSync(path.join(root, "test/fixtures/summaries_5han.json"), "utf8"));

// Records keep the official numbers
const solo = run(s["40l"].record, "40l");
assert.equal(solo.v, Math.round(s["40l"].record.results.stats.finaltime));
assert.equal(solo.p, Number(s["40l"].record.results.aggregatestats.pps.toFixed(2)));
const climb = run(s.zenithex.best.record, "zenithex");
assert.equal(climb.fl, s.zenithex.best.record.results.stats.zenith.floor);
assert.ok(climb.x.length >= climb.fl - 1);

// The best are thousandths of a GXE apart: enough of it is kept to tell their places
assert.ok(gxe(99.99806946520336) > gxe(99.99766358293068) && gxe(99.9948188560846) > gxe(99.99479746105847));
assert.equal(gxe(61.23456), 61.23);

const u = { _id: "x", username: "5han", xp: 0, role: "user", supporter: false, badges: [], gamesplayed: -1, gameswon: -1, gametime: -1 };
const start = Date.UTC(2026, 0, 1, 12);
const p = shapeProfile(
  { u, s, flow: { startTime: start, points: [[0, 1, 100, 90], [3600000, 2, 95, 120], [86400000, 1, 130, 90]] }, score: null, recent: null, news: null },
  "2026-01-02T00:00Z"
);
const d0 = Math.floor(start / 86400000);
assert.deepEqual(p.flow, [[d0, 95], [d0 + 1, 130]], "one TR a day, after its last match");
// Days are Korean ones: five to midnight and five past it, there
const night = Date.UTC(2026, 0, 1, 14, 55);
const solos = { startTime: night, points: [[0, 0, -31000], [600000, 0, -29000], [700000, 0, -30000], [-86400000, 1, -33000]] }; // as it comes: in no order, hardly any marked
const match = (mine, theirs, result) => ({
  replayid: "r", ts: "2026-01-01T00:00:00Z", results: { leaderboard: [{ id: "o", username: "foe", wins: 3, stats: {} }, { id: "x", username: "5han", wins: 5, stats: {} }] },
  extras: { result, league: { x: mine, o: theirs } }
});
const at = (tr, rank) => ({ tr, rank });
const q = shapeProfile(
  {
    u, s, news: null, score: solos, flow: { startTime: night, points: [[0, 1, 100, 90], [600000, 1, 120, 90]] },
    recent: { entries: [match([at(900.04, "a"), at(950, "a")], [at(1200, "s"), at(1150, "s")], "victory"), match([at(-1, "z"), at(16000, "s")], [null, null], "victory"), { ...match(), extras: {} }] }
  },
  "2026-01-02T00:00Z"
);
assert.deepEqual(q.runs, [[night - 86400000, 33000], [night, 31000], [night + 600000, 29000], [night + 700000, 30000]], "every run, in order");
assert.deepEqual(q.pbs, [[d0 - 1, 33000], [d0, 31000], [d0 + 1, 29000]], "each time the best got better");
assert.deepEqual(q.flow, [[d0, 100], [d0 + 1, 120]]);
assert.deepEqual(q.recent.map((m) => [m.tr, m.ot]), [[[900, 950], [1200, "s"]], [[null, 16000], null], [null, null]], "no TR during placement games");
assert.equal(shapeProfile({ u, s, flow: null, recent: null, news: null, score: { startTime: 0, points: Array.from({ length: 1200 }, (_, i) => [i, 0, -40000]) } }, "").runs.length, 1000);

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
  stdin: { contents: 'export * from "./src/channel/format"; export { placeOf, topShare, stat, loadRuns, loadProfile } from "./src/channel/data"; export { winChance } from "./src/channel/versus"; export { slips } from "./src/channel/find"; export { achText } from "./src/channel/achtext"; export { usual } from "./src/channel/mine"; export { estimatedPlace, searchDirectory } from "./src/directory";', resolveDir: root },
  bundle: true, format: "esm", write: false, logLevel: "error"
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
assert.equal(m.duration(13263), "13.263");
assert.equal(m.duration(62345), "1:02.345");
assert.equal(m.duration(65000, 0), "1:05");
assert.equal(m.short(12345), "1.2만");
assert.equal(m.result("blitz", 1833417), "1,833,417점");
const how = (res, a, b) => m.outcome({ res, me: [a], op: [b] });
assert.deepEqual([how("victory", 5, 3), how("dqdefeat", 2, 0), how("nocontest", 1, 0), how("", 1, 1), how("", 3, 5)], ["win", "loss", "none", "none", "loss"]);
assert.equal(m.achValue({ vt: 3, name: "" }, -13760, null), "13.760");
assert.ok(!m.newsText(["leaderboard", "", { username: "<b>", gametype: "40l", rank: 1, result: 1 }]).includes("<b><"), "names are escaped");
const [a, b] = [{ gl: 2000, rd: 60 }, { gl: 1800, rd: 60 }];
assert.equal(m.winChance(a, a), 0.5);
assert.ok(Math.abs(m.winChance(a, b) + m.winChance(b, a) - 1) < 1e-12);
assert.ok(m.winChance(a, b) > 0.7 && m.winChance(a, b) < 0.76);
const ladder = { size: 4, u: ["a", "b", "c", "d"], tr: [4, 3, 2, 1], a: [], p: [], vs: [], gx: [99.995139, 99.995037, 99.994819, 99.994797], gp: [], gw: [], lv: [], ar: [] };
assert.equal(m.topShare(ladder, "tr", 4), 20);
assert.equal(m.topShare(ladder, "tr", 0), 100);
// A player who fell since the ladder was read is not behind their own old row
ladder.row = new Map(ladder.u.map((u, i) => [u, i]));
assert.deepEqual([m.placeOf(ladder, "tr", 2.5), m.placeOf(ladder, "tr", 2.5, "b"), m.placeOf(ladder, "tr", 2.5, "d"), m.placeOf(ladder, "tr", 2.5, "new")], [3, 2, 3, 3]);
assert.equal(m.topShare(ladder, "tr", 2.5, "b"), 50);
// All four are 99.995 in a profile collected before
assert.deepEqual(["a", "b", "c", "d"].map((u) => m.placeOf(ladder, "gx", 99.995, u)), [1, 2, 3, 4]);
assert.equal(m.showStat("gx", 99.994797), "99.995%");
// Only those with a rank have a place. A "?" gets the one it would have, and pushes no one down
assert.match(m.among(ladder, "tr", 4, "a"), /pl1">1위/);
assert.match(m.among(ladder, "tr", 5, "q", true), /<em class="">≈1위/);
// The share of all records; that of Quick Play only within the same week, which starts on Monday 0:00 UTC
assert.equal(m.recordShare("40l", 9114, "2026-12-28T00:00Z", [1414483, "2026-12-01T00:00Z"]).toFixed(2), "0.64");
const lastWeek = [2000, "2026-12-27T23:59Z"];
assert.deepEqual([m.recordShare("zenith", 20, "2026-12-21T00:00Z", lastWeek), m.recordShare("zenith", 20, "2026-12-28T00:00Z", lastWeek), m.recordShare("zenith", 2001, "2026-12-27T00:00Z", lastWeek), m.recordShare("40l", -1, "2026-12-27T00:00Z", lastWeek)], [1, 0, 0, 0]);
// Within a rank, as TETRA CHANNEL's own bar: the places of three players as it gave them on 2026-12-28
const edge = (rank, place, up, upAt, down, downAt) => m.rankEdges(rank, place, { up, upAt, down, downAt });
assert.deepEqual(edge("x+", 1, "", 1, "x", 69), { up: "", down: "x", best: 1, worst: 69, k: 1, move: 0 });
assert.equal(edge("s+", 4153, "ss", 3842, "s", 5937).k.toFixed(3), "0.852");
assert.equal(edge("s+", 5937, "ss", 3842, "s", 5937).move, 0);
assert.deepEqual([edge("s+", 5938, "ss", 3842, "s", 5937).move, edge("s+", 3841, "ss", 3842, "s", 5937).move], [-1, 1], "past an edge the next match changes the rank");
const cuts = { "x+": { pos: 70 }, x: { pos: 352 }, u: { pos: 1760 } };
assert.deepEqual([m.rankEdges("x", 71, undefined, cuts).k, m.rankEdges("x+", 70, undefined, cuts).k, m.rankEdges("x+", 71, undefined, cuts).move], [1, 0, -1]);
assert.equal(m.rankEdges("z", 0, { up: "", upAt: -1, down: "", downAt: -1 }, cuts), null);
// "?" players: placed by TR among the official places, each on their own
const who = (id, tr, s = 0) => ({ id, tr, s, r: s ? "x" : "z" });
const all = [who("a", 99), who("b", 98), who("p1", 90, 1), who("p2", 80, 2), who("c", 75), who("e", 74), who("p3", 70, 3), who("d", 65), who("p4", 60, 4), who("low", 10)];
assert.deepEqual(["a", "b", "c", "e", "d", "low", "p1"].map((id) => m.estimatedPlace(all, all.find((x) => x.id === id))), [1, 1, 3, 3, 4, 0, 0]);
assert.deepEqual([who("x", 95), who("y", 95)].map((p, _, two) => m.estimatedPlace([...two, who("p1", 90, 1)], p)), [1, 1], "both would be first");

// Live lookups: what TETR.IO does not have is not the same as what could not be asked
globalThis.localStorage = { getItem: (k) => (k === "ttr_viewer_ch_proxy_v1" ? "https://relay" : null), setItem() {} };
let answer;
globalThis.fetch = async (url) => {
  if (!url.startsWith("https://relay/")) throw new Error("offline");
  return Response.json(answer(url.split("/api/")[1]));
};
answer = (p) => (p === "users/x/records/40l/recent?limit=25" ? { success: true, data: { entries: [s["40l"].record, { ...s["40l"].record, stub: true }] } } : { success: false });
const runs = await m.loadRuns("x");
assert.deepEqual([runs.length, runs[0].v, runs[1].r], [2, solo.v, ""]);
await assert.rejects(m.loadRuns("y"), "no answer");
const look = () => m.loadProfile("someone", () => true);
await assert.rejects(look(), "no answer");
answer = () => ({ success: false, error: { msg: "Too many requests" } });
await assert.rejects(look(), "too busy");
answer = () => ({ success: false, error: { msg: "No such user! Either you mistyped something, or the account no longer exists." } });
assert.equal(await look(), null);
// The matches do not come, and nothing older is there: said so, and the rest is still there
answer = (p) => (p === "users/someone" ? { success: true, data: { ...u, username: "someone" } } : /recent/.test(p) ? { success: false } : { success: true, data: /summaries/.test(p) ? s : null });
const stages = [];
const got = await m.loadProfile("someone", (x) => stages.push([...x.missing].join()));
assert.deepEqual([[...got.failed], got.lost, got.busy, got.p.league.tr], [["recent"], true, false, p.league.tr]);
assert.deepEqual(stages, ["sum,recent,flow,pbs,news", "recent,flow,pbs,news", "flow,pbs,news", "pbs,news", "news"]);
// The dates of the matches found carry no year: on 3 January those of December are the older ones
{
  const now = Date.now;
  Date.now = () => Date.UTC(2027, 0, 3);
  const tl = ["12-30", "01-02", "12-31", "01-01"].map((d) => ["r" + d, d, "other", 7, 0, 1, 1, 1]);
  const found = m.searchDirectory({ players: [{ u: "someone", tl }] }, "someone").matches.map((x) => x.date).join();
  Date.now = now;
  assert.equal(found, "01-02,01-01,12-31,12-30");
}

// The places of old, against a made-up history: few requests, the right place on every day asked for, and an end when told
{
  const T0 = Date.UTC(2024, 7, 16);
  const history = (count, days, gap = () => false) => Array.from({ length: count }, (_, i) => T0 + ((i + 0.5) * days * 86400000) / count).filter((t) => !gap((t - T0) / 86400000)).map((t, i) => [t, i % 7 === 3 ? 0 : 20000 - i]);
  const apm = (t) => (Math.floor(t / 1e5) % 9 === 0 ? 0 : (t / 1e6) % 97); // 0: the other one left before a round was over
  const off = (t) => Math.floor(t / 1e5) % 11 === 1; // ended without a contest
  const fill = async (all, days, places = new Map(), step = () => true) => {
    let asked = 0;
    await fillDays("me", days, all.length, places, async (p) => {
      asked++;
      const [, most, end] = /limit=(\d+)&after=(\d+):/.exec(p);
      const list = all.filter(([t]) => t < +end).slice(-most).reverse();
      return { entries: list.map(([t, pl]) => ({ ts: new Date(t).toISOString(), extras: { result: off(t) ? "nocontest" : "victory", league: { me: [null, { placement: pl || null, glicko: 1500, rd: 60 }] } }, results: { leaderboard: [{ id: "you" }, { id: "me", stats: off(t) ? { apm: 999, pps: 9, vsscore: 999 } : { apm: apm(t), pps: 2, vsscore: 80 } }] } })) };
    }, () => step(asked));
    const truth = new Map(all.map(([t, pl]) => [kday(t), pl]));
    for (const [d, [place, gl, , a, p]] of places) {
      assert.equal(place, truth.get(d), `day ${d}`);
      // As on a profile: the mean of the last ten that are not 0, without those that had no contest
      const ten = all.filter(([t]) => kday(t) <= d && apm(t) && !off(t)).slice(-10);
      assert(Math.abs(a - ten.reduce((s, [t]) => s + apm(t), 0) / (ten.length || 1)) < 0.006, `day ${d}: ${a} APM`);
      assert.deepEqual([gl, p], [1500, 2]);
    }
    return [asked, places];
  };
  const daysOf = (all) => [...new Set(all.map(([t]) => kday(t)))];
  for (const [count, len, most] of [[1, 1, 1], [60, 40, 1], [800, 860, 9], [2000, 860, 21], [14000, 860, 70]]) {
    const all = history(count, len, (d) => d > 300 && d < 360);
    const days = daysOf(all);
    const [asked, places] = await fill(all, days);
    assert(asked <= most, `${count} matches: ${asked} requests`);
    assert(places.has(days[0]) && places.has(days.at(-1)));
    const slot = (days.at(-1) - days[0]) / 36;
    for (const d of days) assert(days.some((x) => places.has(x) && Math.abs(x - d) <= slot), `nothing near day ${d}`);
    assert.equal((await fill(all, days, places))[0], 0, "asks for what is there");
    assert((await fill(all, days, new Map(), (n) => n < 2))[0] <= 2, "goes on when told to stop");
  }
}

console.log("channel: records, profiles, levels, formats, win chance, estimated places, lookups OK");

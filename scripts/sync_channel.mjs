// Collects what the Tetra Channel pages show, because TETR.IO's API only answers browsers on tetr.io itself.
// Writes data/ (published with the site, kept between runs by the workflow's cache). Every part has its own age,
// so a run only fetches what is due, and at most PROFILE_BUDGET requests go to player profiles, oldest first.
import fs from "fs";
import path from "path";
import { fillDays, gxe, kday, level, n, newsItem, recentDays, run, SHAPE, shapeProfile } from "../src/shape.mjs";

const root = path.resolve(import.meta.dirname, "..");
const dir = path.join(root, "data");
const VERSION = SHAPE;
const budget = Number(process.env.PROFILE_BUDGET ?? 1100);
const placesBudget = Number(process.env.PLACES_BUDGET ?? 900); // requests for the places of old, see below
const PER_PROFILE = 6;
const H = 3600000;
for (const d of ["", "b", "a", "u", "pl"]) fs.mkdirSync(path.join(dir, d), { recursive: true });

const read = (f, or = null) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
  } catch {
    return or;
  }
};
const write = (f, o) => fs.writeFileSync(path.join(dir, f), JSON.stringify(o));
const state = read("state.json", { v: VERSION, at: {}, users: {} });
const collected = () => fs.readdirSync(path.join(dir, "u")).map((f) => f.slice(0, -5));
// A profile this file knows nothing of has its own time in it, so that it is renewed or removed like the others
for (const name of collected()) state.users[name] ??= Date.parse(read(`u/${name}.json`)?.at) || 1;
if (state.v !== VERSION) {
  // Records and profiles have a new shape. They are all due now, oldest first; until then the old ones still serve
  state.v = VERSION;
  for (const key of Object.keys(state.at)) if (key.startsWith("b/")) delete state.at[key];
  for (const [name, t] of Object.entries(state.users)) state.users[name] = Math.min(t, Date.now() - 5 * H);
}
const leastAge = Number(process.env.LEAST_AGE_H ?? 0); // a code push does not wait for lists that are merely due
const due = (key, hours) => Date.now() - (state.at[key] || 0) > Math.max(hours, leastAge) * H;
const done = (key) => {
  state.at[key] = Date.now();
  write("state.json", state);
};
const now = () => new Date().toISOString().slice(0, 16) + "Z";

let requests = 0;
let last = 0;
/** One request a second, as the API asks. Resolves to the data, or null for "no such thing". */
async function api(p, session) {
  for (let i = 0; ; i++) {
    const wait = last + 1000 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    requests++;
    try {
      const r = await fetch(`https://ch.tetr.io/api/${p}`, {
        headers: { "User-Agent": "TTR-Replay-Directory/1.0", ...(session ? { "X-Session-ID": session } : {}) },
        signal: AbortSignal.timeout(20000)
      });
      if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      return j.success ? j.data : null;
    } catch (err) {
      if (i >= 3) throw new Error(`${p}: ${err.message}`);
      await new Promise((r) => setTimeout(r, 4000 * 2 ** i));
    }
  }
}

async function part(key, hours, run) {
  if (!due(key, hours)) return;
  const t = Date.now();
  try {
    await run();
    done(key);
    console.log(`${key}: ok (${((Date.now() - t) / 1000).toFixed(0)}s)`);
  } catch (err) {
    failed.push(key);
    console.error(`${key}: ${err.message}`);
  }
}
const failed = [];

async function pages(p, count) {
  const session = `ttr-${p.replace(/\W/g, "")}-${Date.now()}`;
  const out = [];
  let after = "";
  while (out.length < count) {
    const d = await api(`${p}${p.includes("?") ? "&" : "?"}limit=100${after}`, session);
    if (!d) throw new Error(`${p}: refused`);
    out.push(...d.entries);
    if (d.entries.length < 100) break;
    const q = d.entries[d.entries.length - 1].p;
    after = `&after=${q.pri}:${q.sec}:${q.ter}`;
  }
  return out;
}

// ---------------------------------------------------------------- general

await part("home", 1, async () => {
  const stats = await api("general/stats");
  const activity = await api("general/activity");
  const news = await api("news/global?limit=60");
  const ranks = await api("labs/league_ranks");
  if (!stats || !activity || !news || !ranks) throw new Error("incomplete");
  // How many have a record. Nothing tells, but the last one's place does; without an answer the count of before stays
  const totals = { ...read("home.json")?.totals };
  for (const mode of ["40l", "blitz", "zenith", "zenithex"])
    try {
      const n = await counted(mode);
      if (n) totals[mode] = [n, now()];
    } catch (err) {
      console.error(`how many ${mode}: ${err.message}`);
    }
  write("home.json", { at: now(), stats, activity: activity.activity, news: news.news.map(newsItem), ranks: ranks.data, totals });
});

async function counted(mode) {
  const d = await api(`records/${mode}_global?limit=5&before=-1e15:-1e15:-1`);
  for (const e of (d?.entries || []).reverse()) {
    const place = (await api(`users/${e.user.id}/summaries/${mode}`))?.rank;
    if (place > 0) return place; // some have none although they are listed
  }
  return 0;
}

// ---------------------------------------------------------------- leaderboards

const who = (u) => ({ i: u._id || u.id, u: u.username, c: u.country || "", av: u.avatar_revision || 0 });

const RECORDS = ["40l", "blitz", "zenith", "zenithex"];
for (const mode of RECORDS)
  await part(`b/${mode}`, 5, async () => {
    const pack = (list) => list.map((e) => ({ ...who(e.user), ...run(e, mode) }));
    write(`b/${mode}.json`, {
      at: now(),
      all: pack(await pages(`records/${mode}_global`, 300)),
      kr: pack(await pages(`records/${mode}_country_KR`, 100))
    });
  });
for (const key of ["xp", "ar"])
  await part(`b/${key}`, 11, async () => {
    const pack = (list) =>
      list.map((u) => ({ ...who(u), v: key === "xp" ? Math.floor(u.xp) : u.ar, lv: level(u.xp), g: u.gamesplayed, h: u.gametime >= 0 ? n(u.gametime / 3600) : -1, n: u.ar_counts, s: u.ts }));
    write(`b/${key}.json`, { at: now(), all: pack(await pages(`users/by/${key}`, 300)), kr: pack(await pages(`users/by/${key}?country=KR`, 100)) });
  });
await part("b/s1", 24 * 30, async () => {
  const list = await pages("users/history/league/1", 300);
  const names = new Map((read("b/s1.json")?.all || []).map((x) => [x.i, x.now]));
  write("b/s1.json", { at: now(), all: list.map((e) => ({ now: names.get(e._id), i: e._id, u: e.username, c: e.country || "", v: n(e.tr, 1), rk: e.rank, a: n(e.apm, 1), p: n(e.pps, 2), vs: n(e.vs, 1), pl: e.placement })) });
});

/** Season 1 is listed with the names of then: notes today's of those who are met in another list. */
function renamed(users) {
  const s1 = read("b/s1.json");
  if (!s1) return;
  const names = new Map(users);
  for (const x of s1.all) if (names.has(x.i)) x.now = names.get(x.i) === x.u ? undefined : names.get(x.i);
  write("b/s1.json", s1);
}

// ---------------------------------------------------------------- everyone with a rank, column by column

await part("ladder", 6, async () => {
  const list = await pages("users/by/league", Infinity);
  if (list.length < 5000) throw new Error(`only ${list.length} players`);
  renamed(list.map((u) => [u._id, u.username]));
  const col = (f) => list.map(f);
  const L = (f) => col((u, i) => f(u.league, i < 3000 ? 1 : 0)); // the best with one digit more: within the hundred a place is told, not a share
  write("ladder.json", {
    at: now(),
    u: col((u) => u.username).join(" "),
    c: col((u) => u.country || "--").join(""),
    r: L((l) => l.rank).join(" "),
    br: L((l) => l.bestrank || l.rank).join(" "),
    tr: L((l) => n(l.tr, 1)),
    a: L((l, more) => n(l.apm, 1 + more)),
    p: L((l) => n(l.pps, 2)),
    vs: L((l, more) => n(l.vs, 1 + more)),
    gx: L((l) => gxe(l.gxe)),
    gl: L((l, more) => n(l.glicko, more)),
    rd: L((l) => n(l.rd)),
    gp: L((l) => l.gamesplayed),
    gw: L((l) => l.gameswon),
    lv: col((u) => level(u.xp)),
    ar: col((u) => u.ar || 0),
    id: list.slice(0, 1000).map((u) => u._id).join("") // for profile pictures
  });
});

// ---------------------------------------------------------------- players shown as "?"

// Their rank and place are hidden while the rating is uncertain, so no list has them all. The players with the
// most XP and achievement points include thousands of them. They hardly play, so once a week will do.
await part("scan", 24 * 7, async () => {
  const seen = new Map();
  for (const by of ["xp", "ar"])
    for (const u of await pages(`users/by/${by}`, by === "xp" ? 15000 : 10000)) {
      const l = u.league;
      if (l?.rank !== "z" || !(l.tr > 0) || !l.pps) continue;
      seen.set(u.username, {
        i: u._id, u: u.username, c: u.country || "", br: l.bestrank || "z", tr: n(l.tr, 1), a: n(l.apm, 1), p: n(l.pps, 2), vs: n(l.vs, 1),
        gx: gxe(l.gxe), gl: n(l.glicko), rd: n(l.rd), gp: l.gamesplayed, gw: l.gameswon, lv: level(u.xp), ar: u.ar || 0
      });
    }
  if (!seen.size) throw new Error("nobody found");
  write("scan.json", [...seen.values()]);
  renamed([...seen.values()].map((x) => [x.i, x.u]));
});

// ---------------------------------------------------------------- achievements

const ACH = ["k", "category", "o", "rt", "vt", "art", "deci", "name", "object", "desc", "hidden", "nolb", "event", "event_past"];
const tied = read("ach.json")?.list.some((m) => m.tie); // what was collected before does not say who shares a first place
await part("ach", tied ? 20 : 0, async () => {
  // A user's summary lists every achievement there is
  const mine = await api("users/5han/summaries/achievements");
  if (!mine?.length) throw new Error("no list");
  const list = [];
  for (const a of mine) {
    const meta = Object.fromEntries(ACH.filter((k) => a[k] !== undefined && a[k] !== false && a[k] !== null).map((k) => [k, a[k]]));
    meta.total = a.total;
    if (!a.nolb) {
      const d = await api(`achievements/${a.k}`);
      if (d) {
        meta.cut = d.cutoffs;
        const top = d.leaderboard.map((e) => ({ i: e.u._id, u: e.u.username, c: e.u.country || "", v: e.v, a: e.a, t: e.t }));
        write(`a/${a.k}.json`, { at: now(), top });
        meta.first = top.slice(0, 1).map((e) => [e.u, e.v, e.a]);
        meta.tie = top.filter((e) => e.v === top[0].v).length; // two climbed together, or there is no more to get
      }
    }
    list.push(meta);
  }
  write("ach.json", { at: now(), list });
});

// First places, for the front page
{
  const list = [];
  const l = read("ladder.json");
  if (l) list.push({ m: "league", i: l.id.slice(0, 24), u: l.u.split(" ", 1)[0], c: /^([A-Z]{2}(-[A-Z]{3})?)?/.exec(l.c)[0], v: l.tr[0] });
  for (const m of RECORDS) {
    const p = read(`b/${m}.json`)?.all[0];
    if (p) list.push({ m, i: p.i, u: p.u, c: p.c, av: p.av, v: p.v });
  }
  write("tops.json", { list });
}

// ---------------------------------------------------------------- profiles

const names = new Map(); // username -> priority, lower first
const want = (u, pri) => names.set(u, Math.min(names.get(u) ?? 99, pri));
const directory = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, "directory.json"), "utf8"));
  } catch {
    return { players: [] };
  }
})();
for (const p of directory.players) want(p.u, p.r === "z" ? 0 : 1);
for (const u of JSON.parse(fs.readFileSync(path.join(root, "scripts/players.json"), "utf8"))) want(u, 0);
for (const m of [...RECORDS, "xp", "ar"]) {
  const b = read(`b/${m}.json`);
  b?.all.slice(0, 40).forEach((e) => want(e.u, 2));
  b?.kr.slice(0, 20).forEach((e) => want(e.u, 2));
}

async function profile(name) {
  const u = await api(`users/${encodeURIComponent(name)}`);
  if (!u) return false;
  const s = await api(`users/${u._id}/summaries`);
  if (!s) return false;
  const flow = await api(`labs/leagueflow/${u._id}`);
  const score = await api(`labs/scoreflow/${u._id}/40l`);
  const recent = await api(`users/${u._id}/records/league/recent?limit=25`);
  const news = await api(`news/user_${u._id}?limit=15`);

  write(`u/${name}.json`, shapeProfile({ u, s, flow, score, recent, news }, now()));
  state.users[name] = Date.now();
  return true;
}

const queue = [...names].sort((a, b) => {
  const age = (x) => state.users[x[0]] || 0;
  return (age(a) ? 1 : 0) - (age(b) ? 1 : 0) || (age(a) && age(b) ? age(a) - age(b) : a[1] - b[1]);
});
let made = 0;
for (const [name] of queue) {
  if ((made + 1) * PER_PROFILE > budget) break;
  if (Date.now() - (state.users[name] || 0) < 5 * H) continue;
  made++;
  try {
    if (!(await profile(name))) state.users[name] = Date.now(); // renamed or gone: ask again next time round
  } catch (err) {
    console.error(`profile ${name}: ${err.message}`);
  }
  if (made % 10 === 0) write("state.json", state);
}
// Players who have not been wanted for two weeks
for (const [name, t] of Object.entries(state.users))
  if (Date.now() - t > 14 * 24 * H) {
    for (const d of ["u", "pl"]) fs.rmSync(path.join(dir, d, `${name}.json`), { force: true });
    delete state.users[name];
  }
write("state.json", state);
// The official places and numbers of old for the graph on a profile, so that nobody has to wait for them. Asked for once;
// from then on the matches collected with the profile bring the new ones. The best players first.
{
  const today = kday(Date.now());
  const before = requests;
  const ladder = new Map((read("ladder.json")?.u || "").split(" ").map((u, i) => [u, i]));
  let whole = 0;
  for (const name of collected().sort((a, b) => (ladder.get(a) ?? 1e9) - (ladder.get(b) ?? 1e9))) {
    const p = read(`u/${name}.json`);
    if (!p?.flow?.length) continue;
    const f = `pl/${name}.json`;
    const kept = read(f);
    // v 2 counted matches without a contest: it is asked for anew, and what it had stays only until that is done
    const old = new Map((kept?.id === p.id && kept.v >= 2 ? kept.d : []).map(([d, ...row]) => [d, row]));
    const places = new Map(kept?.v === 3 ? old : []);
    const had = places.size;
    let v = 3;
    recentDays(p.recent, places);
    const days = p.flow.map(([d]) => d);
    const more = () => requests - before < placesBudget;
    try {
      // The last 90 days are what is looked at first, so they are filled more closely
      for (const some of [days.filter((d) => d >= days[days.length - 1] - 90), days]) await fillDays(p.id, some, (p.league.gp * some.length) / days.length, places, api, more);
    } catch (err) {
      console.error(`places ${name}: ${err.message}`);
      v = kept?.v === 3 ? 3 : 2;
    }
    if (kept?.v === 2 && (v === 2 || !more())) {
      v = 2;
      for (const [d, row] of old) if (!places.has(d)) places.set(d, row);
    }
    places.delete(today); // it goes on
    if (places.size !== had || kept?.v !== 3) write(f, { id: p.id, v, d: [...places].map(([d, row]) => [d, ...row]).sort((a, b) => a[0] - b[0]) });
    if (more()) whole++;
  }
  console.log(`places of old: ${requests - before} requests, ${whole} players done`);
}
// Everyone found with a "?" and a TR, best first, in the ladder's own shape. Profiles are fresher than the scan.
{
  const all = new Map((read("scan.json") || []).map((x) => [x.u, x]));
  for (const name of collected()) {
    const { id, u, c, lv, ar, league: l } = read(`u/${name}.json`);
    all.delete(u);
    if (l.r === "z" && l.tr > 0 && l.p)
      all.set(u, { i: id, u, c, br: l.br || "z", tr: n(l.tr, 1), a: n(l.a, 1), p: n(l.p, 2), vs: n(l.vs, 1), gx: gxe(l.gx), gl: n(l.gl), rd: n(l.rd), gp: l.gp, gw: l.gw, lv, ar });
  }
  const list = [...all.values()].sort((a, b) => b.tr - a.tr);
  const col = (k) => list.map((x) => x[k]);
  write("hidden.json", {
    at: now(),
    u: col("u").join(" "),
    c: list.map((x) => x.c || "--").join(""),
    r: list.map(() => "z").join(" "),
    br: col("br").join(" "),
    ...Object.fromEntries(["tr", "a", "p", "vs", "gx", "gl", "rd", "gp", "gw", "lv", "ar"].map((k) => [k, col(k)])),
    id: col("i").slice(0, 1000).join("")
  });
  console.log(`${list.length} players with a hidden rank`);
}
// Who has a full profile, with enough to list the ones that are not on the ladder
const known = collected().map((u) => {
  const p = read(`u/${u}.json`);
  return { u, i: p.id, av: p.av, c: p.c, r: p.league.r, tr: n(p.league.tr), a: n(p.league.a, 1), p: n(p.league.p, 2), vs: n(p.league.vs, 1), gp: p.league.gp, ...(fs.existsSync(path.join(dir, "pl", `${u}.json`)) ? { pl: 1 } : {}) };
});
write("index.json", { v: VERSION, at: now(), users: known });
// Pages keep the ladder on the device; this tells them whether there is a newer one without fetching it
const home = read("home.json");
if (home) write("home.json", { ...home, ladder: read("ladder.json")?.at });
console.log(`${requests} requests, ${made} profiles updated, ${names.size} wanted${failed.length ? `, FAILED: ${failed.join(", ")}` : ""}`);
if (failed.length) process.exitCode = 1;

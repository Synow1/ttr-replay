import fs from "fs";
import path from "path";
import zlib from "zlib";
import { gxe } from "../src/shape.mjs";

const root = path.resolve(import.meta.dirname, "..");
const HEADERS = {
  "User-Agent": "TTR-Replay-Directory/1.0",
  "X-Session-ID": `ttr-sync-${Date.now()}`
};

async function fetchJson(url) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: HEADERS });
      if (r.status === 429) {
        await sleep(2500 * (i + 1));
        continue;
      }
      if (!r.ok) return null;
      return await r.json();
    } catch {
      await sleep(1000);
    }
  }
  return null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Raised when the shape of the data changes, so an older copy from the site is not reused
const VERSION = 2;
const LIVE_COPY = "https://synow1.github.io/ttr-replay/directory.json";
const TOP = 100;

const r1 = (n) => Math.round((n || 0) * 10) / 10;
const r2 = (n) => Math.round((n || 0) * 100) / 100;

function save(payload) {
  const text = JSON.stringify(payload);
  const b64 = zlib.gzipSync(Buffer.from(text), { level: 9 }).toString("base64");
  fs.writeFileSync(
    path.join(root, "src/directory_data.ts"),
    `// Auto-generated Tetra League directory: top ${TOP}, KR, hidden-rank players (${payload.syncedAt} UTC)\n` +
      `export const DIRECTORY_GZ_B64 = "${b64}";\n`
  );
  fs.writeFileSync(path.join(root, "directory.json"), text); // published with the site, see below
  return b64.length;
}

/** Without a new ranking the site keeps the one it has; the copy in the repository is weeks older. The run still counts as failed. */
async function giveUp(why) {
  const old = await fetchJson(LIVE_COPY);
  if (old?.v === VERSION) save(old);
  console.error(`${why}; ${old?.v === VERSION ? `kept the ranking on the site (${old.syncedAt} UTC)` : "falling back to the copy in the repository"}`);
  process.exit(1);
}

// A code push does not need a new ranking: reuse what the site already serves if it is recent
const maxAgeH = Number(process.env.SYNC_MAX_AGE_H || 0);
if (maxAgeH > 0) {
  const old = await fetchJson(LIVE_COPY);
  const age = (Date.now() - Date.parse(`${old?.syncedAt?.replace(" ", "T")}Z`)) / 3600000;
  if (old?.v === VERSION && age < maxAgeH) {
    save(old);
    console.log(`Reused the ranking already on the site (${age.toFixed(1)} h old)`);
    process.exit(0);
  }
}

console.log(`Fetching live TETR.IO Top ${TOP} Tetra League leaderboard...`);
const lbRes = await fetchJson(`https://ch.tetr.io/api/users/by/league?limit=${TOP}`);
if (!lbRes?.success) await giveUp("Failed to fetch the Tetra League leaderboard");
await sleep(1000);

const players = [];
const seenIds = new Set();

function add(id, username, country, avatar, lg, extra) {
  seenIds.add(id);
  const p = {
    id,
    u: username,
    c: country || "",
    s: 0, // official standing, 0 = none
    r: (lg.rank || "z").toLowerCase(),
    tr: r1(lg.tr),
    apm: r1(lg.apm),
    pps: r2(lg.pps),
    vs: r1(lg.vs),
    av: avatar || 0,
    gx: gxe(lg.gxe),
    gl: Math.round(lg.glicko || 0),
    rd: Math.round(lg.rd || 0),
    gp: lg.gamesplayed || 0,
    gw: lg.gameswon || 0,
    br: (lg.bestrank || "").toLowerCase(),
    ...extra,
    tl: [],
    s40: null
  };
  players.push(p);
  return p;
}

lbRes.data.entries.forEach((u, i) => add(u._id, u.username, u.country, u.avatar_revision, u.league || {}, { s: i + 1 }));
const ranked = players.map((p) => p.tr);
const cutoff = ranked[ranked.length - 1];
/** Where a hidden player's TR would put them: 1 + the ranked players above it. */
const placeOf = (tr) => 1 + ranked.filter((t) => t > tr).length;

const krRes = await fetchJson("https://ch.tetr.io/api/users/by/league?country=KR&limit=20");
await sleep(1000);
for (const u of krRes?.success ? krRes.data.entries : []) {
  if (!seenIds.has(u._id)) add(u._id, u.username, u.country || "KR", u.avatar_revision, u.league || {}, { s: 0 });
}

// TETR.IO hides the rank ("?", sent as "z") and drops a player from the leaderboard when the rating is too
// uncertain, e.g. after a break. Their TR is still there, so look for them among last season's top 100, the
// recent opponents of the top players and a few well-known names.
const extraNames = ["5han", "icly", "caboozled_pie", "czsmall0402", "kazu", "doremy", "promooooooo", "uyeshota"];
const named = new Set(extraNames);
const candidates = new Map(); // username -> last season's placement (or 0)
const s1 = await fetchJson("https://ch.tetr.io/api/users/history/league/1?limit=100");
await sleep(1000);
const placed = new Map((s1?.success ? s1.data.entries : []).map((e) => [e._id, e.placement]));
for (const p of players) if (placed.has(p.id)) p.s1 = placed.get(p.id);
for (const n of extraNames) candidates.set(n, 0);
for (const e of s1?.success ? s1.data.entries : []) if (!seenIds.has(e._id)) candidates.set(e.username, e.placement);

let totalReplays = 0;
const opponents = new Map(); // username -> id

async function loadMatches(p) {
  // One request a second, as the TETR.IO API asks of automated clients
  const tlRes = await fetchJson(`https://ch.tetr.io/api/users/${p.id}/records/league/recent?limit=10`);
  await sleep(1000);
  const s40Res = await fetchJson(`https://ch.tetr.io/api/users/${p.id}/records/40l/top?limit=1`);
  await sleep(1000);

  if (tlRes?.success && Array.isArray(tlRes.data?.entries)) {
    if (tlRes.data.entries[0]?.ts) p.last = tlRes.data.entries[0].ts.slice(0, 10);
    for (const e of tlRes.data.entries) {
      const lb = e.results?.leaderboard;
      if (!Array.isArray(lb) || lb.length !== 2 || !e.replayid) continue;
      const me = lb.find((x) => x.id === p.id) || lb[0];
      const opp = lb.find((x) => x.id !== p.id) || lb[1];
      if (opp.id && opp.username) opponents.set(opp.username, opp.id);
      if (e.stub) continue; // already deleted by TETR.IO
      // [replayid, date(MM-DD), oppUsername, myWins, oppWins, myApm, myPps, myVs]
      p.tl.push([
        e.replayid,
        (e.ts || "").slice(5, 10),
        opp.username || "?",
        me.wins ?? 0,
        opp.wins ?? 0,
        r1(me.stats?.apm),
        r2(me.stats?.pps),
        Math.round(me.stats?.vsscore || 0)
      ]);
      totalReplays++;
    }
  }

  if (s40Res?.success && s40Res.data?.entries?.[0]) {
    const e = s40Res.data.entries[0];
    if (e.replayid) {
      p.s40 = [e.replayid, Math.round(e.results?.stats?.finaltime || 0) / 1000, r2(e.results?.aggregatestats?.pps)];
      totalReplays++;
    }
  }
}

console.log(`Loaded ${players.length} ranked players. Fetching their recent matches...`);
for (const p of [...players]) await loadMatches(p);

for (const [name, id] of opponents) if (!seenIds.has(id) && !candidates.has(name)) candidates.set(name, 0);
const checks = [...candidates].slice(0, 260);
console.log(`Checking ${checks.length} of ${candidates.size} possible hidden players (TR ${cutoff}+)...`);
let hidden = 0;
for (const [name, place] of checks) {
  const sum = await fetchJson(`https://ch.tetr.io/api/users/${encodeURIComponent(name)}/summaries/league`);
  await sleep(1000);
  const lg = sum?.success ? sum.data : null;
  if (!lg || !(lg.tr > 0)) continue;
  const isHidden = lg.rank === "z" && lg.tr >= cutoff && lg.gamesplayed >= 10;
  if (!isHidden && !named.has(name)) continue;
  const uRes = await fetchJson(`https://ch.tetr.io/api/users/${encodeURIComponent(name)}`);
  await sleep(1000);
  const u = uRes?.data;
  if (!uRes?.success || seenIds.has(u._id)) continue;
  const p = add(u._id, u.username, u.country, u.avatar_revision, lg, { s: lg.standing > 0 ? lg.standing : 0 });
  const s1Place = place || placed.get(u._id);
  if (s1Place) p.s1 = s1Place;
  if (isHidden) {
    p.es = placeOf(lg.tr); // estimated standing
    if (lg.percentile_rank) p.pr = String(lg.percentile_rank).toLowerCase();
    hidden++;
  }
  await loadMatches(p);
}
console.log(`Hidden players found: ${hidden} (${players.filter((p) => p.es).map((p) => `~${p.es} ${p.u}`).join(", ")})`);

if (players.length < TOP || totalReplays < 300) {
  await giveUp(`Sync looks incomplete (${players.length} players, ${totalReplays} replays)`);
}

const payload = { v: VERSION, syncedAt: new Date().toISOString().slice(0, 16).replace("T", " "), players };
const size = save(payload);
console.log(`Synced ${players.length} players, ${totalReplays} replay links (${(size / 1024).toFixed(1)} KB embedded)`);

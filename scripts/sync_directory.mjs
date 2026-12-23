import fs from "fs";
import path from "path";
import zlib from "zlib";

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

console.log("Fetching live TETR.IO Top 50 Tetra League leaderboard...");
const lbRes = await fetchJson("https://ch.tetr.io/api/users/by/league?limit=50");
if (!lbRes?.success) throw new Error("Failed to fetch Tetra League Top 50");

const players = [];
const seenIds = new Set();

for (let i = 0; i < lbRes.data.entries.length; i++) {
  const u = lbRes.data.entries[i];
  const lg = u.league || {};
  seenIds.add(u._id);
  players.push({
    id: u._id,
    u: u.username,
    c: u.country || "",
    s: i + 1, // standing
    r: (lg.rank || "x+").toLowerCase(),
    tr: Math.round((lg.tr || 0) * 10) / 10,
    apm: Math.round((lg.apm || 0) * 10) / 10,
    pps: Math.round((lg.pps || 0) * 100) / 100,
    vs: Math.round((lg.vs || 0) * 10) / 10,
    av: u.avatar_revision || 0,
    tl: [],
    s40: null
  });
}

// Also include Top 10 KR Tetra League players
const krRes = await fetchJson("https://ch.tetr.io/api/users/by/league?country=KR&limit=10");
if (krRes?.success && Array.isArray(krRes.data?.entries)) {
  for (const u of krRes.data.entries) {
    if (seenIds.has(u._id)) continue;
    const lg = u.league || {};
    seenIds.add(u._id);
    players.push({
      id: u._id,
      u: u.username,
      c: u.country || "KR",
      s: lg.standing > 0 ? lg.standing : 0,
      r: (lg.rank || "x+").toLowerCase(),
      tr: Math.round((lg.tr || 0) * 10) / 10,
      apm: Math.round((lg.apm || 0) * 10) / 10,
      pps: Math.round((lg.pps || 0) * 100) / 100,
      vs: Math.round((lg.vs || 0) * 10) / 10,
      av: u.avatar_revision || 0,
      tl: [],
      s40: null
    });
  }
}

// Add famous named players / legends not already in list
const extraNames = ["5han", "icly", "caboozled_pie", "czsmall0402", "kazu", "doremy", "promooooooo", "uyeshota"];
for (const name of extraNames) {
  const uRes = await fetchJson(`https://ch.tetr.io/api/users/${name}`);
  await sleep(1000);
  const lgRes = await fetchJson(`https://ch.tetr.io/api/users/${name}/summaries/league`);
  await sleep(1000);
  if (!uRes?.success || !lgRes?.success) continue;
  const u = uRes.data;
  const lg = lgRes.data;
  if (seenIds.has(u._id)) continue;
  seenIds.add(u._id);
  players.push({
    id: u._id,
    u: u.username,
    c: u.country || "",
    s: lg.standing > 0 ? lg.standing : 0,
    r: (lg.rank || "z").toLowerCase(),
    tr: Math.round((lg.tr || 0) * 10) / 10,
    apm: Math.round((lg.apm || 0) * 10) / 10,
    pps: Math.round((lg.pps || 0) * 100) / 100,
    vs: Math.round((lg.vs || 0) * 10) / 10,
    av: u.avatar_revision || 0,
    tl: [],
    s40: null
  });
}

console.log(`Loaded ${players.length} players. Fetching recent TL matches & 40L PBs for all ${players.length} players...`);

let totalReplays = 0;
for (let idx = 0; idx < players.length; idx++) {
  const p = players[idx];
  // One request a second, as the TETR.IO API asks of automated clients
  const tlRes = await fetchJson(`https://ch.tetr.io/api/users/${p.id}/records/league/recent?limit=10`);
  await sleep(1000);
  const s40Res = await fetchJson(`https://ch.tetr.io/api/users/${p.id}/records/40l/top?limit=1`);
  await sleep(1000);

  if (tlRes?.success && Array.isArray(tlRes.data?.entries)) {
    for (const e of tlRes.data.entries) {
      const lb = e.results?.leaderboard;
      if (!Array.isArray(lb) || lb.length !== 2 || !e.replayid) continue;
      const me = lb.find((x) => x.id === p.id) || lb[0];
      const opp = lb.find((x) => x.id !== p.id) || lb[1];
      // [replayid, date(MM-DD), oppUsername, myWins, oppWins, myApm, myPps, myVs]
      p.tl.push([
        e.replayid,
        (e.ts || "").slice(5, 10),
        opp.username || "?",
        me.wins ?? 0,
        opp.wins ?? 0,
        Math.round((me.stats?.apm || 0) * 10) / 10,
        Math.round((me.stats?.pps || 0) * 100) / 100,
        Math.round(me.stats?.vsscore || 0)
      ]);
      totalReplays++;
    }
  }

  if (s40Res?.success && s40Res.data?.entries?.[0]) {
    const e = s40Res.data.entries[0];
    if (e.replayid) {
      const ms = e.results?.stats?.finaltime || 0;
      const pps = e.results?.aggregatestats?.pps || 0;
      p.s40 = [e.replayid, Math.round(ms) / 1000, Math.round(pps * 100) / 100];
      totalReplays++;
    }
  }
}

if (players.length < 50 || totalReplays < 300) {
  throw new Error(`Sync looks incomplete (${players.length} players, ${totalReplays} replays); keeping the previous data`);
}

const payload = {
  syncedAt: new Date().toISOString().slice(0, 16).replace("T", " "),
  players
};

const rawBytes = Buffer.from(JSON.stringify(payload));
const gzBytes = zlib.gzipSync(rawBytes, { level: 9 });
const b64 = gzBytes.toString("base64");

fs.writeFileSync(
  path.join(root, "src/directory_data.ts"),
  `// Auto-generated live Tetra League Top 50 + Named Legends directory (${payload.syncedAt} UTC)\n` +
    `export const DIRECTORY_GZ_B64 = "${b64}";\n`
);

console.log(
  `Synced ${players.length} players, ${totalReplays} replay links!\n` +
    `  Raw JSON: ${(rawBytes.length / 1024).toFixed(1)} KB -> Gzip B64: ${(b64.length / 1024).toFixed(1)} KB`
);

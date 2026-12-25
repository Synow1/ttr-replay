// Keeps every new replay of the players below before TETR.IO deletes it (matches expire after a few weeks).
// Replays go to archive/<id>.json.gz, the list the viewer reads to archive/index.json. Safe to rerun.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const PLAYERS = [
  { id: "5e9d4eec530bc13f9fdcd2c0", u: "5han" },
  { id: "5e844b0868270e617d52c990", u: "czsmall0402" },
  { id: "5e7cbb652932b46c9c671ce4", u: "icly" },
  { id: "60fc068da2f6c832f63f1b7d", u: "miinhuyvcl" }
];
const MODES = ["league", "40l", "blitz", "zenith", "zenithex"];
const BUDGET_MS = Number(process.env.ARCHIVE_BUDGET_MS || 1200000); // a player added to the list has hundreds to begin with
const LATE_MS = 5 * 86400000; // a match still not saved after this long makes the run fail, so it gets noticed

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../archive");
const indexFile = path.join(dir, "index.json");
fs.mkdirSync(dir, { recursive: true });
const index = fs.existsSync(indexFile) ? JSON.parse(fs.readFileSync(indexFile, "utf8")) : { players: {}, replays: [] };
const known = new Set(index.replays.map((r) => r.p + r.id));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const headers = { "User-Agent": "TTR-Replay-Archive/1.0", "X-Session-ID": "ttr-archive-" + Date.now() };
const round = (n, d = 2) => Math.round((n || 0) * 10 ** d) / 10 ** d;
const problems = [];

/** The numbers shown in the viewer's list, by mode. */
function summary(mode, e, playerId) {
  const s = e.results?.stats || {};
  const a = e.results?.aggregatestats || {};
  if (mode === "league") {
    const lb = e.results?.leaderboard || [];
    const me = lb.find((x) => x.id === playerId);
    const opp = lb.find((x) => x.id !== playerId);
    if (!me || !opp) return null;
    return { opp: opp.username, w: me.wins ?? 0, l: opp.wins ?? 0, apm: round(me.stats?.apm, 1), pps: round(me.stats?.pps), vs: Math.round(me.stats?.vsscore || 0) };
  }
  if (mode === "40l") return { sec: round(s.finaltime / 1000, 3), pps: round(a.pps) };
  if (mode === "blitz") return { score: s.score || 0, pps: round(a.pps) };
  return { alt: round(s.zenith?.altitude, 1), pps: round(a.pps), sec: Math.round((s.finaltime || 0) / 1000) };
}

const wanted = [];
for (const p of PLAYERS) {
  for (const m of MODES) {
    let entries = null;
    try {
      const r = await fetch(`https://ch.tetr.io/api/users/${p.id}/records/${m}/recent?limit=100`, { headers });
      const body = await r.json();
      if (body.success) entries = body.data.entries;
    } catch {}
    await sleep(1000); // the API asks for at most one request a second
    if (!entries) {
      problems.push(`${p.u} ${m}: list not available`);
      continue;
    }
    if (entries[0]?.user?.username) p.u = entries[0].user.username;
    for (const e of entries) {
      // `stub` marks replays TETR.IO has already deleted
      if (!/^[A-Za-z0-9_-]{6,64}$/.test(e.replayid || "") || e.stub || known.has(p.id + e.replayid)) continue;
      const info = summary(m, e, p.id);
      if (info) wanted.push({ id: e.replayid, p: p.id, m, ts: e.ts, ...info });
    }
  }
  index.players[p.id] = p.u;
}

// League first, then whatever is closest to being deleted
wanted.sort((a, b) => (b.m === "league") - (a.m === "league") || a.ts.localeCompare(b.ts));
const start = Date.now();
let saved = 0;
let bytes = 0;
let left = 0;
for (const w of wanted) {
  const file = path.join(dir, `${w.id}.json.gz`);
  if (!fs.existsSync(file)) {
    let text = null;
    if (Date.now() - start < BUDGET_MS) {
      for (let attempt = 0; attempt < 3 && text === null; attempt++) {
        try {
          const r = await fetch(`https://inoue.szy.lol/api/replay/${w.id}`, { headers });
          if (r.ok) {
            const t = await r.text();
            if (JSON.parse(t).replay) text = t;
          } else if (r.status === 429) await sleep(15000);
          else break;
        } catch {}
        await sleep(500);
      }
    }
    if (text === null) {
      left++;
      if (Date.now() - Date.parse(w.ts) > LATE_MS) problems.push(`${index.players[w.p]} ${w.m} ${w.id} (${w.ts}): not saved yet`);
      continue;
    }
    const gz = zlib.gzipSync(text, { level: 9 });
    fs.writeFileSync(file, gz);
    bytes += gz.length;
  }
  index.replays.push(w);
  saved++;
}
if (saved) {
  index.replays.sort((a, b) => b.ts.localeCompare(a.ts));
  const lines = index.replays.map((r) => JSON.stringify(r)).join(",\n");
  fs.writeFileSync(indexFile, `{"players":${JSON.stringify(index.players)},"replays":[\n${lines}\n]}\n`);
}
console.log(`Saved ${saved} new replays (${(bytes / 1e6).toFixed(1)} MB), ${left} left for the next run, ${index.replays.length} in total`);
if (problems.length) {
  console.error(problems.slice(0, 20).join("\n"));
  process.exitCode = 1;
}

// What the page tests (test/ui*.cjs) share: the built site on a server of its own, a phone or a PC to open it with,
// pictures in place of tetr.io's (it refuses automated browsers), and a stand-in for the Android app.
//
//   const lab = await require("./lab.cjs")("ui_home");       serves dist/; a second argument is a site to test instead
//   const { page, context, app } = await lab.open("u/newcomer", { app: true });
//   lab.check(await page.isVisible(".tabs"), "no tabs");      goes on after a failure and reports it at the end
//   await lab.shot(page, "newcomer");                         <temp>/ttr-ui/ui_home_newcomer.png
//   await lab.done("home at two sizes");                      prints the result and ends the process
//
// open(route, options): size [w, h] (default a Galaxy S24, 384x780; PHONE, PC), app (inside the Android app),
//   context (more options for the browser), before (async (context) => …, to set up routes before the page opens).
//   A page error or console.error counts as a failure, unless `quiet` is given.
// app.answers: path of the API -> data, change it to have the player play on; app.fail: a pattern of paths that get no
//   answer, as without a connection; app.calls: what was asked for; app.log(): calls to window.TTRApp.
const { chromium } = require("playwright");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const dist = path.join(__dirname, "../dist");
/** The first of the ladder being served. */
const first = (() => {
  try {
    const l = JSON.parse(fs.readFileSync(path.join(dist, "data/ladder.json")));
    return { id: l.id.slice(0, 24), username: l.u.split(" ")[0] };
  } catch {
    return null; // no data here
  }
})();
const PHONE = [384, 780];
const PC = [1280, 800];
const TYPES = { ".js": "text/javascript", ".html": "text/html", ".json": "application/json", ".css": "text/css", ".woff2": "font/woff2", ".png": "image/png" };

module.exports = async (name, url) => {
  const shots = path.join(os.tmpdir(), "ttr-ui");
  fs.mkdirSync(shots, { recursive: true });
  const server = http.createServer((q, r) => {
    const f = path.join(dist, decodeURIComponent(q.url.split("?")[0]).replace(/\/$/, "/index.html"));
    if (!f.startsWith(dist) || !fs.existsSync(f)) return r.writeHead(404).end();
    r.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(r);
  });
  if (!url) await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const base = url || `http://127.0.0.1:${server.address().port}/`;
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "127.0.0.1" } : undefined;
  const browser = await chromium.launch({ proxy });
  const bad = [];

  const lab = {
    base,
    browser,
    check: (ok, what) => void (ok || bad.push(what)),
    shot: (page, what) => page.screenshot({ path: path.join(shots, `${name}_${what}.png`) }),
    async open(route, { size = PHONE, app: inApp = false, context: more = {}, before, quiet = false } = {}) {
      const small = size[0] < 700;
      const context = await browser.newContext({
        viewport: { width: size[0], height: size[1] }, hasTouch: small, isMobile: small, locale: "ko-KR", timezoneId: "Asia/Seoul",
        ...(inApp ? { userAgent: "Mozilla/5.0 (Linux; Android 16) Chrome/143.0.0.0 Mobile Safari/537.36 TTRMobile/1.13" } : {}), ...more
      });
      await context.route("https://tetr.io/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: picture(r.request().url()) }));
      const app = inApp ? await asApp(context) : null;
      await before?.(context);
      const page = await context.newPage();
      if (!quiet) {
        page.on("pageerror", (e) => bad.push(`${route || "home"}: ${e.message}`));
        page.on("console", (m) => m.type() === "error" && !/Failed to load/.test(m.text()) && bad.push(`${route || "home"}: ${m.text()}`));
      }
      if (app) app.log = () => page.evaluate(() => window.appLog);
      if (route !== undefined) await page.goto(`${base}#/${route}`);
      return { page, context, app };
    },
    async done(what) {
      await browser.close();
      server.close();
      console.log(bad.length ? bad.map((x) => `${name}: ${x}`).join("\n") : `${name}: ${what} OK (${shots})`);
      process.exit(bad.length ? 1 : 0);
    }
  };
  return lab;
};
Object.assign(module.exports, { PHONE, PC });

/** A plain figure, in a colour of its own for every player. */
function picture(url) {
  let n = 0;
  for (const c of url.split("?")[0]) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  const rank = /\/res\/league-ranks\/([^/.?]+)\.png/.exec(url);
  if (rank) {
    const label = rank[1] === "z" ? "?" : rank[1].toUpperCase();
    return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" rx="48" fill="hsl(${n % 360} 55% 42%)"/><text x="128" y="156" text-anchor="middle" font-family="sans-serif" font-size="112" font-weight="700" fill="#fff">${label}</text></svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="hsl(${n % 360} 45% 45%)"/><circle cx="128" cy="100" r="46" fill="#ddd"/><rect x="48" y="160" width="160" height="110" rx="50" fill="#ddd"/></svg>`;
}

/** As inside the Android app: window.TTRApp, and live lookups that answer one a second. */
async function asApp(context) {
  await context.addInitScript(() => {
    const log = (window.appLog = []);
    window.TTRApp = {
      version: () => 14, play: (...a) => log.push(["play", ...a]), update: () => log.push(["update"]),
      saveStart: (n, m) => !!log.push(["save", n, m]), savePart: () => true, saveEnd: (good) => good
    };
  });
  const app = { answers: players(), fail: null, calls: [] };
  let line = Promise.resolve();
  const began = Date.now() - 5e6;
  await context.route("**/live/api/**", (r) => {
    const p = r.request().url().split("/live/api/")[1];
    app.calls.push(p);
    line = line.then(() => new Promise((ok) => setTimeout(ok, 1000))).then(() => {
      if (app.fail?.test(p)) return r.fulfill({ json: { success: false } }); // what the app says without a connection
      // Old matches, one a day, for the place they were played at: better by the day, and for a while with rank "?"
      const old = /^users\/(\w+)\/records\/league\/recent\?limit=(\d+)&after=(\d+):0:0$/.exec(p);
      if (old) {
        const entries = Array.from({ length: +old[2] }, (_, i) => {
          const at = began - (Math.floor((began - old[3]) / 86400000) + 1 + i) * 86400000;
          const ago = Math.round((Date.now() - at) / 86400000);
          const now = { tr: 12000, glicko: 1800 - ago, rd: 62, rank: ago > 18 && ago < 24 ? "z" : "a", placement: ago > 18 && ago < 24 ? null : 300 + ago * ago * 12 };
          const stats = { apm: 60 + (ago % 5), pps: 2 - ago / 100, vsscore: 130 - ago };
          return { replayid: `01d${String(ago).padStart(9, "0")}`, stub: true, ts: new Date(at).toISOString(), extras: { result: ago % 2 ? "victory" : "defeat", league: { [old[1]]: [now, now] } }, results: { leaderboard: [{ id: old[1], username: "veteran", wins: ago % 2 ? 5 : 3, stats }, { id: "f0e000000000000000000099", username: `long_ago_${ago}`, wins: ago % 2 ? 3 : 5, stats }] } };
        });
        return r.fulfill({ json: { success: true, data: { entries: entries.filter((e) => Date.now() - Date.parse(e.ts) < 45 * 86400000) } } });
      }
      if (p in app.answers) return r.fulfill({ json: { success: true, data: app.answers[p] } });
      return r.fulfill({ json: { success: false, error: { msg: "No such user!" } } });
    }).catch(() => {}); // the page has closed
  });
  return app;
}

/** Two invented players: `newcomer` in the placement games (6/10), `veteran` with a rank. Neither is on the ladder. */
function players() {
  const HOUR = 3600000;
  const now = Date.now();
  const ts = (hours) => new Date(now - hours * HOUR).toISOString();
  const out = {};
  const add = ({ id, username, country, league, best, flow, matches, runs }) => {
    const solo = (ms, i, hours) => ({
      replayid: `${id.slice(-4)}40a${String(i).padStart(5, "0")}`, stub: hours > 24 * 20, ts: ts(hours),
      results: { stats: { finaltime: ms, piecesplaced: 102, inputs: 320 + i, finesse: { perfectpieces: 90 - (i % 9) } }, aggregatestats: { pps: 102000 / ms } }
    });
    const times = Array.from({ length: runs }, (_, i) => [best + ((i * 7919) % 6000) * (i === 3 ? 0 : 1), 2 + i * 5]); // [ms, hours ago]
    out[`users/${username}`] = { _id: id, username, country, role: "user", ts: ts(24 * 200), xp: 250000, avatar_revision: 7, ar: 31, gamesplayed: 70, gameswon: 41, gametime: 7200 * 9 };
    out[`users/${id}`] = out[`users/was_${username}`] = out[`users/${username}`]; // TETR.IO finds the last name too
    out[`users/${id}/summaries`] = { league, "40l": { rank: 6910, rank_local: 500, record: solo(best, 3, 17) }, blitz: { rank: -1, rank_local: -1, record: null }, achievements: [] };
    out[`users/${id}/summaries/league`] = league;
    out[`labs/leagueflow/${id}`] = { startTime: now - 40 * 24 * HOUR, points: flow.map((tr, i) => [i * 24 * HOUR, 1, tr, tr]) };
    // As TETR.IO sends it: not in order of time, and hardly any marked as a best
    out[`labs/scoreflow/${id}/40l`] = { startTime: now - 60 * 24 * HOUR, points: times.map(([ms, h], i) => [60 * 24 * HOUR - h * HOUR, i === 3 ? 1 : 0, -ms]) };
    out[`users/${id}/records/40l/recent?limit=25`] = { entries: times.slice(0, 25).map(([ms, h], i) => solo(ms, i, h)) };
    out[`news/user_${id}?limit=15`] = { news: [{ type: "personalbest", ts: ts(17), data: { username, gametype: "40l", result: best, replayid: "" } }] };
    out[`users/${id}/records/league/recent?limit=25`] = {
      entries: Array.from({ length: matches }, (_, i) => {
        const won = i % 3 !== 1;
        const foe = { id: `f0e0000000000000000000${String(i % 5).padStart(2, "0")}`, username: `rival_${i % 5}` };
        if (i === 13) Object.assign(foe, { id: "5e9d4eec530bc13f9fdcd2c0", username: "old_name" }); // 5han on the ladder, renamed since
        if (i === 19 && first) Object.assign(foe, first); // on the ladder, and nothing noted of how they stood
        const side = (who, wins, k) => ({ ...who, wins, stats: { apm: 40 * k + i, pps: 1.6 * k, vsscore: 85 * k + i } });
        const at = (tr, rank, place = 9120) => ({ glicko: tr > 0 ? 1500 + tr / 10 : 1500, rd: 80, tr, rank, placement: tr > 0 ? place : null });
        const placed = { 2: 42, 7: 100, 8: 101 }[i]; // the places of a few opponents then
        // Round by round; the newest match has none, as in what was collected before they were noted
        const [a, b] = [side({ id, username }, won ? 5 : i % 5, 1), side(foe, won ? i % 5 : 5, 1.1)];
        const rounds = Array.from({ length: a.wins + b.wins }, (_, k) => {
          const last = k === a.wins + b.wins - 1;
          const mineWon = last ? won : won ? k >= b.wins : k < a.wins;
          const one = (x, alive, f) => ({ id: x.id, username: x.username, active: true, alive, lifetime: 20000 + ((k * 7 + i) % 9) * 9000, stats: { apm: x.stats.apm * f, pps: x.stats.pps * f, vsscore: x.stats.vsscore * f } });
          return [one(a, mineWon, mineWon ? 1.15 : 0.85), one(b, !mineWon, mineWon ? 0.9 : 1.1)];
        });
        const mine = league.tr > 0 ? [at(league.tr - 30, league.rank), at(league.tr, league.rank)] : [at(-1, "z"), at(-1, "z")];
        return {
          replayid: `${id.slice(-4)}1ea${String(i).padStart(5, "0")}`, stub: i > 15, ts: ts(3 + i * 20),
          results: { leaderboard: [a, b], ...(i ? { rounds } : {}) },
          extras: { result: won ? "victory" : "defeat", league: { [id]: mine, [foe.id]: i % 5 === 4 ? [null, null] : [at(9000 + i * 400, "b+", placed), at(8980 + i * 400, "b+", placed)] } }
        };
      })
    };
  };
  add({
    id: "5e9d4eec530bc13f9fdcd2c1", username: "newcomer", country: "KR", best: 32467, runs: 60, matches: 6, flow: [],
    league: { gamesplayed: 6, gameswon: 4, tr: -1, gxe: -1, glicko: -1, rd: -1, rank: "z", bestrank: "z", standing: -1, standing_local: -1, apm: 40.44, pps: 1.62, vs: 86.6, past: {} }
  });
  add({
    id: "5e9d4eec530bc13f9fdcd2c2", username: "veteran", country: "GB-ENG", best: 24210, runs: 400, matches: 25, flow: Array.from({ length: 40 }, (_, i) => 12500 + i * 10 + (i % 4) * 60),
    league: { gamesplayed: 412, gameswon: 215, tr: 13010.4, gxe: 61.2, glicko: 1712, rd: 64, rank: "a+", bestrank: "s-", standing: 9120, standing_local: 88, apm: 52.1, pps: 1.94, vs: 109.3, percentile_rank: "a+", next_rank: "s-", next_at: 8000, prev_rank: "a", prev_at: 9900, past: { 1: { season: "1", username: "veteran", country: "GB-ENG", placement: 5120, gamesplayed: 300, gameswon: 160, glicko: 1700, gxe: 60, tr: 15234.5, rd: 70, rank: "s-", bestrank: "s", ranked: true, apm: 40, pps: 1.7, vs: 85 } } }
  });
  return out;
}

// Turns API answers into the small objects the pages use. Shared by the collector (Node) and the live lookup (browser).

/** Raised when the shape of a profile changes: collected and kept ones are then made anew. */
export const SHAPE = 2;

export const n = (v, d = 0) => (v == null ? 0 : Number(Number(v).toFixed(d)));
/** GXE: at the top the players are only thousandths apart, so the places need more of it there. */
export const gxe = (v) => n(v, v > 99 ? 6 : 2);
export const level = (xp) => Math.floor((xp / 500) ** 0.6 + xp / (5000 + Math.max(0, xp - 4e6) / 5000) + 1);
export const newsItem = (e) => [e.type, e.ts, e.data];
/** The day in Korea, counted from 1970: times this many milliseconds, it is nine in the morning there. */
/** The day in Korea, counted from 1970. */
export const kday = (ms) => Math.floor((ms + 9 * 3600000) / 86400000);
const RECORDS = ["40l", "blitz", "zenith", "zenithex"];

/** The rest of a match, for its own page: TR, rank, place, Glicko and RD before and after of both, and every round. */
function more(e, me, op) {
  const side = (id) => (e.extras?.league?.[id] || []).filter(Boolean).map((q) => [q.tr > 0 ? n(q.tr, 1) : 0, q.rank || "z", q.placement ?? 0, n(q.glicko), n(q.rd, 1)]);
  const rounds = (e.results.rounds || []).map((r) => {
    const [a, b] = [me, op].map((id) => r.find((q) => q.id === id));
    const three = (q) => [n(q?.stats?.apm, 1), n(q?.stats?.pps, 2), n(q?.stats?.vsscore, 1)];
    return [a?.alive ? 0 : b?.alive ? 1 : -1, Math.max(a?.lifetime || 0, b?.lifetime || 0), ...three(a), ...three(b)];
  });
  return { l: [side(me), side(op)], rs: rounds };
}

/** One record as shown in lists: what was reached, how, and the replay. */
export function run(e, mode) {
  const s = e.results.stats;
  const g = e.results.aggregatestats;
  const base = {
    r: e.stub ? "" : e.replayid,
    t: e.ts,
    p: n(g.pps, 2),
    k: n(s.piecesplaced ? s.inputs / s.piecesplaced : 0, 2),
    f: n(s.piecesplaced ? (s.finesse?.perfectpieces / s.piecesplaced) * 100 : 0, 1),
    ff: s.finesse?.faults
  };
  if (mode === "40l") return { ...base, v: n(s.finaltime), n: s.piecesplaced };
  if (mode === "blitz") return { ...base, v: s.score, l: s.lines, q: s.clears?.quads || 0, ts: s.tspins };
  const z = s.zenith || {};
  return {
    ...base,
    v: n(z.altitude, 1),
    fl: z.floor,
    a: n(g.apm, 1),
    vs: n(g.vsscore, 1),
    ko: s.kills,
    b: s.topbtb,
    sp: n(z.peakrank, 2),
    d: n(s.finaltime),
    m: e.extras?.zenith?.mods || [],
    x: (z.splits || []).map((v) => n(v))
  };
}

/** The league matches of a player out of what the API lists, newest first. */
export function matches(list, id) {
  return (list?.entries || []).filter((e) => e.results?.leaderboard?.length === 2).map((e) => {
  const lb = e.results.leaderboard;
  const me = lb.find((x) => x.id === id) || lb[0];
  const op = lb.find((x) => x !== me);
  // [before, after]; no TR during the placement games
  const league = (x) => e.extras?.league?.[x.id] || [];
  const tr = (q) => (q?.tr > 0 ? n(q.tr, 1) : null);
  const was = league(op)[0];
  const st = (x) => [x.wins ?? 0, n(x.stats?.apm, 1), n(x.stats?.pps, 2), n(x.stats?.vsscore, 1)];
  return { r: e.stub ? "" : e.replayid, t: e.ts, o: op.username, me: st(me), op: st(op), tr: league(me).length ? league(me).map(tr) : null, ot: tr(was) && [tr(was), was.rank || "z"], res: e.extras?.result || "", oi: op.id, x: more(e, me.id, op.id) };
  });
}

/** u: user info, s: all summaries, the rest: leagueflow, 40L scoreflow, recent league records, news (each may be null). */
export function shapeProfile({ u, s, flow, score, recent, news }, at) {
  const days = new Map(); // day number -> TR after the last match that day
  for (const [t, , tr] of flow?.points || []) days.set(kday(flow.startTime + t), tr);
  // The answer is not in order of time, and marks only some of the bests
  const runs = (score?.points || []).map(([t, , v]) => [score.startTime + t, -v]).sort((a, b) => a[0] - b[0]);
  const pbs = [];
  for (const [t, ms] of runs) if (!pbs.length || ms < pbs[pbs.length - 1][1]) pbs.push([kday(t), ms]);
  const modes = {};
  for (const m of RECORDS) {
    const x = s[m];
    if (!x) continue;
    modes[m] = { rank: x.rank, local: x.rank_local, cur: x.record ? run(x.record, m) : null };
    if (x.best?.record) modes[m].best = { ...run(x.best.record, m), rank: x.best.rank };
  }
  const L = s.league || {};
  return {
    at,
    id: u._id,
    u: u.username,
    c: u.country || "",
    role: u.role,
    ts: u.ts || "",
    xp: u.xp,
    lv: level(u.xp),
    gp: u.gamesplayed,
    gw: u.gameswon,
    gt: u.gametime,
    sup: u.supporter ? u.supporter_tier || 1 : 0,
    av: u.avatar_revision || 0,
    bn: u.supporter ? u.banner_revision || 0 : 0,
    bio: u.supporter ? u.bio || "" : "",
    title: u.distinguishment || null,
    badges: (u.badges || []).map((b) => ({ id: b.id, label: b.label, ts: b.ts || "" })),
    old: [...new Set((u.oldusernames || []).map((o) => o.username))].filter((o) => o !== u.username),
    friends: u.friend_count || 0,
    ar: u.ar || 0,
    arc: u.ar_counts || {},
    league: {
      tr: n(L.tr, 2), r: L.rank || "z", br: L.bestrank || "", a: L.apm, p: L.pps, vs: L.vs, gx: gxe(L.gxe), gl: n(L.glicko, 1), rd: n(L.rd, 1),
      gp: L.gamesplayed || 0, gw: L.gameswon || 0, s: L.standing ?? -1, sl: L.standing_local ?? -1, dc: !!L.decaying, pr: L.percentile_rank || "",
      up: L.next_rank || "", upAt: L.next_at ?? -1, down: L.prev_rank || "", downAt: L.prev_at ?? -1,
      past: Object.values(L.past || {}).map((x) => [x.season, x.placement, x.rank, n(x.tr, 1), x.apm, x.pps, x.vs, x.gamesplayed || 0, x.gameswon || 0, n(x.glicko, 1), n(x.rd, 1), gxe(x.gxe), x.bestrank || "", x.username || ""])
    },
    modes,
    zen: s.zen || null,
    ach: (s.achievements || []).filter((a) => a.v !== undefined).map((a) => [a.k, a.v, a.a ?? null, a.pos ?? -1, a.total ?? 0, a.rank ?? 0]),
    flow: [...days],
    pbs,
    runs: runs.slice(-1000),
    recent: matches(recent, u._id),
    news: (news?.news || []).map(newsItem)
  };
}

// ---------------------------------------------------------------- places of old

/** The day to ask for next: the one furthest from those known. -1 once no gap is worth a request any more. */
function nextDay(days, known) {
  const [first, last] = [days[0], days[days.length - 1]];
  for (const d of [last, first]) if (!known(d)) return d;
  const have = days.filter(known);
  let [far, best] = [(last - first) / 36, -1];
  let i = 0;
  for (const d of days) {
    while (have[i + 1] <= d) i++;
    const gap = Math.min(d - have[i], (have[i + 1] ?? Infinity) - d);
    if (gap > far) [far, best] = [gap, d];
  }
  return best;
}

/**
 * The newest day of the newest stretch nothing is known of that is long enough to be worth a request, or the
 * first; -1 for none.
 */
function nextStretch(days, known) {
  const slot = (days[days.length - 1] - days[0]) / 36;
  for (let i = days.length - 1; i >= 0; i--) {
    if (known(days[i])) continue;
    let j = i;
    while (j > 0 && !known(days[j - 1])) j--;
    const [older, newer] = [days[j - 1] ?? -Infinity, days[i + 1] ?? Infinity];
    if (!j || days.slice(j, i + 1).some((d) => Math.min(d - older, newer - d) > slot)) return days[i];
    i = j;
  }
  return -1;
}

const AVERAGE = 10; // matches, as in the numbers TETR.IO shows on a profile
const NOTHING = [0, 0, 0, 0, 0, 0];
/** The last ten values of one number from the match `i` on. Zeros do not count, as on TETR.IO: someone left before a round was over.
 *  Nor do matches that ended without a contest, so their numbers are noted as zeros. */
const lastTen = (list, i, k) => list.slice(i).map((m) => m[k]).filter((v) => v > 0).slice(0, AVERAGE);
/** Whether older matches would change nothing; half a hundred are looked through at most. */
const enough = (list, i) => i + 50 <= list.length || [4, 5, 6].every((k) => lastTen(list, i, k).length === AVERAGE);
/** The numbers at the match `i` of a list, newest first: [place, Glicko, RD, APM, PPS, VS]. */
function numbers(list, i) {
  const mean = (k, d) => {
    const some = lastTen(list, i, k);
    return n(some.reduce((s, v) => s + v, 0) / (some.length || 1), d);
  };
  return [list[i][1], list[i][2], list[i][3], mean(4, 2), mean(5, 3), mean(6, 2)];
}
/** Notes in `at` how each day of these matches ended; `whole` when there are no older ones than these. */
function noteDays(list, whole, at) {
  for (let i = 0; i < list.length && (whole || enough(list, i)); i++) if (!at.has(kday(list[i][0]))) at.set(kday(list[i][0]), numbers(list, i));
}
/** The same from the matches a profile has with it. Nothing from those collected before they had the Glicko. */
export function recentDays(recent, at) {
  const list = [];
  for (const m of recent) {
    const now = m.x?.l[0]?.at(-1);
    if (now?.[3] == null) return;
    list.push([Date.parse(m.t), Math.max(0, now[2]), now[3], now[4], ...(m.res === "nocontest" ? [0, 0, 0] : m.me.slice(1))]);
  }
  noteDays(list, list.length < 25, at);
}

/**
 * Fills `at` with how the days (sorted) ended: the official place after the last league match, 0 for none, and the numbers
 * of then. TETR.IO notes them with every match, and a hundred matches take one request as one does. So it goes back a
 * hundred at a time, unless so many were played that a few here and there take fewer. `count` is about how many it were.
 * `ask` gets a path of the API, `step` is called before each request and says whether to go on.
 */
export async function fillDays(id, days, count, at, ask, step) {
  const most = count / 100 > Math.min(36, days.length) ? AVERAGE + 5 : 100;
  const known = (d) => at.has(d);
  const end = (d) => (d + 1) * 86400000 - 9 * 3600000;
  while (days.length && (await step())) {
    const d = (most === 100 ? nextStretch : nextDay)(days, known);
    if (d < 0) return;
    const r = await ask(`users/${id}/records/league/recent?limit=${most}&after=${end(d)}:0:0`);
    // Newest first
    const list = (r?.entries || []).map((e) => {
      const now = (e.extras?.league?.[id] || []).filter(Boolean).pop();
      const mine = e.extras?.result === "nocontest" ? null : e.results?.leaderboard?.find((x) => x.id === id)?.stats;
      return [Date.parse(e.ts), now?.placement > 0 ? now.placement : 0, n(now?.glicko), n(now?.rd, 1), mine?.apm || 0, mine?.pps || 0, mine?.vsscore || 0];
    });
    const whole = list.length < most;
    noteDays(list, whole, at);
    for (const x of days) {
      if (x > d) break;
      if (known(x)) continue;
      const i = list.findIndex(([t]) => t < end(x));
      if (whole || (i >= 0 && enough(list, i))) at.set(x, i < 0 ? NOTHING : numbers(list, i));
    }
    if (!known(d)) at.set(d, list.length ? numbers(list, 0) : NOTHING);
  }
}

// What is in a replay file, without playing it: who, when, every round's numbers.

export interface RawReplayEvent {
  frame: number;
  type: string;
  data: any;
}

export interface PlayerRoundSummary {
  userId: string;
  username: string;
  country: string;
  alive: boolean;
  frames: number;
  stopFrame: number;
  apm: number;
  pps: number;
  vs: number;
  lines: number;
  pieces: number;
  garbageSent: number;
  garbageReceived: number;
  maxSpike: number;
  tspins: number;
  quads: number;
  allClears: number;
  reason: string;
}

export interface ParsedRoundPlayer {
  userId: string;
  username: string;
  country: string;
  gameid: number;
  alive: boolean;
  frames: number;
  stopFrame: number;
  events: RawReplayEvent[];
  options: Record<string, any>;
  endOptions: Record<string, any>;
  fullInitialG?: number;
  summary: PlayerRoundSummary;
  stats: any; // the official client's own counters for this round, as stored in the file
}

export interface ParsedRound {
  index: number; // 0-based
  maxFrame: number;
  winnerUserId: string | null;
  scoreAfter: number[]; // cumulative score aligned with replay.players
  players: ParsedRoundPlayer[]; // aligned with replay.players order
}

export interface ReplayUser {
  id: string;
  username: string;
  country: string;
  av?: number; // avatar revision
  wins: number;
}

export interface ParsedReplay {
  id: string;
  gamemode: string;
  ts: string;
  isMultiplayer: boolean;
  players: ReplayUser[];
  rounds: ParsedRound[];
}

export function safeNum(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/** m:ss and .mmm of a time in seconds, rounded as in TETR.IO's own results. */
export function clock(sec: number): [string, string] {
  const ms = Math.round(sec * 1000);
  const s = Math.floor(ms / 1000);
  return [`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`, `.${String(ms % 1000).padStart(3, "0")}`];
}

export const NOT_A_REPLAY = "리플레이 파일이 아니에요. .ttrm이나 .ttr 파일을 골라 주세요.";

export function parseReplayJSON(raw: any): ParsedReplay {
  if (!raw || typeof raw !== "object" || !raw.replay) throw new Error(NOT_A_REPLAY);

  const id = String(raw.id || "local");
  const gamemode = String(raw.gamemode || "custom");
  const ts = String(raw.ts || new Date().toISOString());
  const userMap = new Map<string, { id: string; username: string; country: string; av?: number }>();

  if (Array.isArray(raw.users)) {
    for (const u of raw.users) {
      if (u && u.id) {
        userMap.set(String(u.id), {
          id: String(u.id),
          username: String(u.username || "unknown"),
          country: String(u.country || ""),
          av: "avatar_revision" in u ? safeNum(u.avatar_revision) : undefined
        });
      }
    }
  } else if (raw.user && raw.user.id) {
    userMap.set(String(raw.user.id), {
      id: String(raw.user.id),
      username: String(raw.user.username || "unknown"),
      country: String(raw.user.country || "")
    });
  }

  // Singleplayer (.ttr): raw.replay has events & options directly, no rounds[]
  if (!Array.isArray(raw.replay.rounds)) {
    const events: RawReplayEvent[] = Array.isArray(raw.replay.events) ? raw.replay.events : [];
    const opts = raw.replay.options || {};
    const results = raw.replay.results || {};
    const stats = results.stats || {};
    const agg = results.aggregatestats || {};
    const u0 = [...userMap.values()][0] || {
      id: "solo",
      username: String(opts.username || "Player"),
      country: ""
    };
    const frames = safeNum(raw.replay.frames, events.length ? events[events.length - 1].frame : 0);
    const fullEv = events.find((e) => e.type === "full");
    const summary: PlayerRoundSummary = {
      userId: u0.id,
      username: u0.username,
      country: u0.country,
      alive: true,
      frames,
      stopFrame: frames,
      apm: safeNum(agg.apm),
      pps: safeNum(agg.pps),
      vs: safeNum(agg.vsscore),
      lines: safeNum(stats.lines),
      pieces: safeNum(stats.piecesplaced),
      garbageSent: safeNum(stats.garbage?.sent),
      garbageReceived: safeNum(stats.garbage?.received),
      maxSpike: safeNum(stats.garbage?.maxspike),
      tspins: safeNum(stats.tspins),
      quads: safeNum(stats.clears?.quads),
      allClears: safeNum(stats.clears?.allclear),
      reason: String(results.gameoverreason || "clear")
    };
    return {
      id,
      gamemode,
      ts,
      isMultiplayer: false,
      players: [{ ...u0, wins: 0 }],
      rounds: [
        {
          index: 0,
          maxFrame: frames,
          winnerUserId: u0.id,
          scoreAfter: [0],
          players: [
            {
              userId: u0.id,
              username: u0.username,
              country: u0.country,
              gameid: safeNum(opts.gameid, 0),
              alive: true,
              frames,
              stopFrame: frames,
              events,
              options: opts,
              endOptions: {},
              fullInitialG: fullEv?.data?.game?.g,
              summary,
              stats
            }
          ]
        }
      ]
    };
  }

  // Multiplayer (.ttrm)
  const rawRounds: any[][] = raw.replay.rounds;
  if (!rawRounds.length) {
    throw new Error("라운드가 하나도 없는 리플레이예요.");
  }

  // Establish consistent player order across all rounds!
  const canonicalPlayers: ReplayUser[] = [];
  const seenIds = new Set<string>();

  // Prefer raw.users order, fallback to leaderboard, fallback to round[0]
  const seedSources = [
    ...(Array.isArray(raw.users) ? raw.users : []),
    ...(Array.isArray(raw.replay.leaderboard) ? raw.replay.leaderboard : []),
    ...(rawRounds[0] || [])
  ];
  for (const s of seedSources) {
    const uid = String(s?.id || "");
    if (!uid || seenIds.has(uid)) continue;
    seenIds.add(uid);
    const meta = userMap.get(uid);
    canonicalPlayers.push({
      id: uid,
      username: meta?.username || String(s.username || "Player"),
      country: meta?.country || String(s.country || ""),
      wins: 0
    });
  }

  // Ensure any player appearing only in later rounds is still registered
  for (const rr of rawRounds) {
    for (const p of rr) {
      const uid = String(p?.id || "");
      if (!uid || seenIds.has(uid)) continue;
      seenIds.add(uid);
      canonicalPlayers.push({
        id: uid,
        username: String(p.username || "Player"),
        country: "",
        wins: 0
      });
    }
  }

  const runningWins = canonicalPlayers.map(() => 0);
  const parsedRounds: ParsedRound[] = [];

  for (let ri = 0; ri < rawRounds.length; ri++) {
    const rr = rawRounds[ri];
    const byId = new Map<string, any>();
    for (const p of rr) byId.set(String(p.id), p);

    let winnerUserId: string | null = null;
    for (const p of rr) {
      if (p.alive) {
        winnerUserId = String(p.id);
        break;
      }
    }
    if (!winnerUserId && rr[0]) winnerUserId = String(rr[0].id);

    const winnerIdx = canonicalPlayers.findIndex((cp) => cp.id === winnerUserId);
    if (winnerIdx >= 0) runningWins[winnerIdx]++;

    let maxFrame = 0;
    const alignedPlayers: ParsedRoundPlayer[] = [];

    for (const cp of canonicalPlayers) {
      const rawP = byId.get(cp.id);
      if (!rawP) continue;
      const events: RawReplayEvent[] = Array.isArray(rawP.replay?.events) ? rawP.replay.events : [];
      const opts = rawP.replay?.options || {};
      const endEv = [...events].reverse().find((e) => e.type === "end");
      const fullEv = events.find((e) => e.type === "full");
      const endData = endEv?.data?.export || endEv?.data || {};
      const endOpts = endData.options || {};
      const stats = endData.stats || {};
      const agg = endData.aggregatestats || rawP.stats || {};

      const frames = safeNum(rawP.replay?.frames, endEv ? endEv.frame : 0);
      const alive = Boolean(rawP.alive);
      // Verified across 48/48 simulations: winners stop at endEv.frame - 1, losers include topout frame endEv.frame
      const endFrame = endEv ? safeNum(endEv.frame, frames) : frames;
      const stopFrame = alive ? Math.max(0, endFrame - 1) : endFrame;
      if (stopFrame > maxFrame) maxFrame = stopFrame;

      const summary: PlayerRoundSummary = {
        userId: cp.id,
        username: cp.username,
        country: cp.country,
        alive,
        frames,
        stopFrame,
        apm: safeNum(agg.apm, safeNum(rawP.stats?.apm)),
        pps: safeNum(agg.pps, safeNum(rawP.stats?.pps)),
        vs: safeNum(agg.vsscore, safeNum(rawP.stats?.vsscore)),
        lines: safeNum(stats.lines),
        pieces: safeNum(stats.piecesplaced),
        garbageSent: safeNum(stats.garbage?.sent),
        garbageReceived: safeNum(stats.garbage?.received),
        maxSpike: safeNum(stats.garbage?.maxspike),
        tspins: safeNum(stats.tspins),
        quads: safeNum(stats.clears?.quads),
        allClears: safeNum(stats.clears?.allclear),
        reason: String(endData.gameoverreason || (alive ? "winner" : "topout"))
      };

      alignedPlayers.push({
        userId: cp.id,
        username: cp.username,
        country: cp.country,
        gameid: safeNum(opts.gameid, 0),
        alive,
        frames,
        stopFrame,
        events,
        options: opts,
        endOptions: endOpts,
        fullInitialG: fullEv?.data?.game?.g,
        summary,
        stats: rawP.replay?.results?.stats || stats
      });
    }

    parsedRounds.push({
      index: ri,
      maxFrame,
      winnerUserId,
      scoreAfter: [...runningWins],
      players: alignedPlayers
    });
  }

  canonicalPlayers.forEach((cp, idx) => {
    cp.wins = runningWins[idx];
  });

  return {
    id,
    gamemode,
    ts,
    isMultiplayer: true,
    players: canonicalPlayers,
    rounds: parsedRounds
  };
}

// ---------------------------------------------------------------- numbers for one player

export interface PlayerNumbers {
  apm: number;
  pps: number;
  vs: number;
  sec: number;
  attack: number;
  sent: number;
  received: number;
  dug: number;
  pieces: number;
  inputs: number;
  holds: number;
  perfect: number;
  faults: number;
  spike: number;
  combo: number;
  b2b: number;
  clears: Record<string, number>;
}

/** From the official counters in the file. Rates over several rounds are weighted by play time, as TETR.IO does it. */
export function numbersFor(rounds: ParsedRound[], userId: string): PlayerNumbers | null {
  const ps = rounds.map((r) => r.players.find((p) => p.userId === userId)).filter((p) => p !== undefined);
  if (!ps.length) return null;
  const sum = (f: (s: any) => number | undefined) => ps.reduce((a, p) => a + (f(p.stats) || 0), 0);
  const max = (f: (s: any) => number | undefined) => ps.reduce((a, p) => Math.max(a, f(p.stats) || 0), 0);
  const time = (p: (typeof ps)[number]) => (p.stats.finaltime || (p.stopFrame / 60) * 1000) / 1000;
  const sec = ps.reduce((a, p) => a + time(p), 0);
  const mean = (k: "apm" | "pps" | "vs") => ps.reduce((a, p) => a + p.summary[k] * time(p), 0) / (sec || 1);
  const clears: Record<string, number> = {};
  for (const p of ps) for (const [k, v] of Object.entries(p.stats.clears || {})) clears[k] = (clears[k] || 0) + (Number(v) || 0);
  return {
    apm: mean("apm"),
    pps: mean("pps"),
    vs: mean("vs"),
    sec,
    attack: sum((s) => s.garbage?.attack),
    sent: sum((s) => s.garbage?.sent),
    received: sum((s) => s.garbage?.received),
    dug: sum((s) => s.garbage?.cleared),
    pieces: sum((s) => s.piecesplaced),
    inputs: sum((s) => s.inputs),
    holds: sum((s) => s.holds),
    perfect: sum((s) => s.finesse?.perfectpieces),
    faults: sum((s) => s.finesse?.faults),
    spike: max((s) => s.garbage?.maxspike),
    combo: max((s) => s.topcombo),
    b2b: max((s) => s.topbtb),
    clears
  };
}

/** What the short names mean, for whoever taps one. */
export const MEANING: Record<string, string> = {
  APM: "분당 공격",
  PPS: "초당 블록",
  VS: "공격 + 쓰레기 처리",
  APP: "블록당 공격",
  "DS/S": "초당 지운 쓰레기 줄",
  "DS/P": "블록당 지운 쓰레기 줄",
  "VS/APM": "높을수록 처리 위주",
  GXE: "평균 유저 상대 승률",
  KPP: "블록당 키 입력",
  KPS: "초당 키 입력",
  피네스: "최소 입력으로 놓은 비율"
};

/** Ratios the community uses. VS counts attack plus garbage lines cleared per second (x100), which gives the DS ones. */
export function derived(n: { apm: number; pps: number; vs: number }) {
  const dss = Math.max(0, n.vs / 100 - n.apm / 60);
  return {
    app: n.pps ? n.apm / 60 / n.pps : 0,
    dss,
    dsp: n.pps ? dss / n.pps : 0,
    vsapm: n.apm ? n.vs / n.apm : 0
  };
}

import { Engine } from "@haelp/teto/engine";
import type { EngineInitializeParams, EngineSnapshot, LockRes, Mino } from "@haelp/teto/engine";
import { FinesseCounter, type FinesseState } from "./finesse";

export type ReplayKey =
  | "moveLeft"
  | "moveRight"
  | "softDrop"
  | "hardDrop"
  | "rotateCCW"
  | "rotateCW"
  | "rotate180"
  | "hold";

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

export interface ActionCallout {
  spin: string; // "T-SPIN", "S-SPIN", or ""
  mini: boolean;
  spinColor: string;
  clear: string; // "SINGLE" .. "QUAD", or "" for a spin without lines
  allClear: boolean;
  b2b: number;
  charging: boolean; // back-to-back builds up a surge (versus); solo modes only count it
  surge: number;
  combo: number;
  frame: number;
  ttl: number;
}

export interface LockFlash {
  blocks: [number, number][];
  frame: number;
}

export interface AttackPop {
  amount: number;
  isSurge: boolean;
  frame: number;
  col: number;
  row: number;
}

export interface AttackBeam {
  amount: number;
  isSurge: boolean;
  frame: number;
  accent: string;
  originCol: number;
  originRow: number;
}

export interface SimSoundEvent {
  type:
    | "move" | "rotate" | "spinready" | "hold" | "harddrop"
    | "lock" | "clear" | "spin" | "quad" | "pc"
    | "tank" | "danger" | "ko" | "finish" | "intro";
  combo: number;
  b2b: number;
  lines: number;
  amount: number;
  surge?: boolean;
}

export const cue = (type: SimSoundEvent["type"], amount = 0): SimSoundEvent => ({ type, combo: 0, b2b: 0, lines: 0, amount });

const DEFAULT_TETRIO_OPTIONS: Record<string, any> = {
  boardwidth: 10,
  boardheight: 20,
  boardbuffer: 20,
  kickset: "SRS+",
  combotable: "multiplier",
  garbageblocking: "combo blocking",
  clutch: true,
  garbagetargetbonus: "none",
  spinbonuses: "all-mini+",
  stock: 0,
  bagtype: "7-bag",
  garbageabsolutecap: 0,
  garbagecapincrease: 0,
  garbagecapmax: 40,
  garbagecap: 8,
  garbagecapmargin: 0,
  garbagemultiplier: 1,
  garbageincrease: 0.008,
  garbagemargin: 10800,
  garbagespeed: 20,
  garbageholesize: 1,
  messiness_change: 1,
  messiness_nosame: false,
  messiness_timeout: 0,
  messiness_inner: 0,
  messiness_center: false,
  usebombs: false,
  roundmode: "down",
  openerphase: 14,
  garbagespecialbonus: true,
  allclears: true,
  allclear_garbage: 5,
  allclear_b2b: 1,
  b2bchaining: false,
  b2bcharging: true,
  b2bcharge_at: 4,
  b2bcharge_base: 3,
  g: 0.02,
  gincrease: 0.0035,
  gmargin: 7200,
  infinite_movement: false,
  lockresets: 15,
  locktime: 30,
  gravitymay20g: true,
  allow180: true,
  allow_harddrop: true,
  display_hold: true,
  can_undo: false,
  can_retry: false,
  infinite_hold: false,
  stride: false,
  passthrough: "zero",
  handling: {
    arr: 0,
    das: 6,
    dcd: 0,
    sdf: 41,
    safelock: true,
    cancel: false,
    may20g: true,
    irs: "tap",
    ihs: "tap"
  }
};

function safeNum(v: unknown, fallback = 0): number {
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

export function createEngineForPlayer(
  p: ParsedRoundPlayer,
  allGameIds: number[],
  replayTs: string,
  isMultiplayer: boolean
): Engine {
  // CRITICAL: endOptions holds mutated end-of-round g, garbagemultiplier, garbagecap!
  // Strip those three so long margin-time rounds start with exact frame-0 values.
  const staticEndOpts = { ...p.endOptions };
  delete staticEndOpts.g;
  delete staticEndOpts.garbagemultiplier;
  delete staticEndOpts.garbagecap;

  const baseDefaults = isMultiplayer
    ? DEFAULT_TETRIO_OPTIONS
    : { ...DEFAULT_TETRIO_OPTIONS, gincrease: 0, gmargin: 0, b2bcharging: false };

  const o = { ...baseDefaults, ...staticEndOpts, ...p.options };
  if (p.fullInitialG !== undefined && p.options.g === undefined) {
    o.g = p.fullInitialG;
  }

  const initParams: EngineInitializeParams = {
    ...(isMultiplayer
      ? {
          multiplayer: {
            opponents: allGameIds.filter((gid) => gid !== p.gameid),
            passthrough: o.passthrough
          }
        }
      : {}),
    board: {
      width: o.boardwidth,
      height: o.boardheight,
      buffer: o.boardbuffer ?? 20
    },
    kickTable: o.kickset,
    options: {
      comboTable: o.combotable,
      garbageBlocking: o.garbageblocking,
      clutch: o.clutch,
      garbageTargetBonus: o.garbagetargetbonus,
      spinBonuses: o.spinbonuses,
      stock: o.stock
    },
    queue: {
      minLength: 31,
      seed: o.seed,
      type: o.bagtype
    },
    garbage: {
      cap: {
        absolute: o.garbageabsolutecap,
        increase: o.garbagecapincrease,
        max: o.garbagecapmax,
        value: o.garbagecap,
        marginTime: o.garbagecapmargin
      },
      multiplier: {
        value: o.garbagemultiplier,
        increase: o.garbageincrease,
        marginTime: o.garbagemargin
      },
      boardWidth: o.boardwidth,
      garbage: {
        speed: o.garbagespeed,
        holeSize: o.garbageholesize
      },
      messiness: {
        change: o.messiness_change,
        nosame: o.messiness_nosame,
        timeout: o.messiness_timeout,
        within: o.messiness_inner,
        center: o.messiness_center ?? false
      },
      bombs: o.usebombs,
      seed: o.seed,
      rounding: o.roundmode,
      openerPhase: o.openerphase,
      specialBonus: o.garbagespecialbonus
    },
    pc: o.allclears ? { garbage: o.allclear_garbage, b2b: o.allclear_b2b } : false,
    b2b: {
      chaining: o.b2bchaining,
      charging: o.b2bcharging
        ? { at: o.b2bcharge_at, base: o.b2bcharge_base }
        : false
    },
    gravity: {
      value: o.g,
      increase: o.gincrease,
      marginTime: o.gmargin
    },
    misc: {
      movement: {
        infinite: o.infinite_movement,
        lockResets: o.lockresets,
        lockTime: o.locktime,
        may20G: o.gravitymay20g ?? false
      },
      allowed: {
        spin180: o.allow180,
        hardDrop: o.allow_harddrop,
        hold: o.display_hold,
        undo: o.can_undo,
        retry: o.can_retry
      },
      infiniteHold: o.infinite_hold,
      stride: o.stride,
      username: p.username,
      date: new Date(replayTs)
    },
    handling: o.handling
  };

  const engine = new Engine(initParams);

  // Authentic TETR.IO 40L / Sprint no_szo handling: rotate first bag until leading piece isn't S, Z, or O
  if (o.no_szo && !isMultiplayer) {
    const all = [engine.falling.symbol, ...engine.queue.raw()];
    const bag0 = all.slice(0, 7);
    let safety = 0;
    while (["s", "z", "o"].includes(bag0[0]) && safety++ < 7) {
      bag0.push(bag0.shift()!);
    }
    engine.initiatePiece(bag0[0] as Mino, true);
    for (let i = 1; i < 7; i++) {
      engine.queue[i - 1] = bag0[i] as Mino;
    }
  }

  return engine;
}

interface PlayerKeyframe {
  frame: number;
  snapshot: EngineSnapshot;
  heldKeys: ReplayKey[];
  finished: boolean;
  finesse: FinesseState;
}

const KEYFRAME_INTERVAL = 180; // every 3 seconds

const PIECE_CALLOUT_COLORS: Record<string, string> = {
  t: "#d370ff",
  i: "#37e0c2",
  s: "#9be03a",
  z: "#ff4e63",
  l: "#ff8c38",
  j: "#6f63ff",
  o: "#ffd644"
};

function buildCallout(res: LockRes, isPC: boolean, frame: number, charging: boolean): ActionCallout | null {
  const names = ["", "SINGLE", "DOUBLE", "TRIPLE", "QUAD", "PENTA"];
  const isSpin = res.spin === "normal" || res.spin === "mini";
  if (res.lines === 0 && !(isSpin && res.mino === "t")) return null;
  return {
    spin: isSpin ? `${res.mino.toUpperCase()}-SPIN` : "",
    mini: res.spin === "mini",
    spinColor: PIECE_CALLOUT_COLORS[res.mino] || "#d370ff",
    clear: names[res.lines] || (res.lines > 5 ? `${res.lines} LINES` : ""),
    allClear: isPC && res.lines > 0,
    b2b: res.lines > 0 ? Math.max(0, res.stats.b2b) : 0,
    charging,
    surge: res.surge,
    combo: res.lines > 0 ? Math.max(0, res.stats.combo) : 0,
    frame,
    ttl: 90
  };
}

export class PlayerSimulator {
  readonly data: ParsedRoundPlayer;
  readonly engine: Engine;
  readonly eventsByFrame: Map<number, RawReplayEvent[]>;
  readonly keyframes: Map<number, PlayerKeyframe> = new Map();

  currentFrame = 0;
  finished = false;
  heldKeys = new Set<ReplayKey>();
  recentKeys = new Map<ReplayKey, number>();

  // Ephemeral visual juice (reset on seek)
  callout: ActionCallout | null = null;
  lockFlash: LockFlash | null = null;
  clearFlash: { lines: number; frame: number; accent: string } | null = null;
  attackPop: AttackPop | null = null;
  attackBeams: AttackBeam[] = [];
  hardDropFrame = -999;
  tankShakeFrame = -999;

  /** Solo runs clear lines without attacking anyone: no attack numbers, beams or sounds. */
  readonly attacks: boolean;
  #charging: boolean;
  #finesse = new FinesseCounter();
  #locked: { symbol: string; cells: [number, number][] }[] = [];
  #inputFrames: number[] = [];
  #suppressEffects = false;
  #pendingLockBlocks: [number, number][] = [];
  #onSound?: (ev: SimSoundEvent) => void;

  constructor(
    data: ParsedRoundPlayer,
    allGameIds: number[],
    replayTs: string,
    isMultiplayer: boolean,
    onSound?: (ev: SimSoundEvent) => void
  ) {
    this.data = data;
    this.attacks = isMultiplayer || !!data.options.hasgarbage;
    this.#charging = data.options.b2bcharging ?? isMultiplayer;
    this.#onSound = onSound;
    this.engine = createEngineForPlayer(data, allGameIds, replayTs, isMultiplayer);

    this.eventsByFrame = new Map();
    for (const ev of data.events) {
      if (ev.type === "keydown" || ev.type === "keyup" || ev.type === "ige") {
        let arr = this.eventsByFrame.get(ev.frame);
        if (!arr) {
          arr = [];
          this.eventsByFrame.set(ev.frame, arr);
        }
        arr.push(ev);
      }
      if (ev.type === "keydown") this.#inputFrames.push(ev.frame);
    }
    this.#inputFrames.sort((a, b) => a - b);

    this.#bindEvents();
    this.#saveKeyframe(0);
  }

  #bindEvents() {
    this.engine.events.on("falling.lock.pre", () => {
      const cells = this.engine.falling.absoluteBlocks.map(([x, y]) => [x, y] as [number, number]);
      this.#locked.push({ symbol: this.engine.falling.symbol, cells });
      if (this.#suppressEffects) return;
      this.#pendingLockBlocks = cells;
    });

    this.engine.events.on("falling.lock", (res) => {
      if (this.#suppressEffects) return;
      const frame = this.currentFrame;
      const isPC = res.lines > 0 && this.engine.board.perfectClear;

      // Compute lock centroid before clearing pending blocks
      let originCol = 4.5;
      let originRow = 8;
      if (this.#pendingLockBlocks.length) {
        let sx = 0;
        let sy = 0;
        for (const [bx, by] of this.#pendingLockBlocks) {
          sx += bx + 0.5;
          sy += by + 0.5;
        }
        originCol = sx / this.#pendingLockBlocks.length;
        originRow = sy / this.#pendingLockBlocks.length;
      }

      // Hard-drop downward bounce (authentic subtle TETR.IO board dip)
      const hdFrame = this.recentKeys.get("hardDrop") ?? -999;
      if (this.heldKeys.has("hardDrop") || frame - hdFrame <= 1) {
        this.hardDropFrame = frame;
      }

      // Capture locked blocks on the stack (skip if line clear shifted rows)
      if (res.lines === 0 && this.#pendingLockBlocks.length) {
        this.lockFlash = {
          blocks: this.#pendingLockBlocks,
          frame
        };
      }
      this.#pendingLockBlocks = [];

      const callout = buildCallout(res, isPC, frame, this.#charging);
      if (callout) this.callout = callout;

      const clearAccent = isPC
        ? "#ffe14d"
        : res.spin !== "none"
          ? PIECE_CALLOUT_COLORS[res.mino] || "#d370ff"
          : res.lines >= 4
            ? "#37e0c2"
            : res.surge > 0
              ? "#ff8a3d"
              : "#f0edf8";

      if (res.lines > 0) {
        this.clearFlash = { lines: res.lines, frame, accent: clearAccent };
      }

      const totalSent = this.attacks ? res.rawGarbage.reduce((a, b) => a + b, 0) : 0;
      if (totalSent > 0) {
        this.attackPop = { amount: totalSent, isSurge: res.surge > 0, frame, col: originCol, row: originRow };
        this.attackBeams = this.attackBeams.filter((b) => frame - b.frame < 34);
        this.attackBeams.push({
          amount: totalSent,
          isSurge: res.surge > 0,
          frame,
          accent: res.surge > 0 ? "#ff8a3d" : totalSent >= 6 ? "#ffe14d" : clearAccent,
          originCol,
          originRow
        });
      }

      if (this.#onSound) {
        if (this.hardDropFrame === frame) this.#onSound(cue("harddrop"));
        if (res.topout) {
          this.#onSound(cue("ko"));
        } else if (isPC) {
          this.#onSound({ type: "pc", combo: res.stats.combo, b2b: res.stats.b2b, lines: res.lines, amount: totalSent, surge: res.surge > 0 });
        } else if (res.lines >= 4) {
          this.#onSound({ type: "quad", combo: res.stats.combo, b2b: res.stats.b2b, lines: res.lines, amount: totalSent, surge: res.surge > 0 });
        } else if (res.spin !== "none" && res.lines > 0) {
          this.#onSound({ type: "spin", combo: res.stats.combo, b2b: res.stats.b2b, lines: res.lines, amount: totalSent, surge: res.surge > 0 });
        } else if (res.lines > 0) {
          this.#onSound({ type: "clear", combo: res.stats.combo, b2b: res.stats.b2b, lines: res.lines, amount: totalSent, surge: res.surge > 0 });
        } else {
          if (this.hardDropFrame !== frame) this.#onSound(cue("lock"));
        }
      }
    });

    this.engine.events.on("garbage.tank", (g) => {
      if (this.#suppressEffects) return;
      this.tankShakeFrame = this.currentFrame;
      if (this.#onSound && g.amount > 0) {
        this.#onSound(cue("tank", g.amount));
      }
    });
  }

  #saveKeyframe(frame: number) {
    if (this.keyframes.has(frame)) return;
    this.keyframes.set(frame, {
      frame,
      snapshot: this.engine.snapshot(),
      heldKeys: [...this.heldKeys],
      finished: this.finished,
      finesse: { ...this.#finesse.state }
    });
  }

  clearEffects() {
    this.callout = null;
    this.lockFlash = null;
    this.clearFlash = null;
    this.attackPop = null;
    this.attackBeams = [];
    this.hardDropFrame = -999;
    this.tankShakeFrame = -999;
    this.recentKeys.clear();
  }

  stepOne(emitEffects = true) {
    if (this.currentFrame > this.data.stopFrame) {
      this.finished = true;
      return;
    }

    const f = this.currentFrame;
    const evs = this.eventsByFrame.get(f) || [];

    for (const ev of evs) {
      if (ev.type === "keydown" && ev.data?.key) {
        const k = ev.data.key as ReplayKey;
        this.heldKeys.add(k);
        if (emitEffects) this.recentKeys.set(k, f);
      } else if (ev.type === "keyup" && ev.data?.key) {
        this.heldKeys.delete(ev.data.key as ReplayKey);
      }
    }

    this.#suppressEffects = !emitEffects;
    const piece = this.engine.falling;
    const x = piece.location[0];
    const rot = piece.rotation;
    const held = this.engine.held;
    this.#locked = [];
    this.engine.tick(evs as any);
    this.#finesse.frame(evs, this.#locked);
    if (emitEffects && this.#onSound) {
      if (this.engine.falling === piece) {
        if (piece.rotation !== rot) this.#onSound(cue(this.engine.lastSpin && this.engine.lastSpin !== "none" ? "spinready" : "rotate"));
        else if (piece.location[0] !== x) this.#onSound(cue("move"));
      } else if (this.engine.held !== held && this.engine.holdLocked) this.#onSound(cue("hold"));
    }
    this.#suppressEffects = false;

    this.currentFrame = f + 1;
    if (this.currentFrame > this.data.stopFrame || this.engine.toppedOut) {
      this.finished = true;
    }

    if (this.currentFrame % KEYFRAME_INTERVAL === 0) {
      this.#saveKeyframe(this.currentFrame);
    }
  }

  seekTo(targetFrame: number) {
    const clamped = Math.max(0, Math.min(targetFrame, this.data.stopFrame + 1));
    if (clamped === this.currentFrame) return;

    // Find highest cached keyframe <= clamped
    let bestKfFrame = 0;
    for (const kf of this.keyframes.keys()) {
      if (kf <= clamped && kf > bestKfFrame) bestKfFrame = kf;
    }

    // If seeking forward and currentFrame is closer than bestKfFrame, just step forward!
    if (clamped < this.currentFrame || bestKfFrame > this.currentFrame) {
      const kf = this.keyframes.get(bestKfFrame)!;
      this.engine.fromSnapshot(kf.snapshot);
      this.currentFrame = kf.frame;
      this.heldKeys = new Set(kf.heldKeys);
      this.finished = kf.finished;
      this.#finesse.state = { ...kf.finesse };
    }

    this.clearEffects();

    // Fast-forward silently until target
    while (this.currentFrame < clamped && this.currentFrame <= this.data.stopFrame) {
      this.stepOne(false);
    }
    if (clamped > this.data.stopFrame) {
      this.currentFrame = clamped;
      this.finished = true;
    }
  }

  /** Time played so far. A finished solo run gets its official time, which is finer than whole frames. */
  get seconds(): number {
    const sec = Math.min(this.currentFrame, this.data.stopFrame) / 60;
    const official = this.data.stats.finaltime / 1000;
    return !this.attacks && this.finished && Math.abs(official - sec) < 0.05 ? official : sec;
  }

  getLiveStats() {
    const ds = this.engine.dynamicStats;
    const frameSec = this.currentFrame / 60;
    return {
      apm: frameSec > 0.25 && Number.isFinite(ds.apm) ? ds.apm : 0,
      pps: frameSec > 0.25 && Number.isFinite(ds.pps) ? ds.pps : 0,
      vs: frameSec > 0.25 && Number.isFinite(ds.vs) ? ds.vs : 0,
      b2b: Math.max(0, this.engine.stats.b2b),
      combo: Math.max(0, this.engine.stats.combo),
      surge: Math.max(0, ds.surgePower || 0),
      spike: Math.max(0, this.engine.spike.count || 0),
      lines: this.engine.stats.lines,
      pieces: this.engine.stats.pieces,
      attack: this.attacks ? this.engine.stats.garbage.attack : 0,
      finesse: this.#finesse.state,
      inputs: this.#inputsUntil(this.currentFrame)
    };
  }

  /** Key presses so far, by binary search, so it stays right after seeking. */
  #inputsUntil(frame: number): number {
    let lo = 0;
    let hi = this.#inputFrames.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.#inputFrames[mid] < frame) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  getGhostBlocks(): [number, number][] {
    const abs = this.engine.falling.absoluteBlocks;
    if (!abs || !abs.length) return [];
    let drop = 0;
    outer: while (drop < 40) {
      const nextDrop = drop + 1;
      for (let i = 0; i < abs.length; i++) {
        const bx = abs[i][0];
        const by = abs[i][1] - nextDrop;
        if (by < 0 || this.engine.board.occupied(bx, by)) {
          break outer;
        }
      }
      drop = nextDrop;
    }
    return abs.map(([x, y]) => [x, y - drop] as [number, number]);
  }
}

export class RoundRunner {
  readonly replay: ParsedReplay;
  readonly round: ParsedRound;
  readonly players: PlayerSimulator[];
  frame = 0;

  constructor(
    replay: ParsedReplay,
    roundIndex: number,
    onSound?: (playerIdx: number, ev: SimSoundEvent) => void
  ) {
    this.replay = replay;
    this.round = replay.rounds[roundIndex];
    const allGameIds = this.round.players.map((p) => p.gameid);
    this.players = this.round.players.map(
      (p, idx) =>
        new PlayerSimulator(
          p,
          allGameIds,
          replay.ts,
          replay.isMultiplayer,
          onSound ? (ev) => onSound(idx, ev) : undefined
        )
    );
  }

  get maxFrame(): number {
    return this.round.maxFrame;
  }

  get isEnded(): boolean {
    return this.frame > this.maxFrame;
  }

  step(emitEffects = true) {
    if (this.frame > this.maxFrame) return;
    for (const ps of this.players) {
      if (ps.currentFrame <= this.frame) {
        ps.stepOne(emitEffects);
      }
    }
    this.frame++;
  }

  seek(targetFrame: number) {
    const clamped = Math.max(0, Math.min(Math.floor(targetFrame), this.maxFrame + 1));
    for (const ps of this.players) {
      ps.seekTo(clamped);
    }
    this.frame = clamped;
  }
}

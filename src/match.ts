import { me } from "./me";
import { numbersFor, type ParsedReplay, type PlayerNumbers } from "./replay";
import type { Match } from "./shape.mjs";

// One match or run as its overview shows it, whether it comes from TETR.IO's record of it or from the replay file.

export type Three = [apm: number, pps: number, vs: number];
export interface MatchPlayer {
  id: string;
  name: string;
  c: string;
  av?: number;
  wins: number;
  v: Three | null; // over the whole match
  league?: { was: number; tr: number; rank: string; place: number }; // before and after; 0 where there is none
}
export interface MatchRound {
  won: number; // 0 or 1, -1 for nobody
  sec: number;
  v: [Three | null, Three | null];
}
export interface MatchInfo {
  id: string; // of the replay, "" if there is none any more
  mode: string;
  t: string;
  who: MatchPlayer[]; // left and right; a solo run has one
  rounds: MatchRound[] | null; // null: not known (yet)
  solo: PlayerNumbers | null;
}

/** Who is shown left and right: the person whose phone this is comes first. */
export function slotsFor(r: ParsedReplay): [number, number] {
  if (r.players.length === 2 && r.players[1].username.toLowerCase() === me()) return [1, 0];
  return [0, Math.min(1, Math.max(0, r.players.length - 1))];
}

/** What the viewer can play itself. */
export const PLAYABLE = new Set(["league", "40l", "custom"]);

/** TETR.IO deletes replays after a few weeks, some already after days: a match opened from a copy may be one of those. */
export const stillThere = (ts: string, copy: boolean) => (Date.now() - Date.parse(ts)) / 864e5 < (copy ? 9 : 21);

export function fromReplay(r: ParsedReplay, slots: number[]): MatchInfo {
  const two = r.isMultiplayer && slots.length > 1;
  const who = slots.slice(0, two ? 2 : 1).map((i) => r.players[i]);
  const all = who.map((p) => numbersFor(r.rounds, p.id));
  return {
    id: r.id,
    mode: r.gamemode.toLowerCase(),
    t: r.ts,
    who: who.map((p, i) => ({ id: p.id, name: p.username, c: p.country, av: p.av, wins: p.wins, v: all[i] && [all[i]!.apm, all[i]!.pps, all[i]!.vs] })),
    rounds: two
      ? r.rounds.map((rd) => ({
          won: who.findIndex((p) => p.id === rd.winnerUserId),
          sec: rd.maxFrame / 60,
          v: who.map((p) => {
            const s = rd.players.find((q) => q.userId === p.id)?.summary;
            return s ? [s.apm, s.pps, s.vs] : null;
          }) as MatchRound["v"]
        }))
      : [],
    solo: two ? null : all[0]
  };
}

export function fromRecord(m: Match, who: { id: string; name: string; c: string; av?: number }): MatchInfo {
  const league = ([a, b]: [number, string, number, number?, number?][] = [] as any) => (b?.[0] ? { was: a[0], tr: b[0], rank: b[1], place: b[2] } : undefined);
  return {
    id: m.r,
    mode: "league",
    t: m.t,
    who: [
      { ...who, wins: m.me[0], v: [m.me[1], m.me[2], m.me[3]], league: league(m.x?.l[0]) },
      { id: m.oi ?? "", name: m.o, c: "", wins: m.op[0], v: [m.op[1], m.op[2], m.op[3]], league: league(m.x?.l[1]) }
    ],
    rounds: m.x?.rs.length ? m.x.rs.map(([won, ms, a, p, v, a2, p2, v2]) => ({ won, sec: ms / 1000, v: [[a, p, v], [a2, p2, v2]] })) : null,
    solo: null
  };
}

/** The target is the winner's final count; a tied (cut-off) set does not reveal it. */
export function firstTo(m: MatchInfo): number {
  const wins = m.who.map((p) => p.wins).sort((a, b) => b - a);
  return wins.length > 1 && wins[0] > wins[1] ? wins[0] : 0;
}

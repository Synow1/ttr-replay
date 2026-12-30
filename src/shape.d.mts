export interface Run {
  r: string; // replay id, "" once TETR.IO has deleted it
  t: string;
  v: number; // ms, points or metres
  p: number; // PPS
  k: number; // key presses per piece
  f: number; // % perfect finesse
  ff?: number; // finesse faults; missing in what was kept before
  n?: number; // pieces (40L)
  l?: number; // lines (blitz)
  q?: number;
  ts?: number;
  fl?: number; // floor (quick play and below)
  a?: number;
  vs?: number;
  ko?: number;
  b?: number;
  sp?: number;
  d?: number;
  m?: string[];
  x?: number[];
}
export interface Mode {
  rank: number;
  local: number;
  cur: Run | null;
  best?: Run & { rank: number };
}
export type News = [type: string, ts: string, data: any];
export type Side = [wins: number, apm: number, pps: number, vs: number];
export interface Match {
  r: string;
  t: string;
  o: string;
  me: Side;
  op: Side;
  tr: (number | null)[] | null; // before and after; null while there was none
  ot?: [tr: number, rank: string] | null; // the opponent's before the match, from SHAPE 2
  res: string;
  oi?: string; // the opponent's id; this and the rest are missing in what was collected before
  x?: {
    l: [tr: number, rank: string, place: number, glicko?: number, rd?: number][][]; // of each of the two: before and after
    rs: number[][]; // [who won: 0 me, 1 the other, -1 nobody; ms; my APM, PPS, VS; the other's]
  };
}
export interface Profile {
  at: string;
  id: string;
  u: string;
  c: string;
  role: string;
  ts: string;
  xp: number;
  lv: number;
  gp: number;
  gw: number;
  gt: number;
  sup: number;
  av: number;
  bn: number;
  bio: string;
  title: { type: string; detail?: string; header?: string; footer?: string } | null;
  badges: { id: string; label: string; ts: string }[];
  old: string[];
  friends: number;
  ar: number;
  arc: Record<string, number>;
  league: {
    tr: number; r: string; br: string; a: number | null; p: number | null; vs: number | null; gx: number; gl: number; rd: number;
    gp: number; gw: number; s: number; sl: number; dc: boolean; pr: string; up: string; upAt: number; down: string; downAt: number;
    /** The last seven are missing in what was collected before. */
    past: [season: string, placement: number, rank: string, tr: number, apm: number, pps: number, vs: number,
      gp?: number, gw?: number, gl?: number, rd?: number, gx?: number, best?: string, name?: string][];
  };
  modes: Partial<Record<"40l" | "blitz" | "zenith" | "zenithex", Mode>>;
  zen: { level: number; score: number } | null;
  ach: [k: number, v: number, a: number | null, pos: number, total: number, rank: number][];
  flow: [day: number, tr: number][];
  pbs: [day: number, ms: number][];
  runs?: [time: number, ms: number][]; // every 40L run, oldest first, the last 1000; from SHAPE 2
  recent: Match[];
  news: News[];
}
export const SHAPE: number;
export function n(v: number | null | undefined, d?: number): number;
export function level(xp: number): number;
export function newsItem(e: any): News;
export function run(e: any, mode: string): Run;
export function matches(list: any, id: string): Match[];
export function shapeProfile(raw: { u: any; s: any; flow: any; score: any; recent: any; news: any }, at: string): Profile;
export function kday(ms: number): number;
/** How a day ended: the place after its last league match, 0 for none, and the numbers of then (the play ones over ten matches). */
export type DayRow = [place: number, glicko: number, rd: number, apm: number, pps: number, vs: number];
export function recentDays(recent: Match[], at: Map<number, DayRow>): void;
export function fillDays(
  id: string, days: number[], count: number, at: Map<number, DayRow>, ask: (path: string) => Promise<any>, step: () => boolean | Promise<boolean>
): Promise<void>;

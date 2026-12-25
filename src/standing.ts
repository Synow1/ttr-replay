import { loadField } from "./channel/data";
import { estimatedPlace, fetchLiveUserViaProxy, getChProxyUrl, loadDirectory, type DirectoryPlayer } from "./directory";
import { BUNDLED } from "./presets";

/** Where a player stands in TETRA LEAGUE now; replay files do not say what it was at the time. */
export interface Standing {
  tr: number; // 0 while there is none yet
  rank: string;
  place: string; // "#12", "≈12" without an official place, or ""
  games?: number; // of this season, where it is known
  apm: number;
  pps: number;
  vs: number;
}

const fromList = (p: DirectoryPlayer, all: DirectoryPlayer[]): Standing => {
  const guess = p.s > 0 ? 0 : estimatedPlace(all, p);
  return { tr: Math.max(0, p.tr), rank: p.r, games: p.gp, apm: p.apm, pps: p.pps, vs: p.vs, place: p.s > 0 ? `#${p.s.toLocaleString()}` : guess ? `≈${guess}` : "" };
};

const known = new Map<string, Promise<Standing | null>>();

/** The list inside the page first, then the whole ladder, then a live look where that is possible. */
export function standingOf(id: string, name: string): Promise<Standing | null> {
  let hit = known.get(id);
  if (!hit) known.set(id, (hit = find(id, name).catch(() => null)));
  return hit;
}

async function find(id: string, name: string): Promise<Standing | null> {
  const list = (await loadDirectory().catch(() => null))?.players ?? [];
  const p = list.find((q) => q.id === id);
  if (p && p.tr > 0) return fromList(p, list);
  if (BUNDLED) return null;
  const f = await loadField().catch(() => null);
  const row = f?.row.get(name);
  if (f && row !== undefined) return { tr: f.tr[row], rank: f.r[row], games: f.gp[row], apm: f.a[row], pps: f.p[row], vs: f.vs[row], place: `${f.r[row] === "z" ? "≈" : "#"}${f.place[row].toLocaleString()}` };
  if (!getChProxyUrl()) return null;
  const now = await fetchLiveUserViaProxy(name);
  return now.tr > 0 || now.pps > 0 ? fromList(now, []) : null; // no TR before ten games, but how they play is there
}

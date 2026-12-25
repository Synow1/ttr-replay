import { loadField } from "./channel/data";
import { estimatedPlace, fetchLiveUserViaProxy, getChProxyUrl, type DirectoryPlayer } from "./directory";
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

let list: () => Promise<DirectoryPlayer[]> = async () => [];
/** The viewer has a list of the best inside its page; the site's pages do without. */
export const lookFirstIn = (l: typeof list) => void (list = l);

const known = new Map<string, Promise<Standing | null>>();

/** The list inside the page first, then the whole ladder, then a live look where that is possible. */
export function standingOf(id: string, name: string): Promise<Standing | null> {
  let hit = known.get(id);
  if (!hit) known.set(id, (hit = find(id, name).catch(() => null)));
  return hit;
}

async function find(id: string, name: string): Promise<Standing | null> {
  const near = await list().catch(() => []);
  const p = near.find((q) => q.id === id);
  if (p && p.tr > 0) {
    const s = fromList(p, near);
    if (s.place || p.r === "z" || BUNDLED) return s;
    // Ranked but outside the list's top hundred: the ladder knows the place. The introduction waits 0.9 s at most
    const f = await Promise.race([loadField().catch(() => null), new Promise<null>((ok) => setTimeout(() => ok(null), 700))]);
    const row = f?.row.get(p.u);
    if (!f) known.delete(id); // asked again the next time
    return f && row !== undefined && f.r[row] !== "z" ? { ...s, place: `#${f.place[row].toLocaleString()}` } : s;
  }
  if (BUNDLED) return null;
  const f = await loadField().catch(() => null);
  const row = f?.row.get(name);
  if (f && row !== undefined) return { tr: f.tr[row], rank: f.r[row], games: f.gp[row], apm: f.a[row], pps: f.p[row], vs: f.vs[row], place: `${f.r[row] === "z" ? "≈" : "#"}${f.place[row].toLocaleString()}` };
  if (!getChProxyUrl()) return null;
  const now = await fetchLiveUserViaProxy(name);
  return now.tr > 0 || now.pps > 0 ? fromList(now, []) : null; // no TR before ten games, but how they play is there
}

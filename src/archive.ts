import { gunzipSync, strFromU8 } from "fflate";
import { BUNDLED } from "./presets";

// Replays kept in this site's own archive/ folder (scripts/archive.mjs), so they outlive TETR.IO's expiry.

export interface ArchivedReplay {
  id: string;
  p: string; // whose record it is
  m: string; // league, 40l, blitz, zenith, zenithex
  ts: string;
  opp?: string;
  w?: number;
  l?: number;
  apm?: number;
  pps?: number;
  vs?: number;
  sec?: number;
  score?: number;
  alt?: number;
}

interface ArchiveIndex {
  players: Record<string, string>;
  replays: ArchivedReplay[];
}

let index: Promise<ArchiveIndex | null> | null = null;

export function loadArchive(): Promise<ArchiveIndex | null> {
  if (BUNDLED || !location.protocol.startsWith("http")) return Promise.resolve(null);
  // The page asked for it before its script was even there (index.html); after a failure it is asked again
  const early: Promise<Response> | undefined = (window as any).ttrArchive;
  delete (window as any).ttrArchive;
  index ??= (early ?? fetch("archive/index.json", { cache: "no-cache" }))
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((all) => all ?? (index = null));
  return index;
}

/** The replay file's text, or null when it is not in the archive. */
export async function archivedReplayText(id: string): Promise<string | null> {
  const all = await loadArchive();
  if (!all?.replays.some((r) => r.id === id)) return null;
  const r = await fetch(`archive/${id}.json.gz`).catch(() => null);
  if (!r?.ok) return null;
  const bytes = new Uint8Array(await r.arrayBuffer());
  // Some servers unpack .gz on the way
  return strFromU8(bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes);
}

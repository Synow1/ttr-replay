// Where touches come from: the app itself, or the files someone sent from it, kept on this device.
import { APP } from "./app";
import { loadLocal, saveLocal } from "./localstore";
import type { ParsedReplay } from "./replay";
import { fitTouches, readTouches, type TouchMatch } from "./touch";

const KEPT = "touches";
const MOST = 6; // files

/** Keeps a file with touches; the newest first. */
export async function keepTouches(text: string) {
  const had = (await loadLocal<string[]>(KEPT).catch(() => undefined)) ?? [];
  await saveLocal(KEPT, [text, ...had.filter((t) => t !== text)].slice(0, MOST)).catch(() => {});
}

/** The fingers that played this replay, if they are known here. `own`: a file just opened, which may say another time of day. */
export async function touchesFor(r: ParsedReplay, own = ""): Promise<TouchMatch | null> {
  const ended = Date.parse(r.ts);
  const sources: (() => string | Promise<string>)[] = [];
  if (own) sources.push(() => own);
  else {
    if (APP?.touches && ended) sources.push(() => APP!.touches!(ended - 3 * 3600e3, ended + 15 * 60e3));
    const files = (await loadLocal<string[]>(KEPT).catch(() => undefined)) ?? [];
    for (const f of files) sources.push(() => f);
  }
  for (const s of sources) {
    const rec = readTouches(await s());
    const m = rec && (fitTouches(r, rec) ?? (own ? fitTouches(r, rec, false) : null));
    if (m) return m;
  }
  return null;
}

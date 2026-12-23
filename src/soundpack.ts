import { unzipSync } from "fflate";
import type { SimSoundEvent } from "./engine";

// Sound files the person picks on their own device (a TETR.IO PLUS style .zip, or loose files with the
// same names). They stay in this browser's IndexedDB and are never uploaded.

export type SoundPack = Record<string, ArrayBuffer>;

/** Files one cue plays together; for each entry the first name found in the pack wins. */
export function fileNamesFor(ev: SimSoundEvent): string[][] {
  switch (ev.type) {
    case "move": return [["move"]];
    case "rotate": return [["rotate"]];
    case "spinready": return [["spin", "rotate"]];
    case "hold": return [["hold"]];
    case "harddrop": return [["harddrop"]];
    case "lock": return [["floor"]];
    case "danger": return [["damage_alert", "hyperalert"]];
    case "ko": return [["topout", "death"]];
    case "finish": return [["finish"]];
    case "tank": return [ev.amount >= 6 ? ["damage_large", "damage_medium"] : ev.amount >= 3 ? ["damage_medium", "damage_small"] : ["damage_small"]];
  }
  const out: string[][] = [];
  if (ev.type === "pc") out.push(["allclear"]);
  if (ev.lines >= 4) out.push(["clearquad", "clearline"]);
  else if (ev.type === "spin") out.push(ev.lines ? ["clearspin", "clearline"] : ["spinend"]);
  else if (ev.type !== "pc") out.push(ev.b2b > 0 ? ["clearbtb", "clearline"] : ["clearline"]);
  if (ev.combo > 0) {
    const n = Math.min(ev.combo, 16);
    out.push(ev.b2b > 0 ? [`combo_${n}_power`, `combo_${n}`] : [`combo_${n}`]);
  }
  if (ev.surge) out.push(["btb_break", "garbage_out_large"]);
  return out;
}

const USED = new Set(
  ("move rotate spin spinend hold harddrop floor damage_alert hyperalert topout death finish damage_large damage_medium " +
    "damage_small allclear clearquad clearline clearspin clearbtb btb_break garbage_out_large").split(" ")
);
for (let i = 1; i <= 16; i++) USED.add(`combo_${i}`).add(`combo_${i}_power`);

const AUDIO = /\.(ogg|mp3|wav|m4a|aac|opus|flac|webm)$/i;
const nameOf = (path: string) => path.split("/").pop()!.replace(AUDIO, "").toLowerCase();
const usable = (path: string) => AUDIO.test(path) && !path.startsWith("__MACOSX") && USED.has(nameOf(path));

const MAX_FILE = 8e6;
const MAX_TOTAL = 60e6;

export async function readPackFiles(files: File[]): Promise<SoundPack> {
  const pack: SoundPack = {};
  let total = 0;
  const add = (path: string, data: ArrayBuffer) => {
    pack[nameOf(path)] = data;
  };
  for (const f of files) {
    if (/\.zip$/i.test(f.name) || f.type.includes("zip")) {
      const found = unzipSync(new Uint8Array(await f.arrayBuffer()), {
        filter: (e) => usable(e.name) && e.originalSize <= MAX_FILE && (total += e.originalSize) <= MAX_TOTAL
      });
      for (const [path, data] of Object.entries(found)) add(path, data.slice().buffer as ArrayBuffer);
    } else if (usable(f.name) && f.size <= MAX_FILE) add(f.name, await f.arrayBuffer());
  }
  return pack;
}

const KEY = "pack";

function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("ttr_viewer_sounds", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("s");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("s", mode);
      const req = run(tx.objectStore("s"));
      tx.oncomplete = () => (db.close(), resolve(req.result));
      tx.onerror = tx.onabort = () => (db.close(), reject(tx.error));
    };
  });
}

/** Sounds shipped with a private bundled copy (build.mjs --bundle with a sounds folder); null on the public site. */
export async function loadBundledPack(): Promise<SoundPack | null> {
  if (!(window as any).__TTR_SOUNDS__) return null;
  const r = await fetch("s.json").catch(() => null);
  if (!r?.ok) return null;
  const pack: SoundPack = {};
  for (const [name, b64] of Object.entries((await r.json()) as Record<string, string>)) {
    pack[name] = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer as ArrayBuffer;
  }
  return pack;
}

export const loadSavedPack = (): Promise<SoundPack | undefined> => store("readonly", (s) => s.get(KEY));
export const savePack = (pack: SoundPack | null) =>
  store("readwrite", (s) => (pack ? s.put(pack, KEY) : s.delete(KEY)) as IDBRequest<unknown>);

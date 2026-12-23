import { strFromU8, unzipSync } from "fflate";
import { loadLocal, saveLocal } from "./localstore";

// Block skins the person loads from their own device, in the image layouts TETR.IO, TETR.IO PLUS and
// Jstris use. Texture layout facts are from TETR.IO PLUS's skin splicer (MIT, UniQMG).
//
// Edge bits as the engine stores them: 1 = no neighbour of the same piece on that side.
export const EDGE = { TOP: 8, RIGHT: 4, BOTTOM: 2, LEFT: 1, CORNER: 16 } as const;

type Layout = "strip12" | "strip9" | "jstrisConnected" | "grid" | "connected" | "ghost" | "ghostConnected";
const GHOST_ONLY = new Set<Layout>(["ghost", "ghostConnected"]);

interface Sheet {
  layout: Layout;
  img: HTMLCanvasElement;
}

interface SkinFile {
  name: string;
  blob: Blob;
}

const STRIP12 = ["z", "l", "o", "s", "i", "j", "t", "ghost", "hold", "gb"];
const STRIP9 = ["gb", "ghost", "z", "l", "o", "s", "i", "j", "t"];
const GRID = ["z", "l", "o", "s", "i", "j", "t", "hold", "gb"];
// Top-left of each block's 4x6 tile set, in units of 1/32 of the sheet (garbage has only the first 4x4)
const CONNECTED: Record<string, [number, number]> = {
  z: [0, 0], l: [6, 0], o: [12, 0], s: [18, 0], i: [0, 9], j: [6, 9], t: [12, 9], hold: [18, 9], gb: [24, 0]
};
// [column, row] in a tile set by which sides touch the same piece: 1 = joined, 16 = the inside corner is empty
const TILE: Record<number, [number, number]> = {
  0b00010: [0, 0], 0b00110: [1, 0], 0b00111: [2, 0], 0b00011: [3, 0],
  0b01010: [0, 1], 0b01110: [1, 1], 0b01111: [2, 1], 0b01011: [3, 1],
  0b01000: [0, 2], 0b01100: [1, 2], 0b01101: [2, 2], 0b01001: [3, 2],
  0b00000: [0, 3], 0b00100: [1, 3], 0b00101: [2, 3], 0b00001: [3, 3],
  0b10110: [0, 4], 0b10011: [1, 4], 0b11101: [2, 4], 0b11110: [3, 4],
  0b11100: [0, 5], 0b11001: [1, 5], 0b10111: [2, 5], 0b11011: [3, 5]
};
// Jstris: one column per block, a tile for each set of joined sides
const JSTRIS_TILE: Record<number, number> = {
  0b0000: 0, 0b1000: 1, 0b0010: 2, 0b1010: 3, 0b0001: 4, 0b1001: 5, 0b0011: 6, 0b1011: 7,
  0b0100: 8, 0b1100: 9, 0b0110: 10, 0b1110: 11, 0b0101: 12, 0b1101: 13, 0b0111: 14, 0b1111: 15
};
// Inside-corner overlays: [row, sides that must be joined]
const JSTRIS_CORNERS: [number, number][] = [[16, 0b1100], [17, 0b0110], [18, 0b0011], [19, 0b1001]];

export class CustomSkin {
  readonly #minos: Sheet | null;
  readonly #ghost: Sheet | null;
  readonly #tiles = new Map<string, HTMLCanvasElement>();

  constructor(sheets: Sheet[]) {
    const pick = (list: Sheet[]) => list.find((s) => /onnected/.test(s.layout)) || list[0] || null;
    this.#minos = pick(sheets.filter((s) => !GHOST_ONLY.has(s.layout)));
    this.#ghost = pick(sheets.filter((s) => GHOST_ONLY.has(s.layout)));
    if (!this.#ghost && this.#minos && ["strip12", "strip9", "jstrisConnected"].includes(this.#minos.layout)) this.#ghost = this.#minos;
  }

  get hasMinos() {
    return this.#minos !== null;
  }

  /** One block (or null when this skin has no picture for it), scaled to `px` device pixels. */
  mino(mino: string, edges: number, px: number): HTMLCanvasElement | null {
    return this.#minos && this.#tile(this.#minos, mino, edges, px, null);
  }

  /** Official ghost pictures are white and take the piece's color. */
  ghost(edges: number, px: number, color: string): HTMLCanvasElement | null {
    return this.#ghost && this.#tile(this.#ghost, "ghost", edges, px, GHOST_ONLY.has(this.#ghost.layout) ? color : null);
  }

  #tile(sheet: Sheet, block: string, edges: number, px: number, tint: string | null): HTMLCanvasElement | null {
    const key = `${sheet.layout}|${block}|${edges}|${px}|${tint}`;
    const hit = this.#tiles.get(key);
    if (hit) return hit;
    const parts = regions(sheet, block, edges);
    if (!parts) return null;
    const cv = document.createElement("canvas");
    cv.width = cv.height = px;
    const g = cv.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    // Enlarged pixel art stays sharp
    g.imageSmoothingEnabled = parts[0][2] > px * 0.75 || parts[0][2] > 40;
    for (const [x, y, s] of parts) g.drawImage(sheet.img, x, y, s, s, 0, 0, px, px);
    if (tint) {
      g.globalCompositeOperation = "source-atop";
      g.globalAlpha = 0.65;
      g.fillStyle = tint;
      g.fillRect(0, 0, px, px);
    }
    this.#tiles.set(key, cv);
    return cv;
  }
}

/** Source squares [x, y, size] to stack for one block. */
function regions({ layout, img }: Sheet, block: string, edges: number): [number, number, number][] | null {
  const w = img.width;
  const joined = (edges & EDGE.CORNER) | (~edges & 15);
  const u = w / 32;
  switch (layout) {
    case "strip12":
    case "strip9": {
      const names = layout === "strip12" ? STRIP12 : STRIP9;
      const i = names.indexOf(layout === "strip9" && block === "hold" ? "gb" : block);
      return i < 0 ? null : [[(i * w) / (names === STRIP12 ? 12 : 9), 0, img.height]];
    }
    case "grid": {
      const i = GRID.indexOf(block);
      return i < 0 ? null : [[(i % 5) * 6 * u, Math.floor(i / 5) * 6 * u, 6 * u]];
    }
    case "ghost":
      return [[0, 0, (3 / 8) * w]];
    case "connected":
    case "ghostConnected": {
      const at = layout === "connected" ? CONNECTED[block] : ([0, 0] as [number, number]);
      if (!at) return null;
      const t = TILE[block === "gb" ? joined & 15 : joined] || TILE[joined & 15];
      const s = layout === "connected" ? 1.5 * u : 3 * u;
      return [[at[0] * u + t[0] * s, at[1] * u + t[1] * s, s]];
    }
    case "jstrisConnected": {
      const i = STRIP9.indexOf(block === "hold" ? "gb" : block);
      if (i < 0) return null;
      const s = w / 9;
      const out: [number, number, number][] = [[i * s, JSTRIS_TILE[joined & 15] * s, s]];
      const sides = joined & 15;
      if (block !== "gb" && joined & EDGE.CORNER) {
        for (const [row, need] of JSTRIS_CORNERS) if ((sides & need) === need) out.push([i * s, row * s, s]);
      }
      return out;
    }
  }
}

function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => (URL.revokeObjectURL(url), resolve(img));
    img.onerror = () => (URL.revokeObjectURL(url), reject(new Error("not an image")));
    img.src = url;
  });
}

async function readSheet(f: SkinFile): Promise<Sheet | null> {
  let img: HTMLImageElement;
  try {
    img = await loadImage(f.blob);
  } catch {
    return null;
  }
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h || w > 8192 || h > 8192) return null;
  const up = f.blob.type.includes("svg") ? Math.max(1, Math.round(192 / h)) : 1;
  const cv = document.createElement("canvas");
  cv.width = w * up;
  cv.height = h * up;
  cv.getContext("2d")!.drawImage(img, 0, 0, cv.width, cv.height);
  const layout = guessLayout(cv, f.name);
  return layout && { layout, img: cv };
}

function guessLayout(cv: HTMLCanvasElement, name: string): Layout | null {
  const ratio = cv.width / cv.height;
  if (Math.abs(ratio - 12.4) < 0.06) return "strip12";
  if (Math.abs(ratio - 9) < 0.06) return "strip9";
  if (Math.abs(ratio - 0.45) < 0.01) return "jstrisConnected";
  if (Math.abs(ratio - 1) > 0.01) return null;
  // Names the official templates use
  const named = /_(un)?connected_(minos|ghost)/.exec(name);
  if (named) return named[2] === "minos" ? (named[1] ? "grid" : "connected") : named[1] ? "ghost" : "ghostConnected";
  // Otherwise by which parts of the sheet are painted (templates may leave thin guide lines elsewhere)
  const g = cv.getContext("2d")!;
  const painted = (x0: number, y0: number, x1: number, y1: number) => {
    const u = cv.width / 32;
    const d = g.getImageData(x0 * u, y0 * u, Math.max(1, (x1 - x0) * u), Math.max(1, (y1 - y0) * u)).data;
    let sum = 0;
    for (let i = 3; i < d.length; i += 4) sum += d[i];
    return sum / (d.length / 4) / 255 > 0.06;
  };
  if (painted(1, 25, 31, 31)) {
    // No transparency to go by, so by the usual sizes
    return cv.width <= 128 ? "ghost" : cv.width <= 256 ? "grid" : cv.width === 512 ? "ghostConnected" : "connected";
  }
  if (!painted(1, 1, 5, 5)) return null;
  const connected = painted(1, 13, 11, 17);
  return painted(25, 1, 29, 11) ? (connected ? "connected" : "grid") : connected ? "ghostConnected" : "ghost";
}

const TYPES: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml"
};
const extOf = (name: string) => name.split(".").pop()!.toLowerCase();
const MAX_FILE = 25e6;

function fromBytes(name: string, bytes: Uint8Array, depth: number): SkinFile[] {
  const ext = extOf(name);
  if (ext === "zip" && depth < 2) {
    const inside = unzipSync(bytes, {
      filter: (e) => !e.name.startsWith("__MACOSX") && e.originalSize <= MAX_FILE && (extOf(e.name) in TYPES || ["zip", "tpse"].includes(extOf(e.name)))
    });
    return Object.entries(inside)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(0, 40)
      .flatMap(([n, data]) => fromBytes(n, data, depth + 1));
  }
  if (ext === "tpse") {
    // TETR.IO PLUS settings export: the pictures are data URLs
    const j = JSON.parse(strFromU8(bytes));
    return ["skin", "ghost"].flatMap((k) => {
      const m = /^data:(image\/[\w+.-]+);base64,(.+)$/.exec(typeof j[k] === "string" ? j[k] : "");
      return m ? [{ name: k, blob: new Blob([Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0))], { type: m[1] }) }] : [];
    });
  }
  return ext in TYPES ? [{ name, blob: new Blob([bytes.slice()], { type: TYPES[ext] }) }] : [];
}

async function build(files: SkinFile[]): Promise<{ skin: CustomSkin; used: SkinFile[] } | null> {
  const sheets: Sheet[] = [];
  const used: SkinFile[] = [];
  const seen = new Set<Layout>();
  for (const f of files) {
    const s = await readSheet(f);
    if (!s || seen.has(s.layout)) continue; // animated packs: the first frame is enough
    seen.add(s.layout);
    sheets.push(s);
    used.push(f);
  }
  return sheets.length ? { skin: new CustomSkin(sheets), used } : null;
}

const KEY = "skin";

/** Reads the picked files; null when none is a known skin picture. `saved` is false if the browser refused to keep it. */
export async function importSkin(files: File[]): Promise<{ skin: CustomSkin; saved: boolean } | null> {
  const found: SkinFile[] = [];
  for (const f of files) {
    if (f.size > MAX_FILE * 2) continue;
    try {
      const ext = extOf(f.name) in TYPES || /\.(zip|tpse)$/i.test(f.name) ? "" : f.type.includes("zip") ? ".zip" : f.type.startsWith("image/") ? ".png" : "";
      found.push(...fromBytes(f.name + ext, new Uint8Array(await f.arrayBuffer()), 0));
    } catch {
      // damaged archive: try the other files
    }
  }
  const res = await build(found);
  if (!res) return null;
  const saved = await saveLocal(KEY, res.used).then(() => true, () => false);
  return { skin: res.skin, saved };
}

export async function loadSavedSkin(): Promise<CustomSkin | null> {
  const files = await loadLocal<SkinFile[]>(KEY).catch(() => undefined);
  return files ? (await build(files))?.skin ?? null : null;
}

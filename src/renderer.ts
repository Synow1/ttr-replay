import type { Mino } from "@haelp/teto/engine";
import type { PlayerSimulator, ReplayKey } from "./engine";
import { clock, derived } from "./replay";
import { EDGE, type CustomSkin } from "./skin";

// full   = official replay layout: HOLD left, NEXT right, stats beside the well, name plate below
// compact = narrow portrait 2P: HOLD/NEXT folded into a strip above the well, stats below
export type BoardLayoutMode = "full" | "compact";
export type SkinStyle = "connected" | "flat" | "custom"; // "connected" = default beveled cells, "custom" = the loaded files

export interface RenderSettings {
  skin: SkinStyle;
  showGrid: boolean;
  ghostOpacity: number; // 0 .. 0.6
  showKeys: boolean;
  showStats: boolean;
  moreStats: boolean; // APP and DS/S as well
  showMarkers: boolean; // big moments on the time bar
  boardBounce: boolean;
  showAttackBeams: boolean;
  showOverview: boolean; // the match overview before playing
  showIntro: boolean; // the players come in before the first round
  autoNext: boolean; // the next round follows by itself
  showTouch: boolean; // the fingers, where the touches of a match are known
  speed: number; // 1 or 2: what a match starts at
}

export const DEFAULT_RENDER_SETTINGS: RenderSettings = {
  skin: "connected",
  showGrid: true,
  ghostOpacity: 0.3,
  showKeys: false,
  showStats: true,
  moreStats: true,
  showMarkers: true,
  boardBounce: true,
  showAttackBeams: true,
  showOverview: true,
  showIntro: true,
  autoNext: true,
  showTouch: true,
  speed: 1
};

export interface PlayerCanvasSlot {
  sim: PlayerSimulator;
  label: string;
  isWinnerOfRound: boolean;
  roundEnded: boolean;
  endMs: number; // ms since the round ended (clamped by caller); 0 while running
  matchOver: boolean; // last round of the match has ended
  isMultiplayer: boolean;
}

interface Insets {
  top: number;
  bottom: number;
}

interface SlotAnchor {
  boardX: number;
  boardTopY: number;
  boardH: number;
  railX: number;
  cell: number;
}

// Colors sampled from recorded replays of the official client
const MINO: Record<string, string> = {
  z: "#b42d41",
  l: "#b5653a",
  o: "#b8a741",
  s: "#8bc43b",
  i: "#46c58a",
  j: "#5742ab",
  t: "#a63da0",
  gb: "#4a4a4c",
  bomb: "#c07a2a"
};
const MINO_FLAT: Record<string, string> = {
  z: "#ea5264",
  l: "#f7892d",
  o: "#f7d43f",
  s: "#4fbb4a",
  i: "#49bfe0",
  j: "#1f6db8",
  t: "#93399f",
  gb: "#8c8e8b",
  bomb: "#c07a2a"
};

const WHITE = "#ffffff";
const DANGER = "#ff3b0f";
const YELLOW = "#f4f41e";
const VISIBLE = 20;
const RAIL = 0.66; // garbage rail width in cells

// [col,row] from the top-left of the spawn orientation
const SHAPES: Record<string, { w: number; h: number; cells: [number, number][] }> = {
  i: { w: 4, h: 1, cells: [[0, 0], [1, 0], [2, 0], [3, 0]] },
  o: { w: 2, h: 2, cells: [[0, 0], [1, 0], [0, 1], [1, 1]] },
  t: { w: 3, h: 2, cells: [[1, 0], [0, 1], [1, 1], [2, 1]] },
  s: { w: 3, h: 2, cells: [[1, 0], [2, 0], [0, 1], [1, 1]] },
  z: { w: 3, h: 2, cells: [[0, 0], [1, 0], [1, 1], [2, 1]] },
  j: { w: 3, h: 2, cells: [[0, 0], [0, 1], [1, 1], [2, 1]] },
  l: { w: 3, h: 2, cells: [[2, 0], [0, 1], [1, 1], [2, 1]] }
};


/** Edge bits (see skin.ts) of each cell of one piece; y grows upwards. */
function edgesOf(cells: readonly (readonly [number, number])[]): number[] {
  const has = new Set(cells.map(([x, y]) => `${x},${y}`));
  const at = (x: number, y: number) => has.has(`${x},${y}`);
  return cells.map(([x, y]) => {
    const t = at(x, y + 1), r = at(x + 1, y), b = at(x, y - 1), l = at(x - 1, y);
    let e = (t ? 0 : EDGE.TOP) | (r ? 0 : EDGE.RIGHT) | (b ? 0 : EDGE.BOTTOM) | (l ? 0 : EDGE.LEFT);
    // Set when every inside corner between two joined sides is empty (not for straight runs or the O piece)
    const corners = [t && r && at(x + 1, y + 1), r && b && at(x + 1, y - 1), b && l && at(x - 1, y - 1), l && t && at(x - 1, y + 1)];
    if (((t && r) || (r && b) || (b && l) || (l && t)) && !corners.some(Boolean)) e |= EDGE.CORNER;
    return e;
  });
}

const FONT = '"Gidole", "DIN Alternate", "Bahnschrift", "Pretendard", "Apple SD Gothic Neo", sans-serif';

function mix(a: string, b: string, t: number): string {
  const p = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  const c = [1, 3, 5].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

/** What the game itself shows beside the board; replays carry it in their options. */
interface Hud {
  left: string[]; // from the bottom up
  right: string;
  progress: boolean;
  lineGoal: number; // 40 for 40 LINES, 0 = no goal
  pro: boolean; // lines to go, large behind the stack
  name: boolean;
}

function hudOf(s: PlayerCanvasSlot): Hud {
  const o = s.sim.data.options;
  const left = [1, 2, 3, 4].map((i) => o[`slot_counter${i}`]).filter(Boolean);
  const lines = (o.objective?.type ?? o.objective_type) === "lines";
  return {
    left: left.length ? left : s.isMultiplayer ? ["stopwatch", "attack", "pieces"] : ["stopwatch", "lines", "pieces", "keys"],
    right: o.slot_counter5 ?? (s.isMultiplayer ? "vs" : "finesse"),
    progress: o.slot_bar2 === "progress" || !!o.display_progress,
    lineGoal: lines ? Number(o.objective?.count ?? o.objective_count) || 0 : 0,
    pro: !!o.pro,
    name: s.isMultiplayer || !!o.display_username
  };
}

// The back-to-back badge changes at these streaks: star size in cells, star and text color, number color
const CHARGE: [number, number, string, string][] = [
  [24, 4.2, "#ff5a00", "#0a0a0a"],
  [12, 2.2, "#f7f700", "#0a0a0a"],
  [8, 1.75, "#00f000", "#0a0a0a"],
  [4, 1.75, "#00e8b8", "#0a0a0a"]
];
const CHARGE_MAX: (typeof CHARGE)[number] = [67, 4.7, "#9a3cff", "#0a0a0a"];
const B2B = "B2B ×";
const STAR_GAP = 0.35; // between those letters and the star, in cells
const NAME = 2.3; // height of a spin and the clear below it, in cells

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

type SpriteKind = "normal" | "bright" | "dim";

export interface FrameRect {
  y: number;
  w: number;
  h: number;
}

interface TextOpts {
  align?: "left" | "center" | "right";
  spacing?: number; // px between glyphs
  weight?: number; // stroke width as a fraction of font size
  outline?: string;
}

export class BoardRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  /** Pictures for the "custom" skin; the default blocks are drawn until this is set. */
  customSkin: CustomSkin | null = null;
  #skin: SkinStyle = "connected";
  #w = 0;
  #h = 0;
  #dpr = 1;
  #insets: Insets = { top: 0, bottom: 0 };
  #sprites = new Map<string, HTMLCanvasElement>();
  #backdrop: HTMLCanvasElement | null = null;
  #userBg: HTMLImageElement | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("2D Canvas context unavailable");
    this.ctx = ctx;
  }

  /** The canvas covers the whole app; insets mark the strips hidden under the header and dock. */
  resize(cssWidth: number, cssHeight: number, insets: Insets) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = Math.max(1, Math.floor(cssWidth));
    const h = Math.max(1, Math.floor(cssHeight));
    this.#insets = insets;
    if (w === this.#w && h === this.#h && dpr === this.#dpr) return;
    this.#w = w;
    this.#h = h;
    this.#dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.#backdrop = null;
    this.#sprites.clear();
  }

  /** The part of the canvas that shows the match, without the strips under header and dock; in device pixels. */
  get frameRect(): FrameRect {
    const { top, bottom } = this.#insets;
    return { y: Math.round(top * this.#dpr), w: this.canvas.width, h: Math.round((this.#h - top - bottom) * this.#dpr) };
  }

  setBackground(img: HTMLImageElement | null) {
    this.#userBg = img;
    this.#backdrop = null;
  }

  render(slots: PlayerCanvasSlot[], layout: BoardLayoutMode, settings: RenderSettings, frame: number) {
    this.#skin = settings.skin;
    const ctx = this.ctx;
    const W = this.#w;
    const H = this.#h;
    if (W <= 1 || H <= 1) return;

    ctx.setTransform(this.#dpr, 0, 0, this.#dpr, 0, 0);
    ctx.globalAlpha = 1;
    if (!this.#backdrop) this.#backdrop = this.#buildBackdrop(W, H);
    ctx.drawImage(this.#backdrop, 0, 0, W, H);

    const n = slots.length;
    if (!n) return;

    const top = this.#insets.top + 4;
    const areaH = H - top - this.#insets.bottom - 4;
    const compact = layout === "compact";

    // One shared cell size, both boards packed around the center like the official client
    const cellsW = compact ? 10 + RAIL + 0.2 : 20.9;
    let gapCells = compact ? 0.55 : 0.9;
    const keys = settings.showKeys ? 1.5 : 0;
    // buffer 2.3 + well 20 + name plate 1.3 (+ strip and stats when compact)
    const cellsH = (compact ? 3.5 + 2.4 + VISIBLE + 1.3 + (settings.showStats ? 2.5 : 0) : 2.3 + VISIBLE + 1.3) + keys;
    const step = this.#dpr >= 2 ? 2 : 1;
    const raw = Math.min((W - 10) / (cellsW * n + gapCells * (n - 1)), areaH / cellsH, 34);
    const cell = Math.max(6, Math.floor(raw * step) / step);

    // Of the room left at the sides of a wide, low screen a little goes between the boards
    if (!compact && n === 2) gapCells = clamp((W - 10) / cell - 2 * cellsW - 8, gapCells, 2.2);

    const groupW = (cellsW * n + gapCells * (n - 1)) * cell;
    const slackY = Math.max(0, areaH - cellsH * cell);
    // The names of clears go under the boards when there is some room
    const words = compact && slackY > 4 * cell;
    const x0 = (W - groupW) / 2;
    const y0 = top + (compact ? Math.min(slackY * 0.35, cell * 2, words ? Math.max(0, slackY - 5.2 * cell) : Infinity) : slackY / 2);

    const anchors = slots.map((s, i) => {
      const x = Math.round(x0 + i * (cellsW + gapCells) * cell);
      ctx.save();
      this.#applyKnockout(s, x + (cellsW * cell) / 2, y0 + 12 * cell, cell);
      const a = compact
        ? this.#slotCompact(s, x, Math.round(y0), cell, settings, frame, words ? top + areaH : 0)
        : this.#slotFull(s, x, Math.round(y0), cell, settings, frame, i ? gapCells * cell : x - 4);
      ctx.restore();
      return a;
    });

    if (n === 2 && settings.showAttackBeams && !slots[0].roundEnded) {
      this.#drawBeams(slots[0], anchors[0], anchors[1], frame);
      this.#drawBeams(slots[1], anchors[1], anchors[0], frame);
    }

    const ended = slots[0].roundEnded && slots[0].isMultiplayer ? slots[0].endMs : 0;
    if (ended > 0 && ended < 1500) {
      const t = Math.min(1, ended / 180);
      ctx.save();
      ctx.globalAlpha = t * clamp((1500 - ended) / 250, 0, 1);
      this.#text("FINISH!", W / 2, top + areaH * 0.5, Math.min(areaH * 0.24, W * 0.2) * (1.5 - 0.5 * t), YELLOW, {
        align: "center",
        weight: 0.07,
        spacing: W * 0.004,
        outline: "rgba(0,0,0,0.35)"
      });
      ctx.restore();
    }
    const winner = slots.find((s) => s.matchOver && s.isWinnerOfRound && s.isMultiplayer);
    if (winner && winner.endMs > 1300) this.#drawWinner(winner.label, Math.min(1, (winner.endMs - 1300) / 260));
  }

  // ---------------------------------------------------------------- backdrop

  #buildBackdrop(W: number, H: number): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = Math.round(W * this.#dpr);
    c.height = Math.round(H * this.#dpr);
    const g = c.getContext("2d")!;
    g.scale(this.#dpr, this.#dpr);

    if (this.#userBg) {
      const im = this.#userBg;
      const k = Math.max(W / im.width, H / im.height);
      g.drawImage(im, (W - im.width * k) / 2, (H - im.height * k) / 2, im.width * k, im.height * k);
      g.fillStyle = "rgba(0,0,0,0.62)";
      g.fillRect(0, 0, W, H);
    } else {
      this.#paintCity(g, W, H);
    }

    // Same top/bottom falloff the client puts behind its header and transport
    const v = g.createLinearGradient(0, 0, 0, H);
    v.addColorStop(0, "rgba(0,0,0,0.8)");
    v.addColorStop(0.1, "rgba(0,0,0,0.1)");
    v.addColorStop(0.84, "rgba(0,0,0,0.1)");
    v.addColorStop(1, "rgba(0,0,0,0.85)");
    g.fillStyle = v;
    g.fillRect(0, 0, W, H);
    return c;
  }

  /** Procedural night skyline: original art, standing in for the client's photo backgrounds. */
  #paintCity(g: CanvasRenderingContext2D, W: number, H: number) {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#04090d");
    sky.addColorStop(0.55, "#0b171c");
    sky.addColorStop(0.8, "#1b1813");
    sky.addColorStop(1, "#120b05");
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);

    const unit = Math.max(W, H) / 52;
    const layers = [
      { base: 0.94, min: 0.32, max: 0.74, body: "#0d1c22", win: "104,176,186", lit: 0.16, a: 0.42 },
      { base: 1.0, min: 0.16, max: 0.46, body: "#100f0d", win: "232,150,64", lit: 0.3, a: 0.55 }
    ];
    for (const L of layers) {
      let x = -unit * rnd() * 2;
      while (x < W) {
        const bw = unit * (1.6 + rnd() * 2.8);
        const bh = H * (L.min + rnd() * (L.max - L.min));
        const by = H * L.base - bh;
        g.fillStyle = L.body;
        g.fillRect(x, by, bw, H - by);
        const s = unit * 0.36;
        for (let wy = by + s; wy < H; wy += s * 1.7) {
          for (let wx = x + s * 0.8; wx < x + bw - s * 0.8; wx += s * 1.25) {
            if (rnd() > L.lit) continue;
            g.fillStyle = `rgba(${L.win},${(L.a * (0.35 + rnd() * 0.65)).toFixed(2)})`;
            g.fillRect(wx, wy, s * 0.5, s * 0.7);
          }
        }
        x += bw + unit * rnd() * 0.5;
      }
      const haze = g.createLinearGradient(0, H * 0.4, 0, H);
      haze.addColorStop(0, "rgba(10,20,24,0)");
      haze.addColorStop(1, "rgba(120,66,18,0.10)");
      g.fillStyle = haze;
      g.fillRect(0, 0, W, H);
    }
  }

  // ---------------------------------------------------------------- slots

  /** Loser's board tips over and sinks, but stays readable so a paused final position is still useful. */
  #applyKnockout(s: PlayerCanvasSlot, cx: number, cy: number, cell: number) {
    if (!s.roundEnded || s.isWinnerOfRound || !s.isMultiplayer) return;
    const t = Math.min(1, s.endMs / 700);
    const e = t * t;
    this.ctx.translate(cx, cy + e * cell * 1.6);
    this.ctx.rotate(e * 0.07);
    this.ctx.translate(-cx, -cy);
    this.ctx.globalAlpha = 1 - e * 0.5;
  }

  isDanger(sim: PlayerSimulator): boolean {
    if (sim.engine.toppedOut) return true;
    const st = sim.engine.board.state;
    let h = 0;
    for (let r = Math.min(st.length, 24) - 1; r >= 0; r--) {
      if (st[r] && st[r].some(Boolean)) {
        h = r + 1;
        break;
      }
    }
    let pending = 0;
    for (const q of sim.engine.garbageQueue.queue || []) pending += q.amount;
    return h >= 16 || (h >= 8 && h + pending >= 19);
  }

  #bounce(sim: PlayerSimulator, cell: number, on: boolean, frame: number): number {
    if (!on) return 0;
    let dy = 0;
    const hd = frame - sim.hardDropFrame;
    if (hd >= 0 && hd < 6) dy += Math.sin((hd / 6) * Math.PI) * cell * 0.13;
    const tk = frame - sim.tankShakeFrame;
    if (tk >= 0 && tk < 8) dy -= Math.sin((tk / 8) * Math.PI) * cell * 0.2;
    return dy;
  }

  /** `free`: how far the texts left of the board may reach beyond it, to the screen's edge or the other board. */
  #slotFull(s: PlayerCanvasSlot, x: number, y: number, c: number, set: RenderSettings, frame: number, free: number): SlotAnchor {
    const danger = this.isDanger(s.sim);
    const col = danger ? DANGER : WHITE;
    const wing = 5.12 * c;
    const wellY = y + 2.3 * c + this.#bounce(s.sim, c, set.boardBounce, frame);
    const wellX = x + wing;
    const rail = RAIL * c;
    // Versus: garbage rail on the left. Solo: empty rail on the right, as in the client.
    const boardX = s.isMultiplayer ? wellX + rail : wellX;
    const railX = s.isMultiplayer ? wellX : wellX + 10 * c;
    const nextX = wellX + rail + 10 * c;

    this.#box("HOLD", x, wellY, wing, 3.95 * c, c, col, "left");
    this.#mini(s.sim.engine.held, x + wing / 2, wellY + 2.35 * c, c, s.sim.engine.holdLocked);
    this.#box("NEXT", nextX, wellY, wing, 15.85 * c, c, col, "right");
    for (let i = 0; i < 5; i++) {
      this.#mini(s.sim.engine.queue[i] ?? null, nextX + wing / 2, wellY + (2.35 + i * 3) * c, c);
    }

    this.#well(s, wellX, boardX, railX, wellY, c, set, frame, col);
    if (hudOf(s).name) this.#namePlate(s.label, boardX, wellY + 20.35 * c, 10 * c, c, danger ? DANGER : WHITE);

    const left = wellX - 0.32 * c;
    const room = left - x + free;
    this.#callout(s.sim, left, wellY + 4.6 * c, c, frame, "right", { room });
    if (set.showStats) this.#sideStats(s, left, room, nextX + 0.35 * c, wellY, c, col, set.moreStats);
    this.#boardNumbers(s.sim, boardX, wellY, c, frame);
    if (set.showKeys) this.#keys(s.sim, boardX, wellY + 21.75 * c, 10 * c, 1.2 * c, frame);
    return { boardX, boardTopY: wellY, boardH: 20 * c, railX, cell: c };
  }

  #slotCompact(
    s: PlayerCanvasSlot,
    x: number,
    y: number,
    c: number,
    set: RenderSettings,
    frame: number,
    wordsTo: number // the callouts go below the board, down to here; 0 = no room there
  ): SlotAnchor {
    const danger = this.isDanger(s.sim);
    const col = danger ? DANGER : WHITE;
    const rail = RAIL * c;
    const w = rail + 10 * c;
    const holdW = 3 * c;
    const stripH = 3.1 * c;

    this.#box("HOLD", x, y, holdW, stripH, c, col, "left");
    this.#mini(s.sim.engine.held, x + holdW / 2, y + 1.95 * c, c * 0.62, s.sim.engine.holdLocked);
    this.#box("NEXT", x + holdW, y, w - holdW, stripH, c, col, "right");
    const each = (w - holdW - 0.3 * c) / 4;
    for (let i = 0; i < 4; i++) {
      this.#mini(s.sim.engine.queue[i] ?? null, x + holdW + 0.15 * c + each * (i + 0.5), y + 1.95 * c, c * 0.46);
    }

    const wellY = y + 5.9 * c + this.#bounce(s.sim, c, set.boardBounce, frame);
    const boardX = x + rail;
    this.#well(s, x, boardX, x, wellY, c, set, frame, col);
    let cy = wellY + 20.35 * c;
    this.#namePlate(s.label, boardX, cy, 10 * c, c, danger ? DANGER : WHITE);
    cy += 1.25 * c;
    if (set.showKeys) {
      this.#keys(s.sim, x, cy, w, 1.2 * c, frame);
      cy += 1.5 * c;
    }
    if (set.showStats) {
      this.#rowStats(s, x, cy, w, c, col, set.moreStats);
      cy += 2.5 * c;
    }
    // Callouts sit under the board when the phone is tall enough; otherwise over the top rows.
    if (wordsTo) this.#callout(s.sim, x + w / 2, cy, c * 0.92, frame, "center", { high: wordsTo - cy });
    else this.#callout(s.sim, boardX + 5 * c, wellY + 2.3 * c, c * 0.92, frame, "center", { outlined: true });
    this.#boardNumbers(s.sim, boardX, wellY, c, frame);
    return { boardX, boardTopY: wellY, boardH: 20 * c, railX: x, cell: c };
  }

  // ---------------------------------------------------------------- chrome

  #box(title: string, x: number, y: number, w: number, h: number, c: number, col: string, cut: "left" | "right") {
    const ctx = this.ctx;
    const tab = 0.8 * c;
    const ch = 0.48 * c;
    const lw = Math.max(1.5, c * 0.09);
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + w, y);
      if (cut === "right") {
        ctx.lineTo(x + w, y + h - ch);
        ctx.lineTo(x + w - ch, y + h);
        ctx.lineTo(x, y + h);
      } else {
        ctx.lineTo(x + w, y + h);
        ctx.lineTo(x + ch, y + h);
        ctx.lineTo(x, y + h - ch);
      }
      ctx.closePath();
    };
    path();
    ctx.fillStyle = "rgba(0,0,0,0.86)";
    ctx.fill();
    ctx.lineWidth = lw;
    ctx.strokeStyle = col;
    ctx.stroke();
    ctx.fillStyle = col;
    ctx.fillRect(x - lw / 2, y - lw / 2, w + lw, tab);
    this.#text(title, x + 0.12 * c, y + tab * 0.79, 0.82 * c, "#0a0a0a", { weight: 0.07, spacing: 0.03 * c });
  }

  #namePlate(name: string, x: number, y: number, w: number, c: number, col: string) {
    const ctx = this.ctx;
    ctx.fillStyle = "rgba(0,0,0,0.72)";
    ctx.fillRect(x, y, w, 0.9 * c);
    let size = 0.74 * c;
    const up = name.toUpperCase();
    const tw = this.#measure(up, size, 0.04 * c);
    if (tw > w - 0.4 * c) size *= (w - 0.4 * c) / tw;
    this.#text(up, x + w / 2, y + 0.7 * c, size, col, { align: "center", weight: 0.06, spacing: 0.04 * c });
  }

  #well(
    s: PlayerCanvasSlot,
    wellX: number,
    bx: number,
    railX: number,
    by: number,
    c: number,
    set: RenderSettings,
    frame: number,
    col: string
  ) {
    const ctx = this.ctx;
    const sim = s.sim;
    const rail = RAIL * c;
    const bw = 10 * c;
    const bh = VISIBLE * c;
    const baseAlpha = ctx.globalAlpha;

    ctx.fillStyle = "rgba(0,0,0,0.88)";
    ctx.fillRect(wellX, by, rail + bw, bh);

    if (set.showGrid) {
      ctx.strokeStyle = col === DANGER ? "rgba(255,70,30,0.2)" : "rgba(255,255,255,0.085)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 1; i < 10; i++) {
        const gx = Math.round(bx + i * c) + 0.5;
        ctx.moveTo(gx, by);
        ctx.lineTo(gx, by + bh);
      }
      for (let r = 1; r < VISIBLE; r++) {
        const gy = Math.round(by + r * c) + 0.5;
        ctx.moveTo(bx, gy);
        ctx.lineTo(bx + bw, gy);
      }
      ctx.stroke();
    }

    // Slanted REPLAY tag tucked into the top-right corner of the matrix
    ctx.fillStyle = col === DANGER ? "rgba(150,35,10,0.6)" : "rgba(140,140,140,0.72)";
    ctx.beginPath();
    ctx.moveTo(bx + bw - 4.25 * c, by + 0.48 * c);
    ctx.lineTo(bx + bw, by + 0.48 * c);
    ctx.lineTo(bx + bw, by + 1.3 * c);
    ctx.lineTo(bx + bw - 3.45 * c, by + 1.3 * c);
    ctx.closePath();
    ctx.fill();
    this.#text("REPLAY", bx + bw - 0.55 * c, by + 1.15 * c, 0.74 * c, col === DANGER ? "#e8502a" : WHITE, {
      align: "right",
      spacing: 0.05 * c,
      weight: 0.05
    });

    if (s.isMultiplayer) this.#garbage(sim, railX, by, rail, bh, frame);
    const hud = hudOf(s);
    if (hud.lineGoal) {
      const left = Math.max(0, hud.lineGoal - sim.engine.stats.lines);
      if (hud.progress && !s.isMultiplayer) {
        const done = bh * (1 - left / hud.lineGoal);
        ctx.fillStyle = "rgba(255,255,255,0.85)";
        ctx.fillRect(railX, by + bh - done, rail, done);
      }
      if (hud.pro && left) {
        this.#text(String(left), bx + bw / 2, by + 6.8 * c, 5 * c, "rgba(255,255,255,0.26)", { align: "center" });
      }
    }

    // Stack (up to 4 rows above the skyline)
    const st = sim.engine.board.state;
    for (let r = 0; r < Math.min(st.length, VISIBLE + 4); r++) {
      const row = st[r];
      if (!row) continue;
      const py = by + (VISIBLE - 1 - r) * c;
      for (let q = 0; q < 10; q++) {
        const tile = row[q];
        if (tile) this.#cell(bx + q * c, py, c, tile.mino, tile.connections, set.skin, "normal");
      }
    }

    if (!sim.finished && !sim.engine.toppedOut) {
      const sym = sim.engine.falling.symbol as string;
      if (set.ghostOpacity > 0.01) {
        ctx.lineWidth = Math.max(1, c * 0.07);
        const color = mix(MINO[sym] || MINO.gb, "#ffffff", 0.12);
        const ghost = sim.getGhostBlocks();
        const edges = edgesOf(ghost);
        for (const [i, [gx, gy]] of ghost.entries()) {
          if (gy >= VISIBLE + 3) continue;
          const px = bx + gx * c;
          const py = by + (VISIBLE - 1 - gy) * c;
          const pic = set.skin === "custom" ? this.customSkin?.ghost(edges[i], this.#devicePx(c), color) : null;
          if (pic) {
            ctx.globalAlpha = baseAlpha * Math.min(1, set.ghostOpacity * 2.2);
            ctx.drawImage(pic, px, py, c, c);
            continue;
          }
          ctx.globalAlpha = baseAlpha * set.ghostOpacity * 0.55;
          ctx.fillStyle = color;
          ctx.fillRect(px, py, c, c);
          ctx.globalAlpha = baseAlpha * Math.min(1, set.ghostOpacity * 2.2);
          ctx.strokeStyle = color;
          ctx.strokeRect(px + 0.06 * c, py + 0.06 * c, 0.88 * c, 0.88 * c);
          ctx.strokeRect(px + 0.32 * c, py + 0.32 * c, 0.36 * c, 0.36 * c);
        }
        ctx.globalAlpha = baseAlpha;
      }
      const act = sim.engine.falling.absoluteBlocks || [];
      const edges = edgesOf(act);
      for (const [i, [ax, ay]] of act.entries()) {
        if (ay >= VISIBLE + 4) continue;
        this.#cell(bx + ax * c, by + (VISIBLE - 1 - ay) * c, c, sym, edges[i], set.skin, "bright");
      }

      // Red crosses where the next piece will spawn once the stack is dangerous
      const nxt = SHAPES[sim.engine.queue[0] as string];
      if (col === DANGER && nxt) {
        ctx.strokeStyle = "#f0344e";
        ctx.lineWidth = Math.max(1.5, c * 0.16);
        const x0 = nxt.w === 2 ? 4 : 3;
        const k = 0.2 * c;
        ctx.beginPath();
        for (const [sx, sy] of nxt.cells) {
          const px = bx + (x0 + sx) * c;
          const py = by - (1 + nxt.h - sy) * c;
          ctx.moveTo(px + k, py + k);
          ctx.lineTo(px + c - k, py + c - k);
          ctx.moveTo(px + c - k, py + k);
          ctx.lineTo(px + k, py + c - k);
        }
        ctx.stroke();
      }
    }

    if (sim.lockFlash) {
      const dt = frame - sim.lockFlash.frame;
      if (dt >= 0 && dt < 8) {
        ctx.fillStyle = `rgba(255,255,255,${((1 - dt / 8) * 0.55).toFixed(2)})`;
        for (const [lx, ly] of sim.lockFlash.blocks) {
          if (ly < VISIBLE + 4) ctx.fillRect(bx + lx * c, by + (VISIBLE - 1 - ly) * c, c, c);
        }
      }
    }

    // Open-top frame around rail + matrix, plus the divider between them
    const lw = Math.max(1.5, c * 0.09);
    ctx.strokeStyle = col;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(wellX, by - lw / 2);
    ctx.lineTo(wellX, by + bh + lw / 2);
    ctx.lineTo(wellX + rail + bw, by + bh + lw / 2);
    ctx.lineTo(wellX + rail + bw, by - lw / 2);
    const div = railX > bx ? railX : bx;
    ctx.moveTo(div, by);
    ctx.lineTo(div, by + bh);
    if (s.isMultiplayer) {
      // 8-row garbage cap mark
      ctx.moveTo(railX, by + 12 * c);
      ctx.lineTo(railX + rail, by + 12 * c);
    }
    ctx.stroke();

    const co = sim.callout;
    if (co?.allClear) {
      const dt = frame - co.frame;
      if (dt >= 0 && dt < 95) {
        ctx.save();
        ctx.globalAlpha *= clamp((95 - dt) / 30, 0, 1);
        const k = 1 + 0.5 * Math.pow(1 - Math.min(1, dt / 12), 2);
        const o: TextOpts = { align: "center", weight: 0.07, outline: "rgba(0,0,0,0.7)", spacing: 0.08 * c };
        this.#text("ALL", bx + bw / 2, by + 9.4 * c, 2.7 * c * k, YELLOW, o);
        this.#text("CLEAR", bx + bw / 2, by + 12 * c, 2.7 * c * k, YELLOW, o);
        ctx.restore();
      }
    }
    if (s.roundEnded && !s.isMultiplayer) {
      const t = clamp(s.endMs / 220, 0, 1);
      ctx.save();
      ctx.globalAlpha *= t;
      this.#text("FINISH!", bx + bw / 2, by + 10.6 * c, 3 * c * (1.6 - 0.6 * t), YELLOW, {
        align: "center",
        weight: 0.09,
        outline: "rgba(0,0,0,0.75)"
      });
      ctx.restore();
    }
  }

  #garbage(sim: PlayerSimulator, x: number, by: number, w: number, bh: number, frame: number) {
    const queue = sim.engine.garbageQueue.queue;
    if (!queue?.length) return;
    const ctx = this.ctx;
    const speed = sim.engine.garbageQueue.options?.garbage?.speed ?? 20;
    const c = bh / VISIBLE;
    let acc = 0;
    for (const q of queue) {
      const n = Math.min(q.amount, VISIBLE - acc);
      if (n <= 0) continue;
      const y = by + bh - (acc + n) * c;
      const ready = q.confirmed && sim.currentFrame >= q.frame + speed;
      ctx.fillStyle = ready ? "#ff1414" : q.confirmed ? "#ff6a1a" : "#ffc21a";
      if (ready && frame % 8 < 3) ctx.fillStyle = "#ff4a3a";
      ctx.fillRect(x + 1, y + 1, w - 2, n * c - 1);
      acc += n;
    }
  }

  // ---------------------------------------------------------------- minos

  #devicePx(size: number) {
    return Math.max(4, Math.round(size * this.#dpr));
  }

  #cell(x: number, y: number, s: number, mino: string, edges: number, skin: SkinStyle, kind: SpriteKind) {
    if (skin === "custom") {
      const pic = this.customSkin?.mino(kind === "dim" ? "hold" : mino, edges, this.#devicePx(s));
      if (pic) {
        this.ctx.drawImage(pic, x, y, s, s);
        return;
      }
    }
    if (skin === "flat") {
      const base = kind === "dim" ? "#d9dbd8" : MINO_FLAT[mino] || MINO_FLAT.gb;
      this.ctx.fillStyle = base;
      this.ctx.fillRect(x, y, s, s);
      if (edges & EDGE.TOP) {
        this.ctx.fillStyle = mix(base.length === 7 ? base : "#888888", "#ffffff", 0.45);
        this.ctx.fillRect(x, y, s, Math.max(1, s * 0.09));
      }
      return;
    }
    this.ctx.drawImage(this.#sprite(mino, s, kind), x, y, s, s);
  }

  /** One pre-rendered cell per color/size: raised rim with a small recessed square in the middle. */
  #sprite(mino: string, size: number, kind: SpriteKind): HTMLCanvasElement {
    const px = this.#devicePx(size);
    const key = `${mino}|${px}|${kind}`;
    const hit = this.#sprites.get(key);
    if (hit) return hit;
    const cv = document.createElement("canvas");
    cv.width = cv.height = px;
    const g = cv.getContext("2d")!;
    const src = MINO[mino] || MINO.gb;
    let base = src;
    if (kind === "dim") base = "#2b2b2e";
    const lift = kind === "bright" ? 0.2 : 0;
    const light = (t: number) => mix(base, "#ffffff", Math.min(1, t + lift));
    const dark = (t: number) => (lift ? mix(base, "#ffffff", Math.max(0, lift - t)) : mix(base, "#000000", t));

    g.fillStyle = light(0.02);
    g.fillRect(0, 0, px, px);
    const e = Math.max(1, Math.round(px * 0.055));
    g.fillStyle = light(0.2);
    g.fillRect(0, 0, px, e);
    g.fillRect(0, 0, e, px);
    g.fillStyle = dark(0.26);
    g.fillRect(0, px - e, px, e);
    g.fillRect(px - e, 0, e, px);

    const a = Math.round(px * 0.25);
    const b = px - a;
    g.fillStyle = dark(0.13);
    g.fillRect(a, a, b - a, b - a);
    g.fillStyle = light(0.1);
    g.fillRect(a + e, a + e, b - a - e, b - a - e);
    g.fillStyle = dark(0.03);
    g.fillRect(a + e, a + e, b - a - 2 * e, b - a - 2 * e);
    this.#sprites.set(key, cv);
    return cv;
  }

  #mini(piece: Mino | null | undefined, cx: number, cy: number, c: number, dim = false) {
    const sh = piece ? SHAPES[piece as string] : null;
    if (!sh) return;
    const x = cx - (sh.w * c) / 2;
    const y = cy - (sh.h * c) / 2;
    const edges = edgesOf(sh.cells.map(([q, r]) => [q, -r] as const));
    const kind = dim ? "dim" : "normal";
    sh.cells.forEach(([q, r], i) => {
      if (this.#skin === "custom") this.#cell(x + q * c, y + r * c, c, piece as string, edges[i], "custom", kind);
      else this.ctx.drawImage(this.#sprite(piece as string, c, kind), x + q * c, y + r * c, c, c);
    });
  }

  // ---------------------------------------------------------------- text

  #measure(s: string, size: number, spacing = 0): number {
    this.ctx.font = `400 ${size}px ${FONT}`;
    return this.ctx.measureText(s).width + spacing * Math.max(0, s.length - 1);
  }

  /** Gidole ships in one weight, so thickness is added with a stroke in the same color. */
  #text(s: string, x: number, y: number, size: number, color: string, o: TextOpts = {}): number {
    const ctx = this.ctx;
    const sp = o.spacing || 0;
    const w = this.#measure(s, size, sp);
    let px = o.align === "right" ? x - w : o.align === "center" ? x - w / 2 : x;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.lineJoin = "miter";
    ctx.miterLimit = 2;
    const put = (t: string, tx: number) => {
      if (o.outline) {
        ctx.strokeStyle = o.outline;
        ctx.lineWidth = Math.max(2, size * 0.2);
        ctx.strokeText(t, tx, y);
      }
      ctx.fillStyle = color;
      ctx.fillText(t, tx, y);
      if (o.weight) {
        ctx.strokeStyle = color;
        ctx.lineWidth = size * o.weight;
        ctx.strokeText(t, tx, y);
      }
    };
    if (!sp) put(s, px);
    else {
      for (const ch of s) {
        put(ch, px);
        px += ctx.measureText(ch).width + sp;
      }
    }
    return w;
  }

  #bigSmall(big: string, small: string, x: number, y: number, c: number, col: string, align: "left" | "right", room = Infinity) {
    const wide = this.#measure(big, 1.32 * c, 0.02 * c) + this.#measure(small, 0.84 * c, 0.02 * c) + 0.06 * c;
    c *= Math.min(1, room / wide); // smaller rather than cut off
    const bs = 1.32 * c;
    const ss = 0.84 * c;
    const sp = 0.02 * c;
    const bw = this.#measure(big, bs, sp);
    const sw = this.#measure(small, ss, sp);
    const left = align === "right" ? x - bw - sw - 0.06 * c : x;
    this.#text(big, left, y, bs, col, { weight: 0.055, spacing: sp });
    this.#text(small, left + bw + 0.06 * c, y, ss, col, { weight: 0.045, spacing: sp });
  }

  #statRows(s: PlayerCanvasSlot, hud: Hud): { label: string; big: string; small: string }[] {
    const st = s.sim.getLiveStats();
    const row = (label: string, big: string, small: string) => ({ label, big, small });
    const rows: Record<string, () => { label: string; big: string; small: string }> = {
      stopwatch: () => row("TIME", ...clock(s.sim.seconds)),
      pieces: () => row("PIECES", `${st.pieces}`, `, ${st.pps.toFixed(2)}/S`),
      attack: () => row("ATTACK", `${st.attack}`, `, ${st.apm.toFixed(2)}/M`),
      lines: () => row("LINES", `${st.lines}`, hud.lineGoal ? `/${hud.lineGoal}` : ""),
      keys: () => row("INPUTS", `${st.inputs}`, `, ${(st.pieces ? st.inputs / st.pieces : 0).toFixed(2)}/P`)
    };
    return hud.left.filter((k) => rows[k]).map((k) => rows[k]()).reverse();
  }

  #sideStats(s: PlayerCanvasSlot, rightX: number, room: number, sideX: number, wellY: number, c: number, col: string, more: boolean) {
    const hud = hudOf(s);
    const rows = this.#statRows(s, hud);
    rows.forEach((r, i) => {
      const y = wellY + (19.75 - (rows.length - 1 - i) * 2.33) * c;
      this.#text(r.label, rightX, y - 1.22 * c, 0.68 * c, col, { align: "right", weight: 0.04, spacing: 0.05 * c });
      this.#bigSmall(r.big, r.small, rightX, y, c, col, "right", room);
    });
    const st = s.sim.getLiveStats();
    const line = (t: string, y: number, spacing = 0.03) => this.#text(t, sideX, wellY + y * c, 0.68 * c, col, { weight: 0.04, spacing: spacing * c });
    if (hud.right === "vs") {
      const [b, d] = st.vs.toFixed(2).split(".");
      line("VS SCORE", 16.95, 0.05);
      this.#bigSmall(b, `.${d}`, sideX, wellY + 18.15 * c, c, col, "left");
      if (more) {
        const { app, dss } = derived(st);
        line(`APP ${app.toFixed(2)}`, 19);
        line(`DS/S ${dss.toFixed(2)}`, 19.8);
      }
    } else if (hud.right === "finesse") {
      const { combo, faults, perfect } = st.finesse;
      line("FINESSE", 16.95, 0.05);
      this.#bigSmall(`${combo}`, `, ${(st.pieces ? (perfect / st.pieces) * 100 : 0).toFixed(2)}%`, sideX, wellY + 18.15 * c, c, col, "left");
      line(`${faults} FAULT${faults === 1 ? "" : "S"}`, 19);
    }
  }

  #rowStats(s: PlayerCanvasSlot, x: number, y: number, w: number, c: number, col: string, more: boolean) {
    const st = s.sim.getLiveStats();
    const cols = [
      { l: "PIECES", b: st.pps.toFixed(2), u: "/S" },
      { l: "ATTACK", b: st.apm.toFixed(0), u: "/M" },
      { l: more ? "VS" : "VS SCORE", b: st.vs.toFixed(0), u: "" },
      ...(more ? [{ l: "APP", b: derived(st).app.toFixed(2), u: "" }] : [])
    ];
    const k = more ? Math.max(c * 0.84, 11.5) : Math.max(c, 14);
    cols.forEach((q, i) => {
      const cx = x + (w * (i + 0.5)) / cols.length;
      this.#text(q.l, cx, y + 0.62 * k, 0.56 * k, col, { align: "center", weight: 0.03, spacing: 0.03 * k });
      const bw = this.#measure(q.b, 1.05 * k);
      const uw = q.u ? this.#measure(q.u, 0.62 * k) : 0;
      const lx = cx - (bw + uw) / 2;
      this.#text(q.b, lx, y + 1.68 * k, 1.05 * k, col, { weight: 0.055 });
      if (q.u) this.#text(q.u, lx + bw, y + 1.68 * k, 0.62 * k, col, { weight: 0.04 });
    });
  }

  /** Clear name, spin, back-to-back and combo, from `y` down. Letters drift apart as the line fades. */
  #callout(
    sim: PlayerSimulator,
    x: number,
    y: number,
    c: number,
    frame: number,
    align: "right" | "center",
    { room = Infinity, high = Infinity, outlined = false } = {}
  ) {
    const co = sim.callout;
    if (!co) return;
    const dt = frame - co.frame;
    if (dt < 0 || dt > co.ttl) return;
    const p = dt / co.ttl;
    const ctx = this.ctx;
    // Without room the star gets smaller first, then all the words, and they drift less, rather than run off the
    // screen, over the other board or into the buttons
    const badge = co.charging ? (co.b2b >= CHARGE_MAX[0] ? CHARGE_MAX : CHARGE.find(([from]) => co.b2b >= from)) : undefined;
    const under = (co.surge > 0 ? 1.35 : 0) + (co.combo > 0 ? 1.75 : badge ? 0.45 : 0.2);
    const word = badge ? this.#measure(B2B, 0.86 * c, 0.13 * c) / c + STAR_GAP : 0;
    const full = badge ? badge[1] * (align === "center" ? 0.8 : 1) : 0;
    const star = Math.min(full, Math.max(1.75, Math.min(room / c - word, high / c - NAME - under)));
    const lines: [string, number, number][] = [
      [co.clear, 1.55, 0],
      [co.spin, 0.86, co.mini ? 1.7 : 0],
      badge ? [B2B, 0.86, STAR_GAP + star] : [co.b2b > 0 ? `B2B ×${co.b2b}` : "", 0.86, 0],
      [co.surge > 0 ? `SURGE ×${co.surge}` : "", 0.86, 0],
      co.combo > 0 ? ["COMBO", 0.92, 0.45 + this.#measure(String(co.combo), 1.45)] : ["", 0, 0]
    ];
    const wide = Math.max(...lines.map(([t, size, more]) => this.#measure(t, size * c, 0.13 * c) + more * c));
    c *= Math.min(1, room / Math.max(1, wide), high / c / (NAME + (badge ? star : co.b2b > 0 ? 1.35 : 0) + under));
    y += NAME * c; // the clear stands on this line, a spin above it
    const drift = clamp((room - wide) / (Math.max(1, ...lines.map(([t]) => t.length)) * c), 0, 0.45);
    ctx.save();
    ctx.globalAlpha *= clamp((1 - p) / 0.5, 0, 1);
    const o = (sp: number, weight: number): TextOpts => ({
      align,
      weight,
      spacing: (sp + p * p * drift) * c,
      outline: outlined ? "rgba(0,0,0,0.65)" : undefined
    });
    if (co.spin) {
      const spin = o(0.12, 0.05);
      const w = this.#measure(co.spin, 0.86 * c, spin.spacing);
      // "MINI" stands small in front of the spin
      const mini = co.mini ? this.#measure("MINI", 0.46 * c, spin.spacing) + 0.3 * c : 0;
      const right = align === "right" ? x : x + (w + mini) / 2;
      this.#text(co.spin, right, y - 1.35 * c, 0.86 * c, co.spinColor, { ...spin, align: "right" });
      if (mini) this.#text("MINI", right - w - 0.3 * c, y - 1.35 * c, 0.46 * c, co.spinColor, { ...spin, align: "right" });
    }
    let ly = y;
    if (co.clear) this.#text(co.clear, x, ly, 1.55 * c, WHITE, o(0.13, 0.05));
    else ly -= 1.2 * c;
    if (badge) {
      const size = star * c;
      ly += 0.45 * c + size / 2;
      this.#chargeBadge(co.b2b, badge, x, ly, size, c, align, o(0.13, 0.05), Math.max(0, 1 - dt / 9));
      ly += size / 2 - 0.45 * c;
    } else if (co.b2b > 0) {
      ly += 1.35 * c;
      this.#text(`B2B ×${co.b2b}`, x, ly, 0.86 * c, "#f0d060", o(0.13, 0.05));
    }
    if (co.surge > 0) {
      ly += 1.35 * c;
      this.#text(`SURGE ×${co.surge}`, x, ly, 0.86 * c, "#ff8a2a", o(0.13, 0.05));
    }
    if (co.combo > 0) {
      ly += 1.75 * c;
      const word = o(0.12, 0.03);
      const num = String(co.combo);
      const wW = this.#measure("COMBO", 0.92 * c, word.spacing);
      const nW = this.#measure(num, 1.45 * c);
      const gap = 0.45 * c;
      const left = align === "right" ? x - wW - nW - gap : x - (wW + nW + gap) / 2;
      this.#text(num, left, ly, 1.45 * c, WHITE, { ...word, align: "left", spacing: 0, weight: 0.03 });
      this.#text("COMBO", left + nW + gap, ly, 0.92 * c, "#d6d6d6", { ...word, align: "left" });
    }
    ctx.restore();
  }

  /** While back-to-back charges a surge, its count sits on a 12-point star. */
  #chargeBadge(n: number, badge: (typeof CHARGE)[number], x: number, y: number, size: number, c: number, align: "right" | "center", word: TextOpts, pop: number) {
    const ctx = this.ctx;
    const [, , color, ink] = badge;
    const w = this.#measure(B2B, 0.86 * c, word.spacing);
    const gap = STAR_GAP * c;
    // Beside the board the big stars reach a little over its edge, as in the game
    const right = align === "right" ? x + Math.min(0.9 * c, size * 0.12) : x + (w + gap + size) / 2;
    const cx = right - size / 2;
    const r = (size / 2) * (1 + 0.35 * pop * pop);
    ctx.beginPath();
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12 - Math.PI / 2;
      const k = i % 2 ? r * 0.82 : r;
      ctx.lineTo(cx + Math.cos(a) * k, y + Math.sin(a) * k);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    this.#text(B2B, right - size - gap, y + 0.3 * c, 0.86 * c, color, { ...word, align: "right" });
    const digits = Math.max(0.95 * c, size * 0.62) * (n >= 100 ? 0.75 : 1);
    this.#text(String(n), cx, y + digits * 0.355, digits, ink, { align: "center", weight: 0.08, outline: size > 3 * c ? "#ffffff" : undefined });
  }

  /** Lines sent, popped where the piece locked, and the running spike above the board. */
  #boardNumbers(sim: PlayerSimulator, bx: number, by: number, c: number, frame: number) {
    const pop = sim.attackPop;
    if (!pop) return;
    const dt = frame - pop.frame;
    if (dt < 0 || dt > 60) return;
    const ctx = this.ctx;
    const fade = clamp((60 - dt) / 25, 0, 1);
    const punch = 1 + 0.6 * Math.pow(1 - Math.min(1, dt / 8), 2);

    ctx.save();
    ctx.globalAlpha *= fade;
    const size = clamp(1.5 + pop.amount * 0.09, 1.5, 2.8) * c * punch;
    ctx.translate(bx + clamp(pop.col, 1, 9) * c, by + (VISIBLE - clamp(pop.row, 1, 19)) * c - (dt / 60) * c * 0.7);
    ctx.rotate(-0.05);
    this.#text(`${pop.amount}`, 0, size * 0.35, size, pop.isSurge ? "#ff9a3a" : pop.amount >= 8 ? "#fff36b" : "#39b7e6", {
      align: "center",
      weight: 0.08,
      outline: "rgba(0,0,0,0.6)"
    });
    ctx.restore();

    const spike = sim.getLiveStats().spike;
    if (spike >= 10) {
      ctx.save();
      ctx.globalAlpha *= fade * 0.85;
      ctx.translate(bx + 8.2 * c, by - 0.55 * c);
      ctx.rotate(-0.16);
      this.#text(`${spike}`, 0, 0, clamp(2.4 + spike * 0.04, 2.6, 4) * c * punch, "#e9e9e9", {
        align: "center",
        weight: 0.06,
        outline: "rgba(0,0,0,0.5)"
      });
      ctx.restore();
    }
  }

  #drawWinner(name: string, t: number) {
    const ctx = this.ctx;
    const W = this.#w;
    const H = this.#h;
    ctx.save();
    ctx.globalAlpha = t;
    ctx.fillStyle = "rgba(0,0,0,0.8)";
    ctx.fillRect(0, 0, W, H);
    const up = name.toUpperCase();
    let size = Math.min(H * 0.13, 92);
    const tw = this.#measure(up, size, size * 0.04);
    if (tw > W * 0.86) size *= (W * 0.86) / tw;
    const mid = (this.#insets.top + H - this.#insets.bottom) / 2;
    const nameW = this.#measure(up, size, size * 0.04);
    this.#text("WINNER!", W / 2 - nameW / 2 - (1 - t) * 40, mid - size * 0.55, Math.max(18, size * 0.48), WHITE, { weight: 0.06 });
    ctx.shadowColor = "rgba(244,244,30,0.55)";
    ctx.shadowBlur = size * 0.28;
    this.#text(up, W / 2 + (1 - t) * 40, mid + size * 0.6, size, YELLOW, { align: "center", weight: 0.05, spacing: size * 0.04 });
    ctx.restore();
  }

  // ---------------------------------------------------------------- effects

  #drawBeams(from: PlayerCanvasSlot, a: SlotAnchor, b: SlotAnchor, frame: number) {
    const ctx = this.ctx;
    const DUR = 22;
    for (const bm of from.sim.attackBeams) {
      const dt = frame - bm.frame;
      if (dt < 0 || dt > DUR) continue;
      const t = dt / DUR;
      const e = t * t * (3 - 2 * t);
      const sx = a.boardX + clamp(bm.originCol, 1, 9) * a.cell;
      const sy = a.boardTopY + (VISIBLE - clamp(bm.originRow, 1, 18)) * a.cell;
      const ex = b.railX + (RAIL * b.cell) / 2;
      const ey = b.boardTopY + b.boardH * 0.86;
      const mx = (sx + ex) / 2;
      const my = Math.min(sy, ey) - Math.abs(ex - sx) * 0.22;
      const at = (u: number): [number, number] => {
        const v = 1 - u;
        return [v * v * sx + 2 * v * u * mx + u * u * ex, v * v * sy + 2 * v * u * my + u * u * ey];
      };
      const color = bm.isSurge ? "#ff9a3a" : bm.amount >= 8 ? "#fff36b" : "#7fd8ff";
      const size = a.cell * clamp(0.22 + bm.amount * 0.03, 0.25, 0.6);
      ctx.save();
      ctx.lineCap = "round";
      ctx.strokeStyle = color;
      const tail = Math.max(0, e - 0.25);
      for (let i = 0; i < 8; i++) {
        const [x0, y0] = at(tail + ((e - tail) * i) / 8);
        const [x1, y1] = at(tail + ((e - tail) * (i + 1)) / 8);
        ctx.globalAlpha = ((i + 1) / 8) * 0.7;
        ctx.lineWidth = size * ((i + 1) / 8);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
      const [hx, hy] = at(e);
      ctx.globalAlpha = 1;
      ctx.fillStyle = WHITE;
      ctx.beginPath();
      ctx.arc(hx, hy, size * 0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  #keys(sim: PlayerSimulator, x: number, y: number, w: number, h: number, frame: number) {
    const ctx = this.ctx;
    const list: [ReplayKey, string][] = [
      ["moveLeft", "←"],
      ["moveRight", "→"],
      ["softDrop", "↓"],
      ["hardDrop", "⤓"],
      ["rotateCCW", "↺"],
      ["rotateCW", "↻"],
      ["rotate180", "180"],
      ["hold", "H"]
    ];
    const kw = w / list.length;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    list.forEach(([k, label], i) => {
      const last = sim.recentKeys.get(k) ?? -999;
      const on = sim.heldKeys.has(k) || (frame - last >= 0 && frame - last < 5);
      ctx.fillStyle = on ? "#f57206" : "rgba(0,0,0,0.7)";
      ctx.fillRect(x + i * kw + 1, y, kw - 2, h);
      ctx.fillStyle = on ? "#0a0a0a" : "#a8a8a8";
      ctx.font = `${label.length > 1 ? h * 0.5 : h * 0.72}px ${FONT}`;
      ctx.fillText(label, x + (i + 0.5) * kw, y + h / 2);
    });
  }
}

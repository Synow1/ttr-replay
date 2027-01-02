// The phone's screen in small under the board: the buttons as they lay, and the fingers.
import { beside, type Touch, type TouchTrack } from "./touch";

const NAMES: Record<string, string> = { SPACE: "Space", LEFT: "←", RIGHT: "→", UP: "↑", DOWN: "↓", ESC: "esc" };
const AFTER = 220; // ms a finger that has left is still seen: most touches are over in three frames

export class TouchPad {
  readonly #canvas: HTMLCanvasElement;
  track: TouchTrack | null = null;

  constructor(readonly el: HTMLElement) {
    this.#canvas = el.querySelector("canvas")!;
  }

  /** Width to height of the phone's screen. */
  get shape(): number {
    const p = this.track?.touches[0].pad;
    return p ? p.w / p.h : 2;
  }

  draw(ms: number) {
    const track = this.track;
    const box = this.#canvas.getBoundingClientRect();
    if (!track || !box.width) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const [w, h] = [Math.round(box.width * dpr), Math.round(box.height * dpr)];
    if (this.#canvas.width !== w || this.#canvas.height !== h) [this.#canvas.width, this.#canvas.height] = [w, h];
    const ctx = this.#canvas.getContext("2d")!;
    const pad = track.pad(ms);
    const k = Math.min(w / pad.w, h / pad.h); // pixels here for a dp there
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.setTransform(k, 0, 0, k, (w - pad.w * k) / 2, (h - pad.h * k) / 2);
    ctx.fillStyle = "#17130fe0";
    ctx.strokeStyle = "#55452f";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(1, 1, pad.w - 2, pad.h - 2, 22);
    ctx.fill();
    ctx.stroke();

    const fingers = track.now(ms, AFTER).map((c) => {
      const slid = c.slides.filter((s) => s.t <= ms).pop();
      return { c, at: slid ?? c, left: ms > c.end ? (ms - c.end) / AFTER : 0 };
    });
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const b of pad.buttons) {
      const on = fingers.some((f) => f.at.button === b.id && !f.left);
      const half = (b.size * b.ratio) / 2;
      ctx.beginPath();
      ctx.roundRect(b.x - half, b.y - b.size / 2, half * 2, b.size, b.size * 0.31);
      ctx.fillStyle = on ? "#f57206" : "#30271e";
      ctx.fill();
      ctx.strokeStyle = on ? "#ffca3a" : "#6b5840";
      ctx.stroke();
      ctx.fillStyle = on ? "#fff" : "#d8cbbb";
      ctx.font = `600 ${b.size * 0.36}px "Pretendard Variable", Pretendard, sans-serif`;
      ctx.fillText(NAMES[b.key] ?? b.key, b.x, b.y);
    }
    for (const f of fingers) this.#finger(ctx, f.c, f.at, f.left);
  }

  /** White on its button, yellow where it was a close thing, with a line to the button that got it; red on none. */
  #finger(ctx: CanvasRenderingContext2D, c: Touch, at: { x: number; y: number; button: string }, left: number) {
    ctx.globalAlpha = 1 - left;
    const col = !at.button ? "#ff4d5e" : c.stray ? "#ffca3a" : "#fff";
    const b = c.pad.buttons.find((o) => o.id === at.button);
    if (b && beside(b, at.x, at.y) > 0) {
      const half = (b.size * b.ratio - b.size) / 2;
      ctx.strokeStyle = col;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(at.x, at.y);
      ctx.lineTo(Math.max(b.x - half, Math.min(b.x + half, at.x)), b.y);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(at.x, at.y, 17, 0, 7);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#000";
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2;
  }
}

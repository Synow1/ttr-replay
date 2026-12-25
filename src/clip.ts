import type { FrameRect } from "./renderer";

// Records the stage with its sound into a video file.

const TYPES = ["video/mp4;codecs=avc1.4d002a,mp4a.40.2", "video/mp4;codecs=avc1.4d0028,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"];
const MAX_SIDE = 1600;

export interface Clip {
  blob: Blob;
  ext: "mp4" | "webm";
}

export class ClipRecorder {
  #rec: MediaRecorder | null = null;
  #ctx: CanvasRenderingContext2D | null = null;
  #startedAt = 0;

  static get supported(): boolean {
    return typeof MediaRecorder !== "undefined" && typeof HTMLCanvasElement.prototype.captureStream === "function";
  }

  get active(): boolean {
    return !!this.#rec;
  }

  get seconds(): number {
    return this.active ? (performance.now() - this.#startedAt) / 1000 : 0;
  }

  /** Resolves with the clip once stop() is called. */
  start(source: HTMLCanvasElement, rect: FrameRect, sound: MediaStream | null): Promise<Clip> {
    const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t)) || "";
    // A copy with even sides (video needs them) that stays the same size if the window changes
    const copy = document.createElement("canvas");
    const k = Math.min(1, MAX_SIDE / Math.max(rect.w, rect.h));
    copy.width = Math.round((rect.w * k) / 2) * 2;
    copy.height = Math.round((rect.h * k) / 2) * 2;
    this.#ctx = copy.getContext("2d")!;
    this.frame(source, rect);
    const stream = copy.captureStream(60);
    for (const t of sound?.getAudioTracks() || []) stream.addTrack(t);
    const rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 12_000_000 });
    const parts: Blob[] = [];
    rec.addEventListener("dataavailable", (e) => e.data.size && parts.push(e.data));
    this.#rec = rec;
    this.#startedAt = performance.now();
    return new Promise((resolve, reject) => {
      const end = () => {
        for (const t of stream.getVideoTracks()) t.stop();
        this.#rec = null;
        this.#ctx = null;
      };
      rec.addEventListener("stop", () => {
        end();
        const mime = (rec.mimeType || type || "video/webm").split(";")[0];
        const blob = new Blob(parts, { type: mime });
        if (blob.size) resolve({ blob, ext: mime.includes("mp4") ? "mp4" : "webm" });
        else reject(new Error("빈 영상"));
      });
      rec.addEventListener("error", () => {
        end();
        reject(new Error("녹화 오류"));
      });
      rec.start(1000);
    });
  }

  /** Call after each drawn frame. */
  frame(source: HTMLCanvasElement, rect: FrameRect) {
    const c = this.#ctx;
    if (!c) return;
    c.fillStyle = "#000";
    c.fillRect(0, 0, c.canvas.width, c.canvas.height);
    const k = Math.min(c.canvas.width / rect.w, c.canvas.height / rect.h);
    const w = rect.w * k;
    const h = rect.h * k;
    c.drawImage(source, 0, rect.y, rect.w, rect.h, (c.canvas.width - w) / 2, (c.canvas.height - h) / 2, w, h);
  }

  stop() {
    if (this.#rec?.state === "recording") this.#rec.stop();
  }
}

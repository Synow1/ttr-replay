import type { SimSoundEvent } from "./engine";
import { fileNamesFor, type SoundPack } from "./soundpack";

// Every built-in sound is synthesized; files the person loads themselves (soundpack.ts) replace them cue by cue. The set of cues (moves, rotations, hold, drops, rising combo notes,
// separate spin / quad / back-to-back / all clear cues, garbage thuds, danger alarm) follows the
// official client, but no official audio is included.

const COMBO_STEPS = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24, 26];
const MIN_GAP_MS: Partial<Record<SimSoundEvent["type"], number>> = { move: 28, rotate: 28, harddrop: 45, lock: 45, hold: 45 };
const MAKEUP = 2.8; // cues are mixed quiet; the limiter below catches pile-ups
const FILE_GAIN = 0.7 / MAKEUP; // files are already mastered loud
const PREF_KEY = "ttr_viewer_sound_v1";

const semi = (base: number, n: number) => base * Math.pow(2, n / 12);

interface Tone {
  f: number;
  to?: number;
  at?: number;
  dur: number;
  vol: number;
  type?: OscillatorType;
}

interface Noise {
  filter: BiquadFilterType;
  f: number;
  to?: number;
  q?: number;
  at?: number;
  dur: number;
  vol: number;
}

/** Schedules cues into any audio context, so they can also be rendered offline and measured. */
export class SoundBoard {
  readonly #ctx: BaseAudioContext;
  readonly #master: GainNode;
  readonly #mix: GainNode;
  readonly #noiseBuf: AudioBuffer;
  readonly #pans = new Map<number, AudioNode>();
  readonly #files = new Map<string, AudioBuffer>();

  constructor(ctx: BaseAudioContext, volume: number) {
    this.#ctx = ctx;
    this.#master = ctx.createGain();
    this.#master.gain.value = volume * MAKEUP;
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -14;
    limit.ratio.value = 8;
    limit.attack.value = 0.002;
    limit.release.value = 0.12;
    this.#master.connect(limit);
    const out = ctx.createGain();
    out.gain.value = 0.68; // headroom: 20 quads and 20 drops a second still stay under 1.0
    limit.connect(out);
    out.connect(ctx.destination);
    this.#mix = out;

    this.#noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.#noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  /** Also sends everything to another node (for recording). */
  tap(node: AudioNode, on: boolean) {
    if (on) this.#mix.connect(node);
    else this.#mix.disconnect(node);
  }

  setVolume(v: number) {
    this.#master.gain.value = v * MAKEUP;
  }

  #out(pan: number): AudioNode {
    let node = this.#pans.get(pan);
    if (!node) {
      if (pan && typeof this.#ctx.createStereoPanner === "function") {
        const p = this.#ctx.createStereoPanner();
        p.pan.value = pan;
        p.connect(this.#master);
        node = p;
      } else node = this.#master;
      this.#pans.set(pan, node);
    }
    return node;
  }

  #env(start: number, dur: number, vol: number, out: AudioNode): GainNode {
    const g = this.#ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(vol, start + Math.min(0.004, dur / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    g.connect(out);
    return g;
  }

  #tone(t: number, o: Tone, out: AudioNode) {
    const start = t + (o.at || 0);
    const osc = this.#ctx.createOscillator();
    osc.type = o.type || "sine";
    osc.frequency.setValueAtTime(o.f, start);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, start + o.dur);
    osc.connect(this.#env(start, o.dur, o.vol, out));
    osc.start(start);
    osc.stop(start + o.dur + 0.01);
  }

  #noise(t: number, o: Noise, out: AudioNode) {
    const start = t + (o.at || 0);
    const src = this.#ctx.createBufferSource();
    src.buffer = this.#noiseBuf;
    src.loop = true;
    const f = this.#ctx.createBiquadFilter();
    f.type = o.filter;
    f.Q.value = o.q ?? 0.8;
    f.frequency.setValueAtTime(o.f, start);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, start + o.dur);
    src.connect(f);
    f.connect(this.#env(start, o.dur, o.vol, out));
    src.start(start, Math.random() * 0.5);
    src.stop(start + o.dur + 0.01);
  }

  /** Glassy note: fundamental plus two quick upper partials. */
  #bell(t: number, f: number, dur: number, vol: number, out: AudioNode, at = 0) {
    this.#tone(t, { f, at, dur, vol, type: "triangle" }, out);
    this.#tone(t, { f: f * 2, at, dur: dur * 0.6, vol: vol * 0.35 }, out);
    this.#tone(t, { f: f * 3.01, at, dur: dur * 0.3, vol: vol * 0.16 }, out);
  }

  /** Decodes the person's own files; returns how many could be read. */
  async setPack(pack: SoundPack | null): Promise<number> {
    const ready = new Map<string, AudioBuffer>();
    await Promise.all(
      Object.entries(pack || {}).map(async ([name, data]) => {
        try {
          ready.set(name, await this.#ctx.decodeAudioData(data.slice(0))); // decoding empties the buffer it gets
        } catch {
          // not a sound this browser can read: the built-in cue stays
        }
      })
    );
    this.#files.clear();
    ready.forEach((v, k) => this.#files.set(k, v));
    return ready.size;
  }

  #playFiles(ev: SimSoundEvent, t: number, out: AudioNode): boolean {
    let played = false;
    for (const names of fileNamesFor(ev)) {
      const name = names.find((n) => this.#files.has(n));
      if (!name) continue;
      const src = this.#ctx.createBufferSource();
      src.buffer = this.#files.get(name)!;
      const g = this.#ctx.createGain();
      g.gain.value = FILE_GAIN;
      src.connect(g).connect(out);
      src.start(t);
      played = true;
    }
    return played;
  }

  schedule(ev: SimSoundEvent, t: number, pan = 0) {
    const out = this.#out(pan);
    if (this.#files.size && this.#playFiles(ev, t, out)) return;
    const T = (o: Tone) => this.#tone(t, o, out);
    const N = (o: Noise) => this.#noise(t, o, out);
    const B = (f: number, dur: number, vol: number, at = 0) => this.#bell(t, f, dur, vol, out, at);

    switch (ev.type) {
      case "move":
        T({ f: 1050, to: 820, dur: 0.026, vol: 0.2, type: "square" });
        N({ filter: "highpass", f: 3500, dur: 0.014, vol: 0.2 });
        return;
      case "rotate":
        T({ f: 640, to: 980, dur: 0.04, vol: 0.4, type: "triangle" });
        N({ filter: "bandpass", f: 2600, dur: 0.02, vol: 0.28 });
        return;
      case "spinready": // rotated into a spin, before it locks
        T({ f: 420, to: 1500, dur: 0.1, vol: 0.2, type: "sawtooth" });
        T({ f: 840, to: 2100, at: 0.02, dur: 0.1, vol: 0.12, type: "triangle" });
        return;
      case "hold":
        T({ f: 620, dur: 0.04, vol: 0.2, type: "triangle" });
        T({ f: 930, at: 0.03, dur: 0.06, vol: 0.2, type: "triangle" });
        return;
      case "harddrop":
        T({ f: 185, to: 52, dur: 0.1, vol: 0.62 });
        N({ filter: "lowpass", f: 1500, to: 300, dur: 0.05, vol: 0.4 });
        return;
      case "lock":
        T({ f: 240, to: 130, dur: 0.045, vol: 0.45, type: "triangle" });
        return;
      case "tank": {
        const k = Math.min(1, ev.amount / 8);
        T({ f: 105 - 25 * k, to: 34, dur: 0.16 + 0.2 * k, vol: 0.5 + 0.3 * k });
        N({ filter: "lowpass", f: 700, to: 120, dur: 0.12 + 0.18 * k, vol: 0.4 + 0.25 * k });
        return;
      }
      case "danger":
        T({ f: 880, dur: 0.09, vol: 0.13, type: "square" });
        T({ f: 880, at: 0.14, dur: 0.09, vol: 0.13, type: "square" });
        return;
      case "ko":
        T({ f: 420, to: 48, dur: 0.6, vol: 0.32, type: "sawtooth" });
        T({ f: 120, to: 30, dur: 0.6, vol: 0.6 });
        N({ filter: "lowpass", f: 2600, to: 90, dur: 0.65, vol: 0.45 });
        return;
      case "intro": // two sides sweep in, then the VS lands
        N({ filter: "bandpass", f: 300, to: 3200, q: 0.8, dur: 0.5, vol: 0.22 });
        T({ f: 150, to: 38, at: 0.55, dur: 0.6, vol: 0.7 });
        N({ filter: "lowpass", f: 4200, to: 160, at: 0.55, dur: 0.5, vol: 0.34 });
        [0, 7, 12].forEach((s) => B(semi(293.66, s), 1.1, 0.14, 0.57));
        return;
      case "finish":
        [0, 4, 7, 12].forEach((s) => B(semi(523.25, s), 0.9, 0.17));
        N({ filter: "bandpass", f: 900, to: 6000, dur: 0.35, vol: 0.14 });
        return;
    }

    // ---- line clears: base sound for the kind of clear, then combo / back-to-back layers on top
    if (ev.type === "pc") {
      [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => B(semi(523.25, s), 0.7, 0.2, i * 0.055));
      N({ filter: "highpass", f: 2500, to: 9000, dur: 0.8, vol: 0.1 });
      T({ f: 140, to: 45, dur: 0.35, vol: 0.5 });
    } else if (ev.type === "quad") {
      T({ f: 150, to: 42, dur: 0.32, vol: 0.62 });
      N({ filter: "bandpass", f: 700, to: 5200, q: 0.7, dur: 0.32, vol: 0.32 });
      [0, 7, 12, 19].forEach((s, i) => B(semi(587.33, s), 0.42, 0.17, i * 0.022));
    } else if (ev.type === "spin") {
      T({ f: 300, to: 1700, dur: 0.17, vol: 0.18, type: "sawtooth" });
      N({ filter: "bandpass", f: 900, to: 4200, q: 1.4, dur: 0.2, vol: 0.24 });
      const top = [0, 7, 12, 16][Math.min(ev.lines, 3)];
      B(semi(659.25, 0), 0.3, 0.2, 0.05);
      B(semi(659.25, top), 0.4, 0.2, 0.09);
    } else {
      N({ filter: "bandpass", f: 1300, to: 4600, q: 0.9, dur: 0.09 + ev.lines * 0.035, vol: 0.4 });
      B(semi(493.88, (ev.lines - 1) * 4), 0.24, 0.38);
    }

    if (ev.combo > 0) {
      const n = Math.min(ev.combo, COMBO_STEPS.length) - 1;
      B(semi(523.25, COMBO_STEPS[n]), 0.3, 0.24, 0.03);
      if (ev.combo >= 5) T({ f: semi(261.63, COMBO_STEPS[n]), at: 0.03, dur: 0.2, vol: 0.09, type: "sawtooth" });
    }
    if (ev.b2b > 0) {
      B(1567.98, 0.25, 0.09, 0.06);
      B(2349.32, 0.3, 0.08, 0.11);
    }
    if (ev.surge) {
      T({ f: 900, to: 60, dur: 0.45, vol: 0.24, type: "sawtooth" });
      N({ filter: "lowpass", f: 5000, to: 200, dur: 0.5, vol: 0.4 });
    } else if (ev.amount >= 8) {
      N({ filter: "lowpass", f: 3000, to: 150, dur: 0.35, vol: 0.28 });
    }
  }
}

export class ReplayAudio {
  #ctx: AudioContext | null = null;
  #board: SoundBoard | null = null;
  #last = new Map<string, number>();
  #pack: SoundPack | null = null;
  enabled = true;
  volume = 0.6;

  constructor() {
    try {
      const p = JSON.parse(localStorage.getItem(PREF_KEY) || "{}");
      if (typeof p.on === "boolean") this.enabled = p.on;
      if (p.volume >= 0 && p.volume <= 1) this.volume = p.volume;
    } catch {
      // private mode: keep defaults
    }
  }

  #save() {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify({ on: this.enabled, volume: this.volume }));
    } catch {
      // ignore
    }
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    this.#save();
    if (on) this.unlock();
  }

  setVolume(v: number) {
    this.volume = v;
    this.#board?.setVolume(v);
    this.#save();
  }

  /** Returns how many files the browser could read. */
  async setPack(pack: SoundPack | null): Promise<number> {
    this.#pack = pack;
    return this.#board ? this.#board.setPack(pack) : Object.keys(pack || {}).length;
  }

  /** Browsers only allow audio to start inside a tap or key press. */
  unlock() {
    if (!this.enabled) return;
    if (!this.#ctx) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return;
      this.#ctx = new AC();
      this.#board = new SoundBoard(this.#ctx, this.volume);
      if (this.#pack) void this.#board.setPack(this.#pack);
    }
    if (this.#ctx.state !== "running") this.#ctx.resume().catch(() => {});
  }

  /** The sound as a stream for a recording; call the returned function when done. */
  record(): { stream: MediaStream; done: () => void } | null {
    if (!this.enabled || !this.#board || !this.#ctx) return null;
    const node = this.#ctx.createMediaStreamDestination();
    const board = this.#board;
    board.tap(node, true);
    return { stream: node.stream, done: () => board.tap(node, false) };
  }

  play(ev: SimSoundEvent, pan = 0) {
    if (!this.enabled || !this.#board || this.#ctx!.state !== "running") return;
    const gap = MIN_GAP_MS[ev.type];
    if (gap) {
      const key = `${ev.type}${pan}`;
      const now = performance.now();
      if (now - (this.#last.get(key) ?? -1e9) < gap) return;
      this.#last.set(key, now);
    }
    this.#board.schedule(ev, this.#ctx!.currentTime, pan);
  }
}

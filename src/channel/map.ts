import { getRankStyle } from "../directory";
import { column, type Ladder, type Stat } from "./data";

// Every ranked player as one point, drawn on the GPU. The same points move between views, turn in depth on the
// front page, and can be dragged, pinched and tapped on the map page.

export interface View {
  label?: string;
  x: Stat;
  y: Stat;
}
/** The first is also on the home page. */
export const VIEWS: View[] = [
  { label: "TR × VS", x: "tr", y: "vs" },
  { label: "Glicko × VS", x: "gl", y: "vs" },
  { label: "속도 × 공격", x: "p", y: "a" },
  { label: "TR × 효율", x: "tr", y: "app" },
  { label: "공격 × 수비", x: "a", y: "dss" },
  { label: "레벨 × TR", x: "lv", y: "tr" }
];
const LOG = new Set<Stat>(["p", "a", "lv", "gp"]);
/** Ratios: a few people with next to no attack would squeeze everyone else into a corner, so those lie outside. */
const WILD = new Set<Stat>(["app", "wapp", "dsp", "appdsp", "vsapm", "gbe", "cheese", "opener", "plonk", "stride", "infds"]);

const VERT = `#version 300 es
in vec2 a; in vec2 b; in float z; in vec3 col; in float big; in float on;
uniform float t, yaw, dim, dot; uniform vec2 zoom, mid, shift;
out vec4 c;
void main() {
  vec2 p = (mix(a, b, t) - mid) * zoom;
  float d = (z - .5) * 1.3;
  float cs = cos(yaw), sn = sin(yaw);
  float x = p.x * cs + d * sn, depth = -p.x * sn + d * cs;
  float w = yaw == 0. ? 1. : 1. / (1.9 - depth * .75) * 1.9;
  gl_Position = vec4(vec2(x, p.y) * w * 2. + shift, 0., 1.);
  gl_PointSize = on > .5 ? dot * (1. + big) * w : dot * .8;
  c = vec4(col, on > .5 ? mix(.42, .95, min(big, 1.)) : dim);
}`;
const FRAG = `#version 300 es
precision mediump float; in vec4 c; out vec4 o;
void main() {
  float r = length(gl_PointCoord - .5) * 2.;
  float a = c.a * (1. - smoothstep(.55, 1., r));
  o = vec4(c.rgb * a, a * mix(.6, 1., step(.7, c.a)));
}`;

const DEEP = 60; // the closest look
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const quantile = (v: Float64Array, q: number) => v[Math.min(v.length - 1, Math.floor(v.length * q))];

interface Scale {
  lo: number;
  hi: number;
  log: boolean;
}
interface Line extends Scale {
  at: Float32Array;
  ends: [number, number]; // the first and last player, but no further out than half a picture
}
interface Placed {
  xy: Float32Array;
  x: Line;
  y: Line;
}

export class LadderMap {
  readonly ok: boolean;
  view: View;
  /** Center in 0..1 of the plot, and how far in. */
  cx = 0.5;
  cy = 0.5;
  zoom = 1;
  yaw = 0;
  picked = -1;
  onDraw: (() => void) | null = null;
  /** Room kept free at the left, top, right and bottom, in CSS pixels; the points fill the rest before zooming. */
  inset: (() => [number, number, number, number]) | null = null;
  #gl: WebGL2RenderingContext | null;
  #u: Record<string, WebGLUniformLocation | null> = {};
  #buf: Record<string, WebGLBuffer | null> = {};
  #lines = new Map<Stat, Line>();
  #from: Placed;
  #to: Placed;
  #t = 1;
  #on: Float32Array;
  #frame = 0;
  #last = 0;
  #seen = true;

  constructor(readonly canvas: HTMLCanvasElement, readonly l: Ladder, readonly spin = false, view = VIEWS[0]) {
    this.view = view;
    const gl = (this.#gl = canvas.getContext("webgl2", { antialias: false, premultipliedAlpha: true, powerPreference: "low-power" }));
    this.#from = this.#to = this.#place(view);
    this.#on = new Float32Array(l.size).fill(1);
    this.ok = Boolean(gl) && this.#setup();
    if (!this.ok) return;
    new ResizeObserver(() => this.draw()).observe(canvas);
    new IntersectionObserver((e) => {
      this.#seen = e[e.length - 1].isIntersecting;
      if (this.#seen) this.draw();
    }).observe(canvas);
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.#gl = null;
    });
    canvas.addEventListener("webglcontextrestored", () => {
      this.#gl = gl;
      this.#setup();
      this.draw();
    });
  }

  #setup(): boolean {
    const gl = this.#gl!;
    const prog = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn(gl.getProgramInfoLog(prog));
      return false;
    }
    gl.useProgram(prog);
    for (const n of ["t", "yaw", "dim", "dot", "zoom", "mid", "shift"]) this.#u[n] = gl.getUniformLocation(prog, n);
    const l = this.l;
    const col = new Float32Array(l.size * 3);
    const big = new Float32Array(l.size);
    const z = new Float32Array(l.size);
    const colors = new Map<string, number[]>();
    for (let i = 0; i < l.size; i++) {
      let c = colors.get(l.r[i]);
      if (!c) colors.set(l.r[i], (c = rgb(l.r[i] === "z" ? UNRANKED : getRankStyle(l.r[i]).fg)));
      // The best stand out, less and less down to the 10,000th: a step anywhere would look like a line in the picture
      const best = clamp(1 - Math.log((i + 1) / 30) / Math.log(10000 / 30), 0, 1);
      big[i] = best * 1.5;
      // Thousands of white points would wash out the rank colours, so only the best shine
      const shine = l.r[i] === "z" ? 0.38 + 0.62 * Math.min(1, best * 1.6) ** 1.5 : 1;
      col.set(c.map((x) => x * shine), i * 3);
      z[i] = l.tr[i] / 25000;
    }
    const attr = (name: string, data: Float32Array, n: number) => {
      const b = (this.#buf[name] = gl.createBuffer());
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      const at = gl.getAttribLocation(prog, name);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, n, gl.FLOAT, false, 0, 0);
    };
    attr("a", this.#from.xy, 2);
    attr("b", this.#to.xy, 2);
    attr("col", col, 3);
    attr("big", big, 1);
    attr("z", z, 1);
    attr("on", this.#on, 1);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return true;
  }

  /** Everyone along one axis, 0..1 where most are. */
  #line(k: Stat): Line {
    let line = this.#lines.get(k);
    if (line) return line;
    // The ladder file rounds its numbers; spreading points within that rounding keeps them from lining up in rows
    const near = (i: number) => ((((i * (k.length + k.charCodeAt(0)) * 0.6180339887 + 0.37) % 1) - 0.5) * (ROUNDED[k] ?? 0));
    const raw = column(this.l, k).map((v, i) => v + near(i));
    const sorted = raw.slice().sort();
    const log = LOG.has(k);
    const f = (x: number) => (log ? Math.log(Math.max(x, 1e-3)) : x);
    const s = { lo: f(quantile(sorted, 0.003)), hi: f(WILD.has(k) ? quantile(sorted, 0.998) : sorted[sorted.length - 1]), log };
    const ends: [number, number] = [clamp(unit(s, sorted[0]), -0.5, 0), clamp(unit(s, sorted[sorted.length - 1]), 1, 1.5)];
    line = { ...s, ends, at: Float32Array.from(raw, (v) => unit(s, v)) };
    this.#lines.set(k, line);
    return line;
  }
  #place(v: View): Placed {
    const [x, y] = [this.#line(v.x), this.#line(v.y)];
    const xy = new Float32Array(this.l.size * 2);
    for (let i = 0; i < this.l.size; i++) {
      xy[i * 2] = x.at[i];
      xy[i * 2 + 1] = y.at[i];
    }
    return { xy, x, y };
  }

  get dotBase() {
    return clamp((this.spin ? 1.7 : 1.9) * this.zoom ** 0.42, 1.7, 9);
  }
  /** Width of the largest points, in CSS pixels. */
  get dot() {
    return this.dotBase * 2.5;
  }

  setView(v: View) {
    if (v.x === this.view.x && v.y === this.view.y) return;
    this.#from = this.#to;
    this.#to = this.#place(v);
    this.view = v;
    this.hold();
    this.#t = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 0;
    this.#upload("a", this.#from.xy);
    this.#upload("b", this.#to.xy);
    Object.assign(this, { cx: 0.5, cy: 0.5, zoom: 1 });
    this.draw();
  }

  /** Dims everyone the test refuses. */
  filter(test: ((row: number) => boolean) | null) {
    for (let i = 0; i < this.#on.length; i++) this.#on[i] = !test || test(i) ? 1 : 0;
    this.#upload("on", this.#on);
    this.draw();
  }
  shown(i: number) {
    return this.#on[i] > 0.5;
  }

  #upload(name: string, data: Float32Array) {
    const gl = this.#gl;
    if (!gl) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#buf[name]);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
  }

  /** Where a point is on the canvas, in CSS pixels. */
  at(i: number): [number, number] {
    const b = this.box();
    const { xy } = this.#to;
    return [b.x + (xy[i * 2] - this.cx) * this.zoom * b.w, b.y - (xy[i * 2 + 1] - this.cy) * this.zoom * b.h];
  }
  toUnit(px: number, py: number): [number, number] {
    const b = this.box();
    return [(px - b.x) / (this.zoom * b.w) + this.cx, (b.y - py) / (this.zoom * b.h) + this.cy];
  }
  /** Middle and size of the area the points fill. */
  box() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const [l, t, r, b] = this.inset?.() ?? [w * 0.07, h * 0.07, w * 0.07, h * 0.07];
    return { x: (l + w - r) / 2, y: (t + h - b) / 2, w: Math.max(1, w - l - r), h: Math.max(1, h - t - b) };
  }
  /** Round values along an axis that are in sight, with their pixel. */
  ticks(axis: "x" | "y"): [number, number][] {
    const s = this.#to[axis];
    const across = axis === "x";
    const b = this.box();
    const pixel = (k: number) => (across ? b.x + (k - this.cx) * this.zoom * b.w : b.y - (k - this.cy) * this.zoom * b.h);
    const [from, to] = across
      ? [this.toUnit(0, 0)[0], this.toUnit(this.canvas.clientWidth, 0)[0]]
      : [this.toUnit(0, this.canvas.clientHeight)[1], this.toUnit(0, 0)[1]];
    const val = (k: number) => (s.log ? Math.exp(s.lo + k * (s.hi - s.lo)) : s.lo + k * (s.hi - s.lo));
    const [lo, hi] = [s.lo < 0 && !s.log ? val(from) : Math.max(0, val(from)), val(to)];
    const out: number[] = [];
    if (s.log && hi / Math.max(lo, 1e-9) > 6) {
      for (let p = 10 ** Math.floor(Math.log10(Math.max(lo, 1e-3))); p < hi; p *= 10) for (const m of [1, 2, 5]) out.push(p * m);
    } else {
      const raw = (hi - lo) / 5;
      const p = 10 ** Math.floor(Math.log10(raw));
      const step = [1, 2, 5, 10].map((m) => m * p).find((m) => m >= raw)!;
      for (let v = Math.ceil(lo / step) * step; v < hi; v += step) out.push(v);
    }
    return out.filter((v) => v > lo && v < hi).map((v) => [v, pixel(unit(s, v))]);
  }

  // Moving it feels like a map app: it stays under the fingers, gives way softly past its edges, glides on when let go
  // and comes back by itself when it was pulled too far.
  #glide = 0;
  #home = false; // made smaller than it may be: back to the middle
  /**
   * From where to where the middle may go: far enough to bring the last player well clear of the edge, however small the
   * map is, for some stand outside of what is shown at first. Close by, up to that player.
   */
  #range(axis: "x" | "y", zoom = this.zoom): [number, number] {
    const [lo, hi] = this.#to[axis].ends;
    const rest = 0.3 / Math.max(1, zoom);
    return this.#home ? [0.5, 0.5] : [Math.min(0.5, lo + rest), Math.max(0.5, hi - rest)];
  }
  /** Away from where everyone is in sight. */
  get away() {
    return this.zoom >= 1.3 || Math.max(Math.abs(this.cx - 0.5), Math.abs(this.cy - 0.5)) > 0.06;
  }
  /** Past an edge a step of `d` gets shorter the further out it already is. */
  #pull(at: number, d: number, [lo, hi]: [number, number]): number {
    const out = d < 0 ? lo - at : at - hi;
    return at + (out > 0 ? d / (2 + 8 * out * this.zoom) : d);
  }

  move(dx: number, dy: number) {
    const b = this.box();
    this.cx = this.#pull(this.cx, -dx / (b.w * this.zoom), this.#range("x"));
    this.cy = this.#pull(this.cy, dy / (b.h * this.zoom), this.#range("y"));
    this.draw();
  }
  zoomAt(factor: number, px: number, py: number) {
    const [ux, uy] = this.toUnit(px, py);
    const tight = (factor < 1 && this.zoom <= 1) || (factor > 1 && this.zoom >= DEEP);
    this.zoom = clamp(this.zoom * (tight ? factor ** 0.35 : factor), 0.7, DEEP * 1.3);
    const [vx, vy] = this.toUnit(px, py);
    this.cx += ux - vx;
    this.cy += uy - vy;
    this.draw();
  }
  /** Stops a glide: a finger is on the map. */
  hold() {
    this.#glide++;
    this.#home = false;
    this.#wheel = 0;
  }
  /** Let go at this speed, in pixels a millisecond; `px`, `py` is where the fingers were. */
  release(vx = 0, vy = 0, px = this.box().x, py = this.box().y) {
    const mine = ++this.#glide;
    this.#home ||= this.zoom < 0.97;
    let last = performance.now();
    if (still()) [vx, vy] = [0, 0];
    const step = (now: number) => {
      if (mine !== this.#glide || !this.canvas.isConnected) return;
      const dt = Math.min(40, Math.max(1, now - last));
      last = now;
      const b = this.box();
      const back = 1 - Math.exp(-dt / 90);
      // First to a size that is allowed, about the place where the fingers were
      const size = clamp(this.zoom, 1, DEEP);
      if (this.zoom !== size) {
        const [ux, uy] = this.toUnit(px, py);
        this.zoom = Math.abs(this.zoom / size - 1) < 0.002 ? size : this.zoom * (size / this.zoom) ** back;
        const [wx, wy] = this.toUnit(px, py);
        this.cx += ux - wx;
        this.cy += uy - wy;
      }
      const slow = Math.exp(-dt / 325);
      const glide = 325 * (1 - slow);
      let busy = this.zoom !== size;
      const along = (at: number, v: number, unit: number, [lo, hi]: [number, number]): [number, number] => {
        at -= (v * glide) / unit;
        v *= slow;
        const to = clamp(at, lo, hi);
        if (at !== to) {
          v *= Math.exp(-dt / 45);
          at = Math.abs(at - to) * Math.abs(unit) < 0.3 ? to : at + (to - at) * back;
        }
        if (Math.abs(v) < 0.015) v = 0;
        busy ||= v !== 0 || at !== clamp(at, lo, hi);
        return [at, v];
      };
      [this.cx, vx] = along(this.cx, vx, b.w * this.zoom, this.#range("x"));
      [this.cy, vy] = along(this.cy, vy, -b.h * this.zoom, this.#range("y"));
      this.draw();
      if (busy) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  #wheel = 0; // what a wheel or a double tap still has to zoom, as a logarithm
  /** Zooms about a place in a few pictures instead of at once. */
  ease(factor: number, px: number, py: number) {
    const left = this.#wheel;
    const mine = ++this.#glide;
    this.#wheel = clamp(Math.log(clamp(this.zoom * Math.exp(left) * factor, 1, DEEP) / this.zoom), -4, 4);
    this.#home = factor < 1 && this.zoom * Math.exp(this.#wheel) < 1.02;
    let last = performance.now();
    const step = (now: number) => {
      if (mine !== this.#glide || !this.canvas.isConnected) return;
      const dt = Math.min(40, Math.max(1, now - last));
      last = now;
      const part = still() || Math.abs(this.#wheel) < 0.003 ? this.#wheel : this.#wheel * (1 - Math.exp(-dt / 70));
      this.#wheel -= part;
      this.zoomAt(Math.exp(part), px, py);
      // Zooming out, it comes to the middle on the way and not at the end
      const [x, y] = [this.#range("x"), this.#range("y")];
      const back = 1 - Math.exp(-dt / 70);
      this.cx += (clamp(this.cx, ...x) - this.cx) * back;
      this.cy += (clamp(this.cy, ...y) - this.cy) * back;
      if (this.#wheel) requestAnimationFrame(step);
      else this.release();
    };
    requestAnimationFrame(step);
  }
  /** Glides to one player. */
  focus(i: number, zoom = 9) {
    this.picked = i;
    const { xy } = this.#to;
    const [x, y] = (["x", "y"] as const).map((axis, k) => {
      const [lo, hi] = this.#range(axis, zoom);
      return clamp(xy[i * 2 + k], lo, hi);
    });
    this.#glideTo([x, y, zoom], 900);
  }
  /** Glides back to where everyone is in sight. */
  reset() {
    this.#glideTo([0.5, 0.5, 1], 500);
  }
  #glideTo(to: [cx: number, cy: number, zoom: number], ms: number) {
    const from = [this.cx, this.cy, this.zoom];
    const start = performance.now();
    const mine = ++this.#glide;
    this.#wheel = 0;
    this.#home = false;
    const step = (now: number) => {
      if (mine !== this.#glide) return;
      const k = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : Math.min(1, (now - start) / ms);
      const e = 1 - (1 - k) ** 4;
      this.zoom = from[2] * (to[2] / from[2]) ** e;
      this.cx = from[0] + (to[0] - from[0]) * e;
      this.cy = from[1] + (to[1] - from[1]) * e;
      this.draw();
      if (k < 1 && this.canvas.isConnected) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  nearest(px: number, py: number, reach = 26): number {
    let best = -1;
    let d = reach * reach;
    const b = this.box();
    const { xy } = this.#to;
    for (let i = 0; i < this.l.size; i++) {
      if (!this.shown(i)) continue;
      const x = b.x + (xy[i * 2] - this.cx) * this.zoom * b.w;
      const y = b.y - (xy[i * 2 + 1] - this.cy) * this.zoom * b.h;
      const q = (x - px) ** 2 + (y - py) ** 2;
      if (q < d) [best, d] = [i, q];
    }
    return best;
  }

  draw() {
    this.#frame ||= requestAnimationFrame((now) => this.#paint(now));
  }

  #paint(now: number) {
    this.#frame = 0;
    const gl = this.#gl;
    const { canvas } = this;
    if (!gl || !canvas.isConnected || !this.#seen) {
      this.#last = 0;
      return;
    }
    // It sways slowly: 30 pictures a second look the same and cost a phone less
    if (this.spin && this.#t === 1 && this.#last && now - this.#last < 30) return this.draw();
    const dt = this.#last ? Math.min(50, now - this.#last) : 16;
    this.#last = now;
    if (this.#t < 1) this.#t = Math.min(1, this.#t + dt / 1100);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (this.spin) this.yaw = -0.25 + (still ? 0 : 0.17 * Math.sin(now / 5200)); // TR runs across and in depth: turned the other way, the best leave the picture
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const e = this.#t < 0.5 ? 4 * this.#t ** 3 : 1 - (-2 * this.#t + 2) ** 3 / 2;
    const u = this.#u;
    gl.uniform1f(u.t, e);
    gl.uniform1f(u.yaw, this.yaw);
    gl.uniform1f(u.dim, 0.05);
    gl.uniform1f(u.dot, this.dotBase * dpr);
    const b = this.box();
    const [cw, ch] = [canvas.clientWidth || 1, canvas.clientHeight || 1];
    gl.uniform2f(u.zoom, (this.zoom * b.w) / cw, (this.zoom * b.h) / ch);
    gl.uniform2f(u.shift, (b.x / cw) * 2 - 1, 1 - (b.y / ch) * 2);
    gl.uniform2f(u.mid, this.cx, this.cy);
    // Best players last, so they end up on top
    const top = Math.min(1000, this.l.size);
    gl.drawArrays(gl.POINTS, top, this.l.size - top);
    gl.drawArrays(gl.POINTS, 0, top);
    this.onDraw?.();
    if (this.#t < 1 || (this.spin && !still && !document.hidden)) this.draw();
    else this.#last = 0;
  }
}

const ROUNDED: Partial<Record<Stat, number>> = { p: 0.01, a: 0.1, vs: 0.1, lv: 1 };
/** Players whose rank is hidden. */
export const UNRANKED = "#ffffff";
const unit = (s: Scale, v: number) => ((s.log ? Math.log(Math.max(v, 1e-3)) : v) - s.lo) / (s.hi - s.lo || 1);
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function rgb(css: string): number[] {
  const m = css.match(/^#(\w\w)(\w\w)(\w\w)/);
  return m ? m.slice(1, 4).map((x) => parseInt(x, 16) / 255) : [0.8, 0.8, 0.8];
}

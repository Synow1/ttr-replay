import { esc } from "../duel";

// Small SVG charts that answer to a finger: drag to read a value.

export interface LineChart {
  title: string;
  sub?: string;
  points: [x: number, y: number][]; // NaN leaves a gap
  h?: number;
  dots?: [x: number, y: number][]; // the single values behind the line
  most?: number; // nothing above this is drawn: one very bad value would flatten the rest
  invert?: boolean; // smaller is better: put it on top
  zero?: boolean; // start the axis at zero
  whole?: boolean; // counts from 1: no halves and no zero on the axis
  log?: boolean; // for places: from 3000 to 1000 is as far as from 30 to 10
  step?: boolean;
  fmt(y: number): string;
  tick?(y: number): string;
  when(x: number): string;
  axis?(x: number): string;
}

function niceStep(span: number, parts: number): number {
  const raw = span / parts || 1;
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * p).find((m) => m >= raw) ?? raw;
}

/** Round numbers for an axis on which each step multiplies: as many as fit, at most five. */
function logTicks(lo: number, hi: number): number[] {
  for (const parts of [[1, 2, 5], [1, 3], [1]]) {
    const all: number[] = [];
    for (let e = Math.floor(Math.log10(lo)); 10 ** e <= hi * 10; e++) for (const m of parts) all.push(Number((m * 10 ** e).toPrecision(1)));
    const from = all.filter((v) => v <= lo * 1.0001).length - 1;
    const to = all.findIndex((v) => v >= hi * 0.9999);
    if (to - from < 5 || parts.length === 1) return all.slice(from, to + 1);
  }
  return [];
}

export function lineChart(el: HTMLElement, c: LineChart) {
  const pts = c.points.filter((p) => !Number.isNaN(p[1]));
  if (pts.length < 2) {
    el.innerHTML = "";
    return;
  }
  const W = Math.max(260, el.clientWidth);
  const H = c.h ?? 130;
  const [T, R, B] = [8, 8, 18];
  const inside = (y: number) => c.most == null || y <= c.most;
  const ys = [...pts, ...(c.dots || [])].map((p) => p[1]).filter(inside);
  let lo = c.zero ? 0 : Math.min(...ys);
  let hi = Math.max(...ys);
  if (hi === lo) hi = c.log && !c.whole ? lo * 1.5 : lo + 1;
  const log = c.log && hi / lo > 5;
  let ticks: number[] = [];
  if (log) {
    ticks = logTicks(lo, hi);
    [lo, hi] = [ticks[0], ticks[ticks.length - 1]];
  } else {
    const step = Math.max(c.whole ? 1 : 0, niceStep(hi - lo, 3));
    lo = Math.floor(lo / step) * step;
    hi = Math.ceil(hi / step) * step;
    for (let v = lo; v <= hi + step / 2; v += step) ticks.push(v);
    if (c.whole && !lo) lo = ticks[0] = 1;
  }
  const label = c.tick || c.fmt;
  const L = 10 + Math.max(...ticks.map((t) => label(t).length)) * 6;
  const [x0, x1] = [(c.dots || pts)[0][0], pts[pts.length - 1][0]];
  const X = (x: number) => L + ((x - x0) / (x1 - x0 || 1)) * (W - L - R);
  const Y = (y: number) => {
    const k = log ? Math.log(y / lo) / Math.log(hi / lo) : (y - lo) / (hi - lo);
    return T + (c.invert ? k : 1 - k) * (H - T - B);
  };
  const parts: [number, number][][] = [[]];
  for (const p of c.points) Number.isNaN(p[1]) ? parts.push([]) : parts[parts.length - 1].push(p);
  const way = (l: [number, number][]) => l.map(([x, y], i) => `${i ? (c.step ? `H${X(x).toFixed(1)}V` : `L${X(x).toFixed(1)} `) : `M${X(x).toFixed(1)} `}${Y(y).toFixed(1)}`).join("") + (l.length === 1 ? "h.1" : "");
  const lines = parts.filter((l) => l.length);
  const axis = c.axis || c.when;
  const last = pts[pts.length - 1];
  el.innerHTML = `<figure class="chart"><figcaption><span>${esc(c.title)}${c.sub ? ` <small>${esc(c.sub)}</small>` : ""}</span><span class="read"></span></figcaption>
    <svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(c.title)}">
      ${ticks.map((t) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}"/><text x="${L - 5}" y="${Y(t) + 3.5}" text-anchor="end">${esc(label(t))}</text>`).join("")}
      <text x="${L}" y="${H - 3}">${esc(axis(x0))}</text><text x="${W - R}" y="${H - 3}" text-anchor="end">${esc(axis(x1))}</text>
      ${(c.dots || []).filter((p) => inside(p[1])).map(([x, y]) => `<circle class="dot" cx="${X(x).toFixed(1)}" cy="${Y(y).toFixed(1)}" r="1.8"/>`).join("")}
      ${c.step || c.dots ? "" : `<path class="area" d="${lines.map((l) => `${way(l)}L${X(l[l.length - 1][0]).toFixed(1)} ${H - B}L${X(l[0][0]).toFixed(1)} ${H - B}Z`).join("")}"/>`}<path class="line" pathLength="1" d="${lines.map(way).join("")}"/><line class="cur" y1="${T}" y2="${H - B}"/><circle class="at" r="4.5"/>
    </svg></figure>`;
  const read = el.querySelector(".read")!;
  const cur = el.querySelector(".cur")!;
  const dot = el.querySelector(".at")!;
  const place = ([x, y]: [number, number], live: boolean) => {
    read.innerHTML = `<b>${esc(c.fmt(y))}</b> <small>${esc(c.when(x))}</small>`;
    for (const a of ["x1", "x2"]) cur.setAttribute(a, String(X(x)));
    cur.setAttribute("visibility", live ? "visible" : "hidden");
    dot.setAttribute("cx", String(X(x)));
    dot.setAttribute("cy", String(Y(y)));
  };
  place(last, false);
  const svg = el.querySelector("svg")!;
  const at = (e: PointerEvent) => {
    const r = svg.getBoundingClientRect();
    const want = x0 + ((((e.clientX - r.left) / r.width) * W - L) / (W - L - R)) * (x1 - x0);
    let best = pts[0];
    for (const p of pts) if (Math.abs(p[0] - want) < Math.abs(best[0] - want)) best = p;
    place(best, true);
  };
  svg.addEventListener("pointerdown", at);
  svg.addEventListener("pointermove", at);
  svg.addEventListener("pointerleave", () => place(last, false));
}

/** One player's shape over the average one's; 1 reaches the rim. */
export function radar(el: HTMLElement, labels: string[], me: number[], avg: number[]) {
  const n = labels.length;
  const at = (i: number, r: number): [number, number] => {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    return [100 + Math.cos(a) * r * 68, 92 + Math.sin(a) * r * 68];
  };
  const shape = (v: number[]) => v.map((x, i) => at(i, Math.max(0.04, Math.min(1.12, x))).map((q) => q.toFixed(1)).join(",")).join(" ");
  el.innerHTML = `<svg viewBox="0 0 200 178" role="img" aria-label="플레이 스타일">
    ${[0.33, 0.66, 1].map((r) => `<polygon class="web" points="${shape(labels.map(() => r))}"/>`).join("")}
    <polygon class="avg-shape" points="${shape(avg)}"/><polygon class="my-shape" points="${shape(me)}"/>
    ${labels.map((t, i) => {
      const [x, y] = at(i, 1.2);
      return `<text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="${Math.abs(x - 100) < 8 ? "middle" : x > 100 ? "start" : "end"}">${esc(t)}</text>`;
    }).join("")}</svg><p class="legend"><span><i class="me"></i>이 유저</span><span><i></i>랭크 평균</span></p>`;
}

export interface Bar {
  label: string;
  v: number;
  text: string;
  color?: string;
}
/** Columns side by side; touch one to read it. */
export function columns(el: HTMLElement, title: string, sub: string, bars: Bar[], axis: string[]) {
  const max = Math.max(...bars.map((b) => b.v), 1);
  el.innerHTML = `<figure class="chart"><figcaption><span>${esc(title)} <small>${esc(sub)}</small></span><span class="read"></span></figcaption>
    <div class="cols">${bars.map((b, i) => `<button data-i="${i}" aria-label="${esc(`${b.label} ${b.text}`)}"><i style="height:${Math.max(1, (b.v / max) * 100).toFixed(1)}%${b.color ? `;background:${b.color}` : ""}"></i></button>`).join("")}</div>
    <div class="cols-axis">${axis.map((t) => `<span>${esc(t)}</span>`).join("")}</div></figure>`;
  const read = el.querySelector(".read")!;
  const show = (i: number) => (read.innerHTML = bars[i] ? `<b>${esc(bars[i].text)}</b> <small>${esc(bars[i].label)}</small>` : "");
  const on = (e: Event) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-i]");
    if (b) show(Number(b.dataset.i));
  };
  for (const t of ["pointerdown", "pointerover", "focusin"]) el.firstElementChild!.addEventListener(t, on);
}

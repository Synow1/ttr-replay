import { getRankStyle } from "../directory";
import { loadLadder, STATS } from "./data";
import { esc, flag, num, rankBadge } from "./format";
import { clamp, LadderMap, VIEWS } from "./map";

// The map on its own page: drag, pinch, tap a point, or look someone up.

const GROUPS: [string, (r: string) => boolean][] = [
  ["X+", (r) => r === "x+"],
  ["X", (r) => r === "x"],
  ["U", (r) => r === "u"],
  ["SS", (r) => r === "ss"],
  ["S", (r) => /^s[+-]?$/.test(r)],
  ["A", (r) => r[0] === "a"],
  ["B", (r) => r[0] === "b"],
  ["C", (r) => r[0] === "c"],
  ["D", (r) => r[0] === "d"]
];

export async function mapPage(el: HTMLElement, query: URLSearchParams, alive: () => boolean) {
  el.innerHTML = `<div class="map-page"><canvas class="map-gl" aria-label="랭커 지도"></canvas><canvas class="map-ink" aria-hidden="true"></canvas>
    <div class="map-top"><div class="chips scroll views">${VIEWS.map((v, i) => `<button data-v="${i}" class="${i ? "" : "on"}">${v.label}</button>`).join("")}</div>
      <form class="map-find"><input type="search" placeholder="닉네임으로 찾기" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="지도에서 닉네임 찾기" /></form></div>
    <div class="map-side">${GROUPS.map(([g], i) => `<button data-g="${i}" style="--c:${getRankStyle(g.toLowerCase()).fg}" aria-pressed="false">${g}</button>`).join("")}</div>
    <div class="map-card" hidden></div><p class="map-hint">점 하나가 한 명 · 벌려서 확대, 눌러서 보기</p></div>`;
  const l = await loadLadder();
  if (!alive()) return;
  const gl = el.querySelector<HTMLCanvasElement>(".map-gl")!;
  const ink = el.querySelector<HTMLCanvasElement>(".map-ink")!;
  const card = el.querySelector<HTMLElement>(".map-card")!;
  const hint = el.querySelector<HTMLElement>(".map-hint")!;
  const map = new LadderMap(gl, l, false, [0.55, 0.56]);
  if (!map.ok) {
    el.innerHTML = `<div class="empty"><b>지도를 못 띄워요</b><p>이 브라우저가 WebGL2를 지원하지 않아요.</p><a class="btn" href="#/lb/league">랭킹 보기</a></div>`;
    return;
  }

  const g = ink.getContext("2d")!;
  map.onDraw = () => {
    const [w, h] = [ink.clientWidth, ink.clientHeight];
    const dpr = Math.min(devicePixelRatio || 1, 3);
    if (ink.width !== Math.round(w * dpr) || ink.height !== Math.round(h * dpr)) Object.assign(ink, { width: Math.round(w * dpr), height: Math.round(h * dpr) });
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const v = VIEWS[map.view];
    const foot = 86; // above the tab bar
    g.font = '11px "Gidole", sans-serif';
    g.lineWidth = 1;
    const show = (x: number) => (x >= 1000 ? num(x) : String(Number(x.toPrecision(3))));
    g.strokeStyle = "rgba(255,255,255,.055)";
    g.fillStyle = "rgba(255,255,255,.5)";
    g.beginPath();
    for (const [val, x] of map.ticks("x")) {
      g.moveTo(x, 0);
      g.lineTo(x, h);
      if (x > 40 && x < w - 70) g.fillText(show(val), x + 4, h - foot);
    }
    for (const [val, y] of map.ticks("y")) {
      g.moveTo(0, y);
      g.lineTo(w, y);
      if (y > 140 && y < h - 100) g.fillText(show(val), 10, y - 4);
    }
    g.stroke();
    g.fillStyle = "#ff9a3c";
    g.textAlign = "right";
    g.fillText(`${STATS[v.x.k].label} →`, w - 10, h - foot);
    g.textAlign = "left";
    g.fillText(`↑ ${STATS[v.y.k].label}`, 10, 124);

    // Names of the best players in sight, as many as fit
    const boxes: [number, number, number, number][] = [];
    const put = (i: number, strong: boolean) => {
      const [x, y] = map.at(i);
      if (x < 4 || x > w - 4 || y < 118 || y > h - 100) return false;
      g.font = strong ? '600 15px "Pretendard Variable", sans-serif' : '12px "Pretendard Variable", sans-serif';
      const tw = g.measureText(l.u[i]).width;
      const gap = 4 + map.dot / 2 + (strong ? 5 : 0);
      const bx = x + gap + tw > w - 50 ? x - tw - gap : x + gap;
      const b: [number, number, number, number] = [bx - 3, y - 9, tw + 6, 18];
      if (!strong && boxes.some((o) => b[0] < o[0] + o[2] && o[0] < b[0] + b[2] && b[1] < o[1] + o[3] && o[1] < b[1] + b[3])) return false;
      boxes.push(b);
      if (strong) {
        g.strokeStyle = "#fff";
        g.lineWidth = 2;
        g.beginPath();
        g.arc(x, y, map.dot / 2 + 4, 0, 7);
        g.stroke();
      }
      g.lineWidth = 3;
      g.strokeStyle = "rgba(0,0,0,.8)";
      g.strokeText(l.u[i], bx, y + 4);
      g.fillStyle = strong ? "#fff" : "rgba(255,255,255,.82)";
      g.fillText(l.u[i], bx, y + 4);
      return true;
    };
    if (map.picked >= 0) put(map.picked, true);
    const max = map.zoom < 1.4 ? 7 : 26;
    for (let i = 0, n = 0; i < l.size && n < max; i++) if (i !== map.picked && map.shown(i) && put(i, false)) n++;
  };
  map.draw();
  void document.fonts?.ready.then(() => map.draw());

  const pick = (i: number) => {
    map.picked = i;
    hint.hidden = true;
    card.hidden = i < 0;
    if (i >= 0)
      card.innerHTML = `<a href="#/u/${encodeURIComponent(l.u[i])}">${rankBadge(l.r[i])}<span><b>${flag(l.c[i])}${esc(l.u[i])}</b><small>세계 #${num(i + 1)} · ${num(l.a[i], 1)} APM · ${l.p[i].toFixed(2)} PPS</small></span><span class="val"><b>${num(l.tr[i])}</b><small>TR</small></span></a>`;
    map.draw();
  };

  // One finger drags, two pinch, a tap picks
  const down = new Map<number, [number, number]>();
  let moved = 0;
  let tapAt = 0;
  const spot = (e: PointerEvent | WheelEvent): [number, number] => {
    const r = ink.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  ink.addEventListener("pointerdown", (e) => {
    try {
      ink.setPointerCapture(e.pointerId);
    } catch {
      // the pointer is already gone
    }
    if (!down.size) moved = 0;
    down.set(e.pointerId, spot(e));
  });
  ink.addEventListener("pointermove", (e) => {
    const was = down.get(e.pointerId);
    if (!was) return;
    const now = spot(e);
    const other = [...down].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      const d = (p: [number, number]) => Math.hypot(p[0] - other[0], p[1] - other[1]);
      map.zoomAt(d(now) / Math.max(1, d(was)), (now[0] + other[0]) / 2, (now[1] + other[1]) / 2);
      map.move((now[0] - was[0]) / 2, (now[1] - was[1]) / 2);
      moved = 99;
    } else {
      map.move(now[0] - was[0], now[1] - was[1]);
      moved += Math.hypot(now[0] - was[0], now[1] - was[1]);
    }
    down.set(e.pointerId, now);
  });
  const up = (e: PointerEvent) => {
    if (!down.delete(e.pointerId) || down.size || moved > 8 || e.type === "pointercancel") return;
    const at = spot(e);
    const now = performance.now();
    if (now - tapAt < 320) {
      map.zoomAt(2.5, ...at);
      tapAt = 0;
      return;
    }
    tapAt = now;
    pick(map.nearest(...at));
  };
  ink.addEventListener("pointerup", up);
  ink.addEventListener("pointercancel", up);
  ink.addEventListener("wheel", (e) => {
    e.preventDefault();
    map.zoomAt(clamp(Math.exp(-e.deltaY / 400), 0.5, 2), ...spot(e));
  }, { passive: false });

  el.querySelectorAll<HTMLElement>("[data-v]").forEach((b) =>
    b.addEventListener("click", () => {
      el.querySelectorAll("[data-v]").forEach((x) => x.classList.toggle("on", x === b));
      map.setView(Number(b.dataset.v));
    })
  );
  const only = new Set<number>();
  el.querySelectorAll<HTMLElement>("[data-g]").forEach((b) =>
    b.addEventListener("click", () => {
      const i = Number(b.dataset.g);
      if (!only.delete(i)) only.add(i);
      b.setAttribute("aria-pressed", String(only.has(i)));
      const ranks = new Set(l.r.filter((r) => [...only].some((k) => GROUPS[k][1](r))));
      map.filter(only.size ? (row) => ranks.has(l.r[row]) : null);
    })
  );
  const find = (name: string) => {
    const i = l.row.get(name) ?? l.u.findIndex((u) => u.startsWith(name));
    if (i < 0) return false;
    pick(i);
    map.focus(i);
    return true;
  };
  const input = el.querySelector<HTMLInputElement>(".map-find input")!;
  el.querySelector(".map-find")!.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = input.value.trim().toLowerCase();
    if (!q) return;
    input.blur();
    if (find(q)) return;
    hint.hidden = false;
    hint.textContent = `${q}: 랭크 있는 유저 중에 없어요`;
  });
  const u = query.get("u");
  if (u) find(u);
}

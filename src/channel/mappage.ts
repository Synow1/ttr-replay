import { getRankStyle } from "../directory";
import { me } from "../me";
import { loadField, loadLadder, placeText, rowNumbers, stat, STAT_GROUPS, STATS, type Stat } from "./data";
import { among, esc, flag, num, placeTag, rankBadge, showStat } from "./format";
import { clamp, LadderMap, UNRANKED, VIEWS, type View } from "./map";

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
  ["D", (r) => r[0] === "d"],
  ["?", (r) => r === "z"]
];

// The axes chosen last, on this device
const AXES = "ttr-map-axes";
function lastView(): View {
  try {
    const [x, y] = (localStorage.getItem(AXES) || "").split(",") as Stat[];
    if (STATS[x] && STATS[y] && x !== y) return { x, y };
  } catch {
    // no storage here
  }
  return VIEWS[0];
}

/** The name of an axis; pressing it opens the list to choose from. */
const axis = (side: "x" | "y") => `<label class="map-axis ${side}"><b></b><select aria-label="${side === "x" ? "가로축" : "세로축"}">${STAT_GROUPS
  .map(([name, keys]) => `<optgroup label="${name}">${keys.map((k) => `<option value="${k}">${STATS[k].label}${STATS[k].hint ? ` · ${STATS[k].hint}` : ""}</option>`).join("")}</optgroup>`)
  .join("")}</select></label>`;

export async function mapPage(el: HTMLElement, query: URLSearchParams, alive: () => boolean) {
  el.innerHTML = `<div class="map-page"><canvas class="map-gl" aria-label="랭커 지도"></canvas><canvas class="map-ink" aria-hidden="true"></canvas>
    <div class="map-top"><div class="chips scroll views">${VIEWS.map((v, i) => `<button data-v="${i}">${v.label}</button>`).join("")}</div>
      <form class="map-find"><input type="search" placeholder="닉네임으로 찾기" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="지도에서 닉네임 찾기" /><button type="button" class="map-all" hidden>전체</button></form>${axis("y")}</div>${axis("x")}
    <div class="map-side">${GROUPS.map(([g], i) => `<button data-g="${i}" style="--c:${g === "?" ? UNRANKED : getRankStyle(g.toLowerCase()).fg}" aria-pressed="false">${g}</button>`).join("")}</div>
    <div class="map-card" hidden></div><p class="map-hint">${matchMedia("(hover: hover)").matches ? "휠로 확대" : "벌려서 확대"}, 점을 눌러서 보기<br />주황색 축 이름을 누르면 바꿀 수 있어요</p></div>`;
  // Enter may come before the players do; it then counts once they are there
  let sent = false;
  let search = () => void (sent = true);
  el.querySelector(".map-find")!.addEventListener("submit", (e) => {
    e.preventDefault();
    search();
  });
  const [l, ranked] = await Promise.all([loadField(), loadLadder()]);
  if (!alive()) return;
  const gl = el.querySelector<HTMLCanvasElement>(".map-gl")!;
  const ink = el.querySelector<HTMLCanvasElement>(".map-ink")!;
  const card = el.querySelector<HTMLElement>(".map-card")!;
  const hint = el.querySelector<HTMLElement>(".map-hint")!;
  const map = new LadderMap(gl, l, false, lastView());
  if (!map.ok) {
    el.innerHTML = `<div class="empty"><b>지도를 못 띄워요</b><p>이 브라우저가 WebGL2를 지원하지 않아요.</p><a class="btn" href="#/lb/league">랭킹 보기</a></div>`;
    return;
  }

  // The points stay clear of the search box, the rank buttons, the axis and the tab bar, wherever a phone puts them
  let room: [number, number, number, number] = [40, 116, 60, 116];
  const measure = (): boolean => {
    const r = ink.getBoundingClientRect();
    if (!r.height) return false;
    const was = room.join();
    const top = el.querySelector(".map-axis.y")!.getBoundingClientRect().bottom - r.top;
    const bar = Math.min(r.height, document.querySelector(".tabbar")!.getBoundingClientRect().top - r.top); // below the page while typing
    const side = el.querySelector(".map-side")!.getBoundingClientRect().left - r.left || r.width;
    room = [40, top + 10, r.width - side + 10, r.height - bar + 34];
    el.querySelector<HTMLElement>(".map-page")!.style.setProperty("--floor", `${r.height - bar + 34}px`);
    return room.join() !== was;
  };
  measure();
  const resized = new ResizeObserver(() => {
    measure();
    map.draw();
  });
  resized.observe(ink);
  map.inset = () => room;

  const g = ink.getContext("2d")!;
  const all = el.querySelector<HTMLElement>(".map-all")!;
  all.addEventListener("click", () => map.reset());
  const own = l.row.get(me()) ?? -1;
  map.onDraw = () => {
    all.hidden = map.zoom < 1.3;
    if (measure()) return map.draw(); // the browser moved its own bars
    const [w, h] = [ink.clientWidth, ink.clientHeight];
    const dpr = Math.min(devicePixelRatio || 1, 3);
    if (ink.width !== Math.round(w * dpr) || ink.height !== Math.round(h * dpr)) Object.assign(ink, { width: Math.round(w * dpr), height: Math.round(h * dpr) });
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const foot = room[3] - 18; // axis numbers, just above the tab bar
    const head = room[1] - 8;
    const end = el.querySelector<HTMLElement>(".map-axis.x")!.offsetLeft;
    g.font = '11px "Gidole", sans-serif';
    g.lineWidth = 1;
    const show = (x: number) => (x >= 1000 ? num(x) : String(Number(x.toPrecision(3))));
    g.strokeStyle = "rgba(255,255,255,.055)";
    g.fillStyle = "rgba(255,255,255,.5)";
    g.beginPath();
    for (const [val, x] of map.ticks("x")) {
      g.moveTo(x, 0);
      g.lineTo(x, h);
      if (x > 40 && x < end - 44) g.fillText(show(val), x + 4, h - foot);
    }
    for (const [val, y] of map.ticks("y")) {
      g.moveTo(0, y);
      g.lineTo(w, y);
      if (y > head + 12 && y < h - room[3] + 4) g.fillText(show(val), 10, y - 4);
    }
    g.stroke();

    // Names of the best players in sight, as many as fit
    const boxes: [number, number, number, number][] = [];
    const put = (i: number, strong: boolean) => {
      const [x, y] = map.at(i);
      if (x < 4 || x > w - 4 || y < head + 2 || y > h - room[3] + 6) return false;
      g.font = strong ? '600 15px "Pretendard Variable", sans-serif' : '12px "Pretendard Variable", sans-serif';
      const tw = g.measureText(l.u[i]).width;
      const gap = 4 + map.dot / 2 + (strong ? 5 : 0);
      const bx = x + gap + tw > w - room[2] ? x - tw - gap : x + gap;
      const b: [number, number, number, number] = [bx - 3, y - 9, tw + 6, 18];
      if (!strong && boxes.some((o) => b[0] < o[0] + o[2] && o[0] < b[0] + b[2] && b[1] < o[1] + o[3] && o[1] < b[1] + b[3])) return false;
      boxes.push(b);
      if (strong) {
        // The point itself too: among the others in the middle ranks it would not be seen
        g.fillStyle = l.r[i] === "z" ? UNRANKED : getRankStyle(l.r[i]).fg;
        g.strokeStyle = "#000";
        g.lineWidth = 1;
        g.beginPath();
        g.arc(x, y, map.dot / 2 + 1, 0, 7);
        g.fill();
        g.stroke();
        g.strokeStyle = "#fff";
        g.lineWidth = 2;
        g.beginPath();
        g.arc(x, y, map.dot / 2 + 4, 0, 7);
        g.stroke();
        boxes.push([x - map.dot / 2 - 6, y - map.dot / 2 - 6, map.dot + 12, map.dot + 12]);
      }
      g.lineWidth = 3;
      g.strokeStyle = "rgba(0,0,0,.8)";
      g.strokeText(l.u[i], bx, y + 4);
      g.fillStyle = strong ? "#fff" : "rgba(255,255,255,.82)";
      g.fillText(l.u[i], bx, y + 4);
      return true;
    };
    if (map.picked >= 0) put(map.picked, true);
    if (own >= 0 && own !== map.picked) put(own, true);
    const max = map.zoom < 1.4 ? 7 : 26;
    for (let i = 0, n = 0; i < l.size && n < max; i++) if (i !== map.picked && i !== own && map.shown(i) && put(i, false)) n++;
  };
  map.draw();
  void document.fonts?.ready.then(() => map.draw());

  /** The picked player, with the two numbers this view is about. */
  const tell = () => {
    const i = map.picked;
    card.hidden = i < 0;
    if (i < 0) return;
    const me = rowNumbers(l, i);
    const v = map.view;
    const cell = (k: Stat) => {
      const x = stat(me, k);
      return `<div><small>${STATS[k].label}</small><b>${showStat(k, x)}</b>${among(ranked, k, k === "rd" ? 0 : x)}</div>`;
    };
    card.innerHTML = `<a href="#/u/${encodeURIComponent(l.u[i])}">${rankBadge(l.r[i])}<span><b>${flag(l.c[i])}${esc(l.u[i])}</b><small>${l.r[i] === "z" ? `세계 ${placeText(l, i)}위` : placeTag(l.place[i])} · ${num(l.tr[i])} TR</small></span><i class="go">프로필</i></a><div class="map-nums">${cell(v.x)}${cell(v.y)}</div>`;
  };
  /** Moves the map just as far as the card would cover the picked point. */
  const uncover = () => {
    if (map.picked < 0) return;
    const y = map.at(map.picked)[1];
    const lid = card.offsetTop - 28;
    if (y > lid && y < ink.clientHeight) map.move(0, lid - y);
  };
  const pick = (i: number) => {
    map.picked = i;
    hint.hidden = true;
    tell();
    uncover();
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
    map.hold();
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

  const axes = { x: el.querySelector<HTMLSelectElement>(".map-axis.x select")!, y: el.querySelector<HTMLSelectElement>(".map-axis.y select")! };
  const named = () => {
    const v = map.view;
    axes.x.value = v.x;
    axes.y.value = v.y;
    axes.x.previousElementSibling!.textContent = `${STATS[v.x].label} →`;
    axes.y.previousElementSibling!.textContent = `↑ ${STATS[v.y].label}`;
    el.querySelectorAll<HTMLElement>("[data-v]").forEach((b) => {
      const on = VIEWS[Number(b.dataset.v)].x === v.x && VIEWS[Number(b.dataset.v)].y === v.y;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    });
  };
  const turn = (v: View) => {
    if (v.x === map.view.x && v.y === map.view.y) return map.reset();
    map.setView(v);
    try {
      localStorage.setItem(AXES, `${v.x},${v.y}`);
    } catch {
      // only not remembered
    }
    named();
    tell();
    uncover();
  };
  el.querySelectorAll<HTMLElement>("[data-v]").forEach((b) => b.addEventListener("click", () => turn(VIEWS[Number(b.dataset.v)])));
  // Choosing what the other axis already shows swaps the two
  axes.x.addEventListener("change", () => turn({ x: axes.x.value as Stat, y: axes.x.value === map.view.y ? map.view.x : map.view.y }));
  axes.y.addEventListener("change", () => turn({ y: axes.y.value as Stat, x: axes.y.value === map.view.x ? map.view.y : map.view.x }));
  named();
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
  const find = (name: string, zoom = 9) => {
    const i = l.row.get(name) ?? l.u.findIndex((u) => u.startsWith(name));
    if (i < 0) return false;
    if (only.size && !map.shown(i)) {
      only.clear();
      el.querySelectorAll("[data-g]").forEach((b) => b.setAttribute("aria-pressed", "false"));
      map.filter(null);
    }
    pick(i);
    map.focus(i, zoom);
    return true;
  };
  const input = el.querySelector<HTMLInputElement>(".map-find input")!;
  search = () => {
    const q = input.value.trim().toLowerCase();
    if (!q) return;
    input.blur();
    if (!find(q)) miss(q);
  };
  const miss = (q: string) => {
    pick(-1);
    hint.hidden = false;
    hint.textContent = `'${q}'은(는) 지도에 없어요. TR이 있는 유저만 나와요.`;
  };
  const u = query.get("u");
  if (sent) search();
  else if (u && !find(u, 3)) miss(u);
}

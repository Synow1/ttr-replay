import { extractReplayId } from "../presets";
import { loadField, loadKnown, stars } from "./data";
import { cleanName, everyone, find, ladderRow, near } from "./find";
import { avatar, esc, num, rankBadge } from "./format";
import { PC } from "./page";

// Beside the page on a computer: a search box that is always there, and the favourites. On a phone neither is shown.

const box = document.querySelector<HTMLElement>(".side-find")!;
const input = box.querySelector("input")!;
const out = box.querySelector<HTMLElement>(".side-found")!;
const favs = document.querySelector<HTMLElement>(".side-fav")!;
const enc = encodeURIComponent;

let turn = 0; // of the drawings: one that waited for the players may be too late
let at = 0; // the marked line
const lines = () => [...out.querySelectorAll<HTMLAnchorElement>("a[href]")];
const point = () => lines().forEach((a, i) => a.classList.toggle("at", i === at));

async function draw(): Promise<void> {
  const mine = ++turn;
  const raw = input.value.trim();
  at = 0;
  if (!raw) return void (out.hidden = true);
  const id = /^([0-9a-f]{12}|[0-9a-f]{24})$/i.test(raw) ? raw : /R:|[?&]r=/i.test(raw) ? extractReplayId(raw) : null;
  const [l, others, known] = await everyone();
  if (mine !== turn) return;
  const q = id && id !== raw ? "" : cleanName(raw); // a bare ID may be a nickname just as well
  const hits = q ? find(l, others, q, 7) : [];
  const meant = q && hits.length < 3 ? near(l, others, q).filter((u) => !hits.includes(u)) : [];
  const open = q.length >= 3 && hits[0] !== q ? `<a class="side-open" href="#/u/${enc(q)}"><b>${esc(q)}</b> 테트리오에서 찾아보기</a>` : "";
  out.innerHTML = `${id ? `<a class="side-open" href="#/match/${enc(id)}"><b>▶ 리플레이 열기</b> ${esc(id)}</a>` : ""}<ol class="rows">${[...hits, ...meant].map((u) => ladderRow(l, known, u)).join("")}</ol>${open}`;
  out.hidden = !out.querySelector("a");
  point();
}
const close = () => {
  turn++;
  out.hidden = true;
};

input.addEventListener("focus", () => void draw().catch(close));
input.addEventListener("input", () => void draw().catch(close));
input.addEventListener("keydown", (e) => {
  if (e.isComposing) return;
  const n = lines().length;
  if (e.key === "Escape") {
    input.value = "";
    input.blur();
  } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !out.hidden && n) {
    e.preventDefault();
    at = (at + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
    point();
  }
});
box.addEventListener("submit", async (e) => {
  e.preventDefault();
  const marked = at;
  if (out.hidden) await draw().catch(close); // Enter came before the players did
  const a = lines()[marked] ?? lines()[0];
  if (!a || !input.value.trim()) return;
  input.value = "";
  input.blur();
  close();
  location.hash = a.hash;
});
box.addEventListener("focusout", (e) => box.contains(e.relatedTarget as Node | null) || close());
out.addEventListener("click", (e) => {
  if (e.ctrlKey || e.metaKey || e.shiftKey || !(e.target as Element).closest("a")) return;
  input.value = "";
  close();
});
addEventListener("keydown", (e) => {
  if (e.code !== "Slash" || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || !PC.matches) return;
  if ((e.target as Element).closest?.("input, select, textarea")) return;
  e.preventDefault();
  input.focus();
  input.select();
});

let drawn = "";
/** The favourites as they are now, the one whose page is open marked. */
export async function drawFavs() {
  if (!PC.matches) return;
  const here = location.hash;
  const show = (line: (u: string) => string) => {
    const now = stars().map((u) => `<a href="#/u/${enc(u)}" class="${here === `#/u/${enc(u)}` ? "on" : ""}">${line(u)}</a>`).join("");
    favs.hidden = !now;
    if (now !== drawn) favs.querySelector("div")!.innerHTML = drawn = now;
  };
  if (!drawn) show((u) => `<b>${esc(u)}</b>`);
  try {
    const [l, known] = await Promise.all([loadField(), loadKnown()]);
    if (here !== location.hash) return; // drawn again by then
    show((u) => {
      const i = l.row.get(u);
      const k = known.get(u);
      const tr = i === undefined ? k?.tr ?? 0 : l.tr[i];
      return `${avatar(k || { i: i === undefined ? "" : l.id(i) })}<b>${esc(u)}</b>${tr > 0 ? `${rankBadge(i === undefined ? k!.r : l.r[i])}<small>${num(tr)}</small>` : ""}`;
    });
  } catch {
    // the names alone, then
  }
}
// How much the scroll bar and the room kept for it take: 100vw counts that in
const measure = () => document.documentElement.style.setProperty("--bar", `${innerWidth - document.body.getBoundingClientRect().width}px`);
new ResizeObserver(measure).observe(document.body); // also when the bar comes or goes
addEventListener("ttr-stars", () => void drawFavs());
PC.addEventListener("change", () => void drawFavs());

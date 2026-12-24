import { boardPage, BOARDS } from "./lists";
import { achOnePage, achPage, homePage, leaguePage, searchPage, vsPage } from "./pages";
import { userPage } from "./user";

// Pages by address: #/lb/league, #/u/name, …  Going back shows the page as it was left.

const main = document.getElementById("main")!;
const TITLES: Record<string, string> = { lb: "랭킹", search: "검색", ach: "업적", league: "테트라 리그", vs: "비교" };

interface Shown {
  hash: string;
  el: HTMLElement;
  y: number;
  ready: boolean;
}
const trail: Shown[] = [];

function parse(hash: string) {
  const [path, q = ""] = hash.replace(/^#\/?/, "").split("?");
  const [page, a = "", b = ""] = path.split("/").map((s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  });
  return { page, a, b, q };
}

function mark(hash: string) {
  const { page, a } = parse(hash);
  const tab = page === "u" || page === "vs" ? "search" : page === "league" ? "lb" : page || "home";
  document.querySelectorAll<HTMLElement>(".tabbar a").forEach((x) => {
    const on = x.dataset.tab === tab;
    x.classList.toggle("on", on);
    if (on) x.setAttribute("aria-current", "page");
    else x.removeAttribute("aria-current");
  });
  document.title = `${page === "u" ? a : TITLES[page] || "테트라 채널"} — 비공식 TETR.IO 모바일`;
}

function render(el: HTMLElement, hash: string, alive: () => boolean): Promise<void> {
  const { page, a, b, q } = parse(hash);
  switch (page) {
    case "lb":
      return boardPage(el, BOARDS.some(([k]) => k === a) ? a : "league", new URLSearchParams(q), alive);
    case "u":
      return a ? userPage(el, a, alive) : searchPage(el, alive);
    case "search":
      return searchPage(el, alive);
    case "league":
      return leaguePage(el, alive);
    case "ach":
      return /^\d+$/.test(a) ? achOnePage(el, Number(a), alive) : achPage(el, alive);
    case "vs":
      return vsPage(el, a, b, alive);
    default:
      return homePage(el, alive);
  }
}

async function go() {
  const hash = location.hash;
  // An old link to a replay, typed or tapped while this page is open
  if (hash && !hash.startsWith("#/")) {
    location.replace(`watch.html${hash}`);
    return;
  }
  mark(hash);
  const before = trail[trail.length - 2];
  if (before?.hash === hash && before.ready) {
    trail.pop();
    main.replaceChildren(before.el);
    scrollTo(0, before.y);
    return;
  }
  if (before?.hash === hash) trail.splice(-2);
  const me: Shown = { hash, el: document.createElement("div"), y: 0, ready: false };
  trail.push(me);
  if (trail.length > 8) trail.shift();
  main.replaceChildren(me.el);
  scrollTo(0, 0);
  const alive = () => trail[trail.length - 1] === me;
  try {
    await render(me.el, hash, alive);
    me.ready = alive();
  } catch (err) {
    console.error(err);
    if (!alive()) return;
    me.el.innerHTML = `<div class="empty"><b>불러오지 못했어요</b><p>인터넷 연결을 확인하고 다시 눌러 주세요.</p><button class="btn">다시 시도</button></div>`;
    me.el.querySelector("button")!.addEventListener("click", () => {
      trail.pop();
      void go();
    });
  }
}
addEventListener("scroll", () => {
  const top = trail[trail.length - 1];
  if (top) top.y = scrollY;
}, { passive: true });
// Pictures that do not exist leave the initials behind them
addEventListener("error", (e) => {
  const t = e.target;
  if (t instanceof HTMLImageElement && "pic" in t.dataset) {
    if (t.className === "ban") t.parentElement?.classList.remove("banner");
    t.remove();
  }
}, true);
addEventListener("hashchange", () => void go());
history.scrollRestoration = "manual";
void go();

import { APP } from "../app";
import { noPicture } from "../identicon";
import { getAvatarUrl } from "../directory";
import { boardPage, BOARDS } from "./lists";
import { achOnePage, achPage, homePage, leaguePage, PAD, searchPage, vsPage } from "./pages";
import { mapPage } from "./mappage";
import { userPage } from "./user";

// Pages by address: #/lb/league, #/u/name, …  Going back shows the page as it was left.

const main = document.getElementById("main")!;
const TITLES: Record<string, string> = { lb: "랭킹", search: "검색", ach: "업적", league: "테트라 리그", vs: "비교", map: "랭커 지도" };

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
  const tab = page === "u" || page === "vs" ? "search" : page === "league" || page === "map" ? "lb" : page || "home";
  document.querySelectorAll<HTMLElement>(".tabbar a").forEach((x) => {
    const on = x.dataset.tab === tab;
    x.classList.toggle("on", on);
    if (on) {
      x.setAttribute("aria-current", "page");
      x.parentElement!.style.setProperty("--at", String([...x.parentElement!.querySelectorAll<HTMLElement>("a")].indexOf(x)));
    }
    else x.removeAttribute("aria-current");
  });
  document.documentElement.dataset.page = page || "home";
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
    case "map":
      return mapPage(el, new URLSearchParams(q), alive);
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

/** Swaps the page; where the browser can, the tapped name and picture glide to their new place. */
function swap(change: () => void, who: string) {
  const start = (document as any).startViewTransition as undefined | ((f: () => void) => { finished: Promise<void>; ready: Promise<void> });
  if (!start || matchMedia("(prefers-reduced-motion: reduce)").matches || !main.firstElementChild) {
    change();
    return;
  }
  const marked: HTMLElement[] = [];
  const point = () => {
    if (!who || main.querySelector(".hero")) return; // the profile's own styles name its parts
    const a = [...main.querySelectorAll<HTMLElement>(`.row > a, .pod > a`)].find((x) => {
      const r = x.getBoundingClientRect();
      return x.getAttribute("href") === `#/u/${encodeURIComponent(who)}` && r.bottom > 0 && r.top < innerHeight;
    });
    for (const [sel, name] of [[".who b, .name", "player-name"], [".ava", "player-pic"]] as const) {
      const part = a?.querySelector<HTMLElement>(sel);
      if (!part) continue;
      part.style.setProperty("view-transition-name", name);
      marked.push(part);
    }
  };
  const clear = () => marked.splice(0).forEach((x) => x.style.removeProperty("view-transition-name"));
  point();
  const t = start.call(document, () => {
    clear();
    change();
    point();
  });
  t.ready.catch(() => {}); // skipped when the next page comes first
  t.finished.catch(() => {}).then(clear);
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
    const { page, a } = parse(trail.pop()!.hash);
    const { y } = before; // swapping scrolls, which would overwrite it
    swap(() => {
      main.replaceChildren(before.el);
      scrollTo(0, y);
    }, page === "u" ? a : "");
    return;
  }
  if (before?.hash === hash) trail.splice(-2);
  const me: Shown = { hash, el: document.createElement("div"), y: 0, ready: false };
  trail.push(me);
  if (trail.length > 8) trail.shift();
  const alive = () => trail[trail.length - 1] === me;
  const { page, a } = parse(hash);
  let work = Promise.resolve();
  const show = new Promise<void>((shown) =>
    swap(() => {
      main.replaceChildren(me.el);
      scrollTo(0, 0);
      if (alive()) work = render(me.el, hash, alive);
      work.catch(() => {}); // reported below
      shown();
    }, page === "u" ? a : "")
  );
  try {
    await show;
    await work;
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
// Players without a picture get the pattern TETR.IO gives them; other pictures that do not exist go
addEventListener("error", (e) => {
  const t = e.target;
  if (t instanceof HTMLImageElement && "pic" in t.dataset) {
    if (noPicture(t)) return;
    if (t.className === "ban") // no banner after all
      t.parentElement?.classList.remove("banner");
    t.remove();
  }
}, true);
addEventListener("hashchange", () => void go());
// Profile pictures come from tetr.io. Where they cannot be shown, lists do without the column.
const PICS = "ttr_ch_pics";
const pics = (on: boolean) => {
  document.documentElement.classList.toggle("pics", on);
  try {
    localStorage.setItem(PICS, on ? "1" : "");
  } catch {
    // asked again next time
  }
};
try {
  if (localStorage.getItem(PICS)) document.documentElement.classList.add("pics");
} catch {
  // private mode
}
const probe = new Image();
probe.onload = () => pics(true);
probe.onerror = () => pics(false);
probe.src = getAvatarUrl({ id: "5e9d4eec530bc13f9fdcd2c0" });

if (APP) {
  // The app can also show TETR.IO itself, with buttons to play by touch
  document.documentElement.classList.add("app");
  const tab = document.createElement("button");
  tab.innerHTML = `${PAD}플레이`;
  tab.addEventListener("click", () => APP!.play());
  document.querySelector(".tabbar")!.append(tab);
}

history.scrollRestoration = "manual";
void go();

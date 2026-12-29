import "../flags";
import { APP } from "../app";
import { noPicture } from "../identicon";
import { getAvatarUrl, markRankIconReady } from "../directory";
import { newer, onNewLadder } from "./data";
import { newBuild, pullToRenew } from "./fresh";
import { boardPage, BOARDS } from "./lists";
import { achOnePage, achPage } from "./achieve";
import { homePage, PAD } from "./home";
import { leaguePage } from "./league";
import { mapPage } from "./mappage";
import { matchPage } from "./matchpage";
import { extractReplayId } from "../presets";
import { admitSlow, failure, PC, type Page } from "./page";
import { searchPage } from "./search";
import { drawFavs } from "./side";
import { userPage } from "./user";
import { vsPage } from "./versus";

// Pages by address: #/lb/league, #/u/name, …  Going back shows the page as it was left: the last few are kept as they
// are, and what an older one looked like is remembered by the number each entry of the browser's history gets, which
// also outlives a visit to the viewer (a document of its own).

const main = document.getElementById("main")!;
const TITLES: Record<string, string> = { lb: "랭킹", search: "검색", ach: "업적", league: "테트라 리그", vs: "비교", map: "랭커 지도", match: "경기" };

interface Shown {
  n: number; // the history entry's
  under: number; // the entry below it when it was opened, 0 for none
  hash: string;
  el: HTMLElement;
  y: number;
  settling: boolean; // still on its way to where it was left
  ready: boolean;
  failed: boolean;
  page: Page;
}
let top: Shown | null = null;
const shown = new Map<number, Shown>();

type Left = Pick<Shown, "under" | "hash" | "y"> & Pick<Page, "state">;
const MEMORY = "ttr_ch_back";
let count = 0;
let left = new Map<number, Left>();
try {
  const d = JSON.parse(sessionStorage.getItem(MEMORY) || "{}");
  count = d.count || 0;
  left = new Map(d.left);
} catch {
  // the first visit, or private mode
}
/** Notes how the open page is being left. */
function remember() {
  if (!top) return;
  left.delete(top.n);
  left.set(top.n, { under: top.under, hash: top.hash, y: top.y, state: top.page.state });
  if (left.size > 40) left.delete(left.keys().next().value!);
  try {
    sessionStorage.setItem(MEMORY, JSON.stringify({ count, left: [...left] }));
  } catch {
    // lasts until the viewer is opened
  }
}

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
  const tab = page === "u" || page === "vs" || page === "match" ? "search" : page === "league" || page === "map" ? "lb" : page || "home";
  const all = [...document.querySelectorAll<HTMLElement>(".tabbar > a:not(.logo)")];
  all.forEach((x) => {
    const on = x.classList.contains("pc") ? x.dataset.side === page : x.dataset.tab === tab;
    x.classList.toggle("on", on);
    if (on) x.setAttribute("aria-current", "page");
    else x.removeAttribute("aria-current");
    if (on && x.dataset.tab) x.parentElement!.style.setProperty("--at", String(all.filter((a) => !a.classList.contains("pc")).indexOf(x)));
  });
  void drawFavs();
  document.documentElement.dataset.page = page || "home";
  document.title = page ? `${page === "u" ? a : TITLES[page] || "없는 페이지"} · TTR Mobile` : "TTR Mobile · 비공식 TETR.IO 채널";
}

function render(el: HTMLElement, hash: string, to: Page): Promise<void> {
  const { page, a, b, q } = parse(hash);
  switch (page) {
    case "lb":
      return boardPage(el, BOARDS.some(([k]) => k === a) ? a : "league", new URLSearchParams(q), to);
    case "u":
      return a ? userPage(el, a, to) : searchPage(el, to);
    case "search":
      return searchPage(el, to);
    case "map":
      return mapPage(el, new URLSearchParams(q), to.alive);
    case "league":
      return leaguePage(el, to);
    case "ach":
      return /^\d+$/.test(a) ? achOnePage(el, Number(a), new URLSearchParams(q).get("u") ?? "", to) : achPage(el, to);
    case "match":
      return matchPage(el, a, new URLSearchParams(q), to);
    case "vs":
      return vsPage(el, a, b, to);
    default:
      return homePage(el, to);
  }
}

interface Transition {
  finished: Promise<void>;
  ready: Promise<void>;
  skipTransition(): void;
}
let moving: Transition | null = null;
// While pages change, the page underneath takes no taps: the first touch ends the change. A mouse has pressed on the
// picture above by then, so its click is passed on.
let cut = false;
addEventListener("pointerdown", () => {
  cut = !!moving;
  moving?.skipTransition();
  moving = null;
}, true);
addEventListener("click", (e) => {
  if (cut && e.target === document.documentElement) document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("a, button, label, input")?.click();
  cut = false;
}, true);

/** Swaps the page; where the browser can, the tapped name and picture glide to their new place. */
function swap(change: () => void, who: string) {
  const start = (document as any).startViewTransition as undefined | ((f: () => void) => Transition);
  if (!start || matchMedia("(prefers-reduced-motion: reduce)").matches || !main.firstElementChild) {
    change();
    return;
  }
  const marked: HTMLElement[] = [];
  const point = () => {
    if (!who || main.querySelector(".hero")) return; // the profile's own styles name its parts
    const a = [...main.querySelectorAll<HTMLElement>(".row > a")].find((x) => {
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
  const t = (moving = start.call(document, () => {
    clear();
    change();
    point();
  }));
  t.ready.catch(() => {}); // skipped when the next page comes first
  t.finished.catch(() => {}).then(() => {
    clear();
    if (moving === t) moving = null;
  });
}

const nameIn = (hash: string) => {
  const { page, a } = parse(hash);
  return page === "u" ? a : "";
};

/** Shows the page of the current history entry. A new entry lies on top of the page now open, unless told otherwise. */
function go(under = top?.n ?? 0) {
  const hash = location.hash || "#/";
  // An old link to a replay, typed or tapped while this page is open
  if (!hash.startsWith("#/")) {
    const id = extractReplayId(hash.slice(1));
    location.replace(id ? `#/match/${encodeURIComponent(id)}` : "#/");
    return;
  }
  remember();
  let n: number | undefined = history.state?.n;
  if (!n) history.replaceState({ n: (n = ++count) }, "");
  mark(hash);
  void lookForNews();
  const was = shown.get(n);
  if (was?.hash === hash && (was.ready || was.page.refresh)) {
    const who = nameIn(top!.hash);
    const { y } = was; // swapping scrolls, which would overwrite it
    shown.delete(n);
    shown.set(n, (top = was));
    swap(() => {
      main.replaceChildren(was.el);
      scrollTo(0, y);
      was.y = y;
      if (top !== was) return;
      was.page.refresh?.();
      if (scrollY < y - 1) settle(was); // it was left half loaded
    }, who);
    return;
  }
  const back = left.get(n);
  void open(n, back?.hash === hash ? back : { under, hash, y: 0, state: {} });
}

/** Draws a page anew, the way it was left. */
async function open(n: number, { under, hash, y, state }: Left) {
  const alive = () => top === me;
  const redraw = () => void (alive() && open(n, { under, hash: me.hash, y: me.y, state: me.page.state }));
  const moved = (to: string) => {
    if (!alive() || to === me.hash) return;
    history.replaceState(history.state, "", to);
    mark((me.hash = to));
  };
  const me: Shown = { n, under, hash, el: document.createElement("div"), y, settling: y > 0, ready: false, failed: false, page: { alive, state, moved, redraw } };
  const who = nameIn(hash) || (top ? nameIn(top.hash) : "");
  top = me;
  shown.delete(n);
  shown.set(n, me);
  if (shown.size > 8) shown.delete(shown.keys().next().value!);
  let work = Promise.resolve();
  const slow = setTimeout(() => alive() && admitSlow(me.el), 6000);
  try {
    await new Promise<void>((there) =>
      swap(() => {
        main.replaceChildren(me.el);
        scrollTo(0, 0);
        if (alive()) work = render(me.el, hash, me.page);
        work.catch(() => {}); // reported below
        if (y) settle(me, work);
        there();
      }, who)
    );
    await work;
    me.ready = alive();
  } catch (err) {
    console.error(err);
    me.page.refresh = undefined;
    if (!alive()) return;
    me.failed = true;
    failure(me.el, redraw);
  } finally {
    clearTimeout(slow);
  }
}

/**
 * Scrolls to where the page was left as soon as it is long enough, unless the reader has started without waiting.
 * When `work` is done it does not get any longer.
 */
function settle(me: Shown, work?: Promise<void>) {
  me.settling = true;
  const there = () => {
    if (me.settling && top === me) scrollTo(0, me.y);
    stop();
  };
  const seen = new ResizeObserver(() => {
    if (!me.el.querySelector(".skel") && document.documentElement.scrollHeight >= me.y + innerHeight) there();
  });
  const stop = () => {
    me.settling = false;
    seen.disconnect();
    for (const e of ["pointerdown", "wheel", "keydown"]) removeEventListener(e, stop, true);
  };
  for (const e of ["pointerdown", "wheel", "keydown"]) addEventListener(e, stop, { capture: true, passive: true });
  seen.observe(me.el);
  work?.then(there, stop);
}

addEventListener("scroll", () => {
  if (top?.el.isConnected && !top.settling) top.y = scrollY;
}, { passive: true });

/** The site is published four times a day and the app may stay open for days. */
async function lookForNews() {
  if (await newBuild()) return;
  if (await newer()) renew();
}
function renew() {
  for (const n of shown.keys()) if (n !== top?.n) shown.delete(n); // drawn anew when gone back to
  top?.page.refresh?.();
}
onNewLadder(renew);
// A window made wide or narrow gets the other kind of page
PC.addEventListener("change", () => {
  for (const n of shown.keys()) if (n !== top?.n) shown.delete(n);
  top?.page.redraw();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return remember();
  if (top?.failed) top.page.redraw();
  else top?.page.refresh?.();
  void lookForNews();
});
addEventListener("pagehide", remember);
void newBuild();
pullToRenew(() => !!top && !top.hash.startsWith("#/map"), renew);

// The tab that is open goes to the top. From one tab to another the new one takes its place, so that going back leads
// home and then out, however many were looked at.
const tabs = [...document.querySelectorAll<HTMLAnchorElement>(".tabbar a[data-tab]")];
for (const a of tabs)
  a.addEventListener("click", (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || !top) return;
    if (a.hash === top.hash) {
      e.preventDefault();
      const far = scrollY > 5 * innerHeight || matchMedia("(prefers-reduced-motion: reduce)").matches;
      scrollTo({ top: 0, behavior: far ? "auto" : "smooth" });
      const typed = main.querySelector<HTMLInputElement>(".search input");
      typed?.focus({ preventScroll: true });
      typed?.select();
    } else if (top.hash !== "#/" && tabs.some((t) => t.hash === top!.hash)) {
      e.preventDefault();
      const { n, under } = top;
      if (a.hash === "#/" && left.get(under)?.hash === "#/") return history.back();
      history.replaceState({ n: ++count }, "", a.hash);
      go(under);
      shown.delete(n);
      left.delete(n);
    }
  });

// Players without a picture get the pattern TETR.IO gives them; other pictures that do not exist go
document.addEventListener("load", (e) => {
  const t = e.target;
  if (t instanceof HTMLImageElement && "rankImg" in t.dataset && t.naturalWidth > 0) {
    markRankIconReady(t.getAttribute("src") || "");
    t.parentElement?.classList.add("has-img");
  }
}, true);
addEventListener("error", (e) => {
  const t = e.target;
  if (t instanceof HTMLImageElement && "pic" in t.dataset) {
    if (noPicture(t)) return;
    if (t.className === "ban") // no banner after all
      t.parentElement?.classList.remove("banner");
    t.remove();
  }
}, true);
addEventListener("hashchange", () => go());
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
  // The keyboard makes the page lower, and the tab bar would come up with it over what is being looked for
  let [w, full] = [0, 0];
  const fit = () => {
    if (innerWidth !== w) [w, full] = [innerWidth, 0];
    full = Math.max(full, innerHeight);
    document.documentElement.classList.toggle("typing", innerHeight < full - 150);
  };
  addEventListener("resize", fit);
  fit();
}

history.scrollRestoration = "manual";
go();

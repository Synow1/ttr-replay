// What the router (main.ts) hands to every page, and what pages share to say that something did not come.

export interface Page {
  /** Whether this is the page on screen. Work that goes on in steps stops when it is not. */
  alive(): boolean;
  /**
   * Small things to come back to (the open tab, typed text, …), as JSON. Read them when drawing, change them as the
   * reader does: they belong to this entry of the browser's history and are there again even after a visit to the viewer.
   * The scroll position is kept by the router.
   */
  state: Record<string, any>;
  /** The page has another address from now on, without a new entry in the history: a player goes by another name today. */
  moved(hash: string): void;
  /** Draws the page anew the way it is now, for another try after a failure. */
  redraw(): void;
  /**
   * Set by a page that can renew itself, from its first real drawing on. Called whenever the reader looks at it again
   * (the app comes back to the screen, or back from another page), also when it was left half loaded.
   * It decides itself whether anything is old enough to ask for. Also called when the site has been published anew.
   */
  refresh?: () => void;
}

/** A computer's window: a menu at the side, lists as tables and pages in two columns. The same words stand in channel.css. */
export const PC: Pick<MediaQueryList, "matches" | "addEventListener"> =
  globalThis.matchMedia?.("(min-width: 1000px) and (min-height: 501px)") ?? { matches: false, addEventListener: () => {} }; // none in the tests that run without a browser
/** Two columns on a computer, `phone` (the same parts in their order there) elsewhere or when one column would be empty. */
export const two = (left: string, right: string, phone = left + right, cls = "") =>
  PC.matches && left && right ? `<div class="two ${cls}"><div>${left}</div><div>${right}</div></div>` : phone;

const last: Record<string, unknown> = {};
const LASTING = "ttr_ch_choices";
try {
  Object.assign(last, JSON.parse(localStorage.getItem(LASTING) || "{}"));
} catch {
  // as if nothing had been chosen
}
/** Remembers a choice for the next time the site is opened too. */
export function lasting(key: string, x: unknown) {
  last[key] = x;
  try {
    localStorage.setItem(LASTING, JSON.stringify({ ...JSON.parse(localStorage.getItem(LASTING) || "{}"), [key]: x }));
  } catch {
    // private mode: until the page closes
  }
}
export const lastChoice = <T>(key: string, first: T): T => (last[key] as T) ?? first;
/** A choice such as 세계/한국: as this page had it, else as it was last made on any page, else `first`. */
export function choice<T>(page: Page, key: string, first: T): { v: T } {
  const s = page.state;
  last[key] = s[key] ??= last[key] ?? first;
  return {
    get v() {
      return s[key];
    },
    set v(x: T) {
      s[key] = last[key] = x;
    }
  };
}

/** Draws the page anew if `load` gives something newer than it `had`, but not when the reader is in the middle of it. */
export function replaceOld<T>(page: Page, load: () => Promise<T>, had: T) {
  load().then((now) => void (now !== had && scrollY < 40 && page.redraw()), () => {}); // no connection: it stays
}

/** Says in `el` that something could not be fetched, with a button to try again; that also happens when the line is back. */
export function failure(el: HTMLElement, again: () => void, what = "불러오지 못했어요") {
  el.innerHTML = `<div class="empty lost"><b>${what}</b><p>인터넷 연결을 확인하고 다시 눌러 주세요.</p><button class="btn">다시 시도</button></div>`;
  const box = el.firstElementChild!;
  const retry = () => {
    removeEventListener("online", retry);
    if (box.isConnected) again();
  };
  addEventListener("online", retry);
  box.querySelector("button")!.addEventListener("click", retry);
}

/** After a while of nothing but grey bars: it is slow, not broken. */
export function admitSlow(el: HTMLElement) {
  const bars = el.querySelector(".skel");
  if (bars && !bars.closest(".tab-body")) bars.insertAdjacentHTML("beforebegin", `<p class="note pad" role="status">연결이 느려요. 계속 받는 중이에요.</p>`);
}

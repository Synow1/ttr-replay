import { countryToFlag, getRankIconUrl, getRankStyle, isRankIconReady } from "./directory";
import { esc } from "./duel";
import { firstTo, type MatchInfo, type MatchPlayer } from "./match";
import { modeName, picture, trText } from "./overview";
import { standingOf, type Standing } from "./standing";

// The moment before a replay starts: both players come in from their sides, with rank and TR.

const SHOWN = 3200;
const LEAVING = 420;

export class MatchIntro {
  readonly #box: HTMLElement;
  #end: (() => void) | null = null;

  constructor(box: HTMLElement) {
    this.#box = box;
    box.addEventListener("click", () => this.skip());
    window.addEventListener(
      "keydown",
      (e) => {
        if (!this.#end) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        this.skip();
      },
      true
    );
  }

  get running() {
    return this.#end !== null;
  }

  skip() {
    this.#end?.();
  }

  /** Resolves once it has gone. The standings may still be on their way for a moment; it does not wait longer. */
  async play(m: MatchInfo, started: () => void): Promise<void> {
    this.skip();
    const { who } = m;
    const wait = new Promise<null>((ok) => setTimeout(() => ok(null), 900));
    const stands = await Promise.all(who.map((p) => (p.id === "solo" || p.league === null ? null : p.league ? then(p.league) : Promise.race([standingOf(p.id, p.name).then((s) => (s?.tr ? s : null)), wait]))));

    const ft = firstTo(m);
    this.#box.innerHTML = `${who.map((p, i) => side(p, stands[i], i)).join("")}
      ${who.length > 1 ? `<div class="in-vs"><b>VS</b></div>` : ""}
      <div class="in-mode"><b>${esc(modeName(m.mode, who.length))}</b>${ft ? `<span>FIRST TO ${ft}</span>` : ""}</div>`;
    this.#box.className = `intro on ${who.length > 1 ? "" : "solo"}`;
    this.#count(stands);
    started();
    await new Promise<void>((ok) => {
      const timer = setTimeout(() => this.#end?.(), SHOWN);
      this.#end = () => {
        clearTimeout(timer);
        this.#end = null;
        ok();
      };
    });
    this.#box.classList.add("off");
    setTimeout(() => {
      if (this.#end || !this.#box.classList.contains("off")) return;
      this.#box.className = "intro";
      this.#box.innerHTML = "";
    }, LEAVING);
  }

  /** The TR runs up to its value while the players come to rest. */
  #count(stands: (Standing | null)[]) {
    const spots = [...this.#box.querySelectorAll<HTMLElement>("[data-tr]")];
    if (!spots.length || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const to = spots.map((el) => stands[Number(el.dataset.tr)]!);
    const t0 = performance.now() + 450;
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - t0) / 1000));
      const k = 1 - Math.pow(1 - t, 4);
      spots.forEach((el, i) => (el.textContent = trText({ ...to[i], tr: to[i].tr * k })));
      if (t < 1 && spots[0].isConnected) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}

/** Where a player stood after the match itself, not today. */
const then = (g: { tr: number; rank: string; place: number }): Standing => ({ tr: g.tr, rank: g.rank, place: g.place > 0 ? `#${g.place.toLocaleString()}` : "", apm: 0, pps: 0, vs: 0 });

function side(p: MatchPlayer, s: Standing | null, i: number): string {
  const st = s && getRankStyle(s.rank);
  const rankSrc = s ? getRankIconUrl(s.rank) : "";
  const rankImg = rankSrc ? `<img class="rank-img" src="${esc(rankSrc)}" alt="" decoding="async" data-pic data-rank-img />` : "";
  return `<div class="in-side s${i + 1}"><div class="in-card">
    ${picture(p)}
    <strong style="--n:${Math.max(8, p.name.length)}">${esc(p.name)}</strong>
    <div class="in-stand num">${st ? `<b class="in-rank${isRankIconReady(rankSrc) ? " has-img" : ""}" style="color:${st.fg};--glow:${st.border}" aria-label="${esc(st.label)}"><span class="rank-txt" aria-hidden="true">${st.label}</span>${rankImg}</b><span><b data-tr="${i}">${trText(s!)}</b> <small>TR</small></span>` : ""}
      ${p.league === null ? `<span class="in-place">배치 중</span>` : s?.place ? `<span class="in-place">${p.league ? "" : "지금 "}${s.place}</span>` : ""}<span class="in-flag">${countryToFlag(p.c)}</span></div>
  </div></div>`;
}

import { APP } from "../app";
import { newer } from "./data";

// GitHub lets a page be kept for ten minutes, so whoever opens the site right after a change would see the old one.

const mine = document.querySelector<HTMLMetaElement>('meta[name="build"]')?.content ?? "";
const AGAIN = 60_000;
let looked = 0;

/** Opens the page anew if the site has another build than this one. False when it has not, or could not be asked. */
export async function newBuild(pressed = false): Promise<boolean> {
  if (!mine || (!pressed && Date.now() - looked < AGAIN)) return false;
  looked = Date.now();
  try {
    const { id } = await (await fetch("build.json", { cache: "no-store" })).json();
    if (!id || id === mine) return false;
    // Takes the place of what was kept. Only when the new one is really there: this never goes round in circles
    const [page] = await Promise.all([fetch(location.pathname, { cache: "reload" }), fetch("watch.html", { cache: "reload" })]);
    if (!(await page.text()).includes(`content="${id}"`)) return false;
    if (!pressed && document.activeElement?.matches("input, textarea")) return false; // not under the fingers
    location.reload();
    return true;
  } catch {
    return false;
  }
}

const FAR = 76; // pulled this far, it renews when let go
/** In the app, where the browser has no such thing: pulling the top of a page down renews it. `renew` shows newer data. */
export function pullToRenew(may: () => boolean, renew: () => void) {
  if (!APP) return;
  const mark = document.body.appendChild(Object.assign(document.createElement("div"), { className: "pull", innerHTML: `<i></i><span role="status"></span>` }));
  const said = mark.querySelector("span")!;
  let from: Touch | null = null;
  let far = 0;
  let busy = false;
  const at = (d: number) => {
    far = d;
    mark.style.setProperty("--d", `${Math.min(d, FAR * 1.25)}px`);
    mark.style.setProperty("--k", String(Math.min(1, d / FAR)));
  };
  const away = () => {
    mark.classList.remove("held", "busy");
    said.textContent = "";
    at(0);
  };
  addEventListener("touchstart", (e) => {
    from = !busy && e.touches.length === 1 && scrollY <= 0 && may() ? e.touches[0] : null;
  }, { passive: true });
  addEventListener("touchmove", (e) => {
    if (!from) return;
    const [x, y] = [e.touches[0].clientX - from.clientX, e.touches[0].clientY - from.clientY];
    // Sideways, upwards or with a second finger it is something else
    if (e.touches.length > 1 || scrollY > 0 || (!far && (y < -4 || Math.abs(x) > Math.max(8, y)))) {
      from = null;
      return away();
    }
    if (y < 12) return at(0);
    mark.classList.add("held");
    at((y - 12) * 0.5);
  }, { passive: true });
  const end = async (e: TouchEvent) => {
    if (!from) return;
    from = null;
    if (far < FAR || e.type === "touchcancel") return away();
    busy = true;
    mark.classList.replace("held", "busy");
    at(FAR);
    const least = new Promise((r) => setTimeout(r, 500));
    if (await newBuild(true)) return;
    const own = document.querySelector<HTMLElement>("#main .end-note .renew"); // a profile asks TETR.IO itself
    const news = await newer(true);
    own?.click();
    if (news) renew();
    await least;
    said.textContent = own || news ? "새로 받았어요" : navigator.onLine ? "이미 최신이에요" : "인터넷 연결이 없어요";
    setTimeout(() => ((busy = false), away()), 1100);
  };
  addEventListener("touchend", (e) => void end(e), { passive: true });
  addEventListener("touchcancel", (e) => void end(e), { passive: true });
}

import { me, setMe } from "../me";
import type { Profile } from "../shape.mjs";
import { hasLive, loadField, loadProfile, nameNow, rowOf, type Field, type Found } from "./data";
import { cleanName } from "./find";
import { avatar, duration, esc, flag, num, outcome, record, placeTag, rankBadge, rankEdges, topText } from "./format";
import type { Page } from "./page";

// The reader's own card on the home page, and what their 40L runs say taken together.

const DAY = (t: number | string) => new Date(t).toDateString();
export interface Usual {
  top: number; // ms, see `form`
  best: number; // of the same runs
  today: { n: number; best: number } | null;
}
/** What an average is made of depends on how many runs were practice, so instead: how fast the best tenth of the last runs is. */
export const LAST = 50;
export function form(ms: number[]): number {
  return ms.slice().sort((a, b) => a - b)[Math.floor((ms.length - 1) / 10)];
}
/** How someone does in 40 LINES these days; null while there are too few runs to tell. */
export function usual(runs: [time: number, ms: number][] | undefined): Usual | null {
  if (!runs || runs.length < 5) return null;
  const last = runs.slice(-LAST).map((r) => r[1]);
  const today = runs.filter((r) => DAY(r[0]) === DAY(Date.now())).map((r) => r[1]);
  return { top: form(last), best: Math.min(...last), today: today.length ? { n: today.length, best: Math.min(...today) } : null };
}

function card(name: string, x: Found | null, f: Field | null, note: string): string {
  const p: Profile | null = x?.p ?? null;
  const sum = x && !x.missing.has("sum") && !x.failed.has("sum");
  const i = f ? rowOf(f, p?.id, name) : -1;
  const g = sum ? p!.league : null;
  const tr = g ? g.tr : i >= 0 ? f!.tr[i] : 0;
  const rank = g ? g.r : i >= 0 ? f!.r[i] : "z";
  const place = g && g.s > 0 ? g.s : i >= 0 ? f!.place[i] : 0;
  const placing = !!g && g.gp > 0 && !(tr > 0);
  const where = note || (tr > 0
    ? place > 0 ? `${rank === "z" ? `세계 ≈${num(place)}위` : placeTag(place)}${f && rank !== "z" ? ` · ${topText((place / f.ranked) * 100)}` : ""}` : "공식 순위 없음"
    : placing ? (g!.gp < 10 ? `배치 ${g!.gp}/10 · ${10 - g!.gp}판 남음` : "") : sum ? "이번 시즌 리그 기록 없음" : hasLive() ? "기록 받는 중…" : "자세한 기록은 앱에서 보여요");
  // The one thing about the next match that is worth knowing before it
  const move = g ? rankEdges(rank, place, g)?.move : 0;
  const stake = !move ? "" : `<div class="move ${move < 0 ? "down" : "up"}"><b>${move < 0 ? `다음 판 지면 ${g!.down.toUpperCase()}로 강등` : `다음 판 이기면 ${g!.up.toUpperCase()}로 승급`}</b></div>`;
  const last = (x && !x.missing.has("recent") ? p!.recent : []).filter((m) => outcome(m) !== "none").slice(0, 10);
  const won = last.filter((m) => outcome(m) === "win").length;
  const best = sum ? p!.modes["40l"]?.cur?.v : undefined;
  const u = usual(p?.runs);
  const cells: [string, string][] = [];
  if (best) cells.push(["40라인 최고", duration(best)]);
  if (u) cells.push(["최근 상위 10%", duration(u.top)]);
  if (last.length) cells.push([`리그 최근 ${last.length}경기`, record(won, last.length - won)]);
  return `<a class="me-card" href="#/u/${encodeURIComponent(name)}"><div class="me-head">${avatar({ i: p?.id || (i >= 0 ? f!.id(i) : ""), av: p?.av }, "lg")}
      <span class="who"><b>${flag(p?.c || (i >= 0 ? f!.c[i] : ""))}${esc(name)}</b><small>${where}</small></span>
      ${tr > 0 ? `${rankBadge(rank)}<span class="val"><b>${num(tr)}</b><small>TR</small></span>` : ""}</div>${stake}
    ${cells.length ? `<div class="stats three">${cells.map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join("")}</div>` : ""}
    ${last.length > 1 ? `<div class="form" aria-hidden="true">${last.slice().reverse().map((m) => `<i class="${outcome(m) === "win" ? "w" : "l"}"></i>`).join("")}</div>` : ""}</a>`;
}

/** Draws the card, and again as more comes in. Ends when nothing more will. */
export async function myCard(box: HTMLElement, page: Page): Promise<void> {
  let name = me();
  if (!name) return ask(box, page);
  let x: Found | null = null;
  let f: Field | null = null;
  let note = "";
  let drawn = "";
  const draw = () => {
    if (x && nameNow(x.p.id, name) === me()) name = me(); // it was changed since
    if (me() !== name || !page.alive() || !(x || f || note)) return;
    const now = card(name, x, f, note);
    if (now !== drawn) box.innerHTML = drawn = now;
  };
  const ladder = loadField().then((l) => ((f = l), draw()), () => {});
  try {
    const last = await loadProfile(name, (now) => {
      x = now;
      draw();
      return page.alive();
    });
    if (last) x = last;
    else if (hasLive()) note = "이런 유저가 없어요. 닉네임이 바뀌었나요?";
  } catch {
    note = "지금은 기록을 못 받아 왔어요";
  }
  await ladder;
  draw();
}

/** Asks once whose phone this is; only where anyone can be looked up. */
function ask(box: HTMLElement, page: Page) {
  if (!hasLive() || box.querySelector(".me-form")) return;
  box.innerHTML = `<form class="me-form"><label><b>내 닉네임</b><small>내 기록이 홈에 바로 떠요. 이 폰에만 저장돼요.</small></label><div><input autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" placeholder="닉네임" aria-label="내 닉네임" /><button class="btn">등록</button></div></form>`;
  const form = box.querySelector("form")!;
  const [input, button, note] = [form.querySelector("input")!, form.querySelector("button")!, form.querySelector("small")!];
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = cleanName(input.value);
    if (!name || button.disabled) return;
    button.disabled = true;
    note.textContent = "찾는 중…";
    let there = false;
    try {
      there = !!(await loadProfile(name, () => ((there = true), false), false)) || there;
      if (!there) note.textContent = "이런 유저를 못 찾았어요. 닉네임을 확인해 주세요.";
    } catch {
      note.textContent = "지금은 확인할 수 없어요. 인터넷 연결을 확인해 주세요.";
    }
    button.disabled = false;
    if (!there) return;
    input.blur();
    setMe(name);
    box.innerHTML = "";
    if (page.alive()) void myCard(box, page);
  });
}

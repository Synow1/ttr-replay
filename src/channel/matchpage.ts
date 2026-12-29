import type { Pace } from "../analysis";
import { APP } from "../app";
import { ReplayAudio } from "../audio";
import { cue } from "../cue";
import { esc } from "../duel";
import { MatchIntro } from "../intro";
import { fromRecord, fromReplay, noteStandings, PLAYABLE, slotsFor, stillThere, type MatchInfo } from "../match";
import { me } from "../me";
import { DESKTOP, officialLink, officialUrl, webUrl } from "../official";
import { fillPace, fillStandings, overviewHtml, recentItem } from "../overview";
import { fetchReplayById, keepReplay, LoadError, loadRecentReplays, loadRenderSettings, realId, saveRecentReplay } from "../presets";
import { parseReplayJSON } from "../replay";
import type { Match } from "../shape.mjs";
import { loadBundledPack, loadSavedPack } from "../soundpack";
import { hasLive, loadField, loadKnown, loadProfile, meetMissing, nameNow, olderMatches } from "./data";
import { skeleton } from "./format";
import { failure, type Page } from "./page";

// One match: who, how it went, round by round. League matches are drawn at once from what the player's page already
// has; the replay file, a megabyte or more, is fetched only where nothing else says how it went. Playing is the
// viewer's part (watch.html), or TETR.IO's own.

type Who = { id: string; name: string; c: string; av?: number };
/** The matches shown in lists on this visit, by player and time. */
const listed = new Map<string, MatchInfo>();
const key = (name: string, t: string) => `${name} ${t}`;

/** Where a match in a player's list leads. */
export function matchHref(m: Match, who: Who): string {
  listed.set(key(who.name, m.t), fromRecord(m, who));
  return `#/match/${encodeURIComponent(m.r || "-")}?${new URLSearchParams({ u: who.name, t: m.t })}`;
}
const viewer = (id: string, round = 0, frame = 0) => `watch.html?play=${round}${frame ? `&at=${frame}` : ""}#R:${encodeURIComponent(id)}`;

/** What the player's list says about it, on the device or asked for. */
async function fromList(name: string, t: string, alive: () => boolean): Promise<MatchInfo | null> {
  const near = listed.get(key(name, t));
  if (near) return near;
  let hit: MatchInfo | null = null;
  const x = await loadProfile(name, (now) => {
    const m = now.p.recent.find((m) => m.t === t);
    if (m) hit = fromRecord(m, { id: now.p.id, name, c: now.p.c, av: now.p.av });
    return !hit && alive();
  });
  let m = hit ? undefined : x?.p.recent.find((m) => m.t === t);
  // Further back than the list of the profile goes
  if (!hit && !m && x && hasLive() && alive()) m = (await olderMatches(x.p.id, Date.parse(t) + 1, 1)).list.find((m) => m.t === t);
  return hit ?? (m ? fromRecord(m, { id: x!.p.id, name, c: x!.p.c, av: x!.p.av }) : null);
}

/** Someone renamed since is shown, and found, under today's name. */
function rename(m: MatchInfo): boolean {
  let any = false;
  for (const p of m.who) {
    const now = nameNow(p.id, p.name);
    if (now === p.name) continue;
    p.then ??= p.name;
    p.name = now;
    any = true;
  }
  return any;
}

let intro: MatchIntro | null = null;
let audio: ReplayAudio | null = null;
/** The players come in, as before a replay here; then TETR.IO shows it. */
async function inGame(m: MatchInfo) {
  if (loadRenderSettings().showIntro) {
    intro ??= new MatchIntro(document.body.appendChild(Object.assign(document.createElement("div"), { id: "intro", className: "intro" })));
    if (intro.running) return;
    if (!audio) {
      audio = new ReplayAudio();
      const pack = await loadSavedPack().then((p) => p || loadBundledPack()).catch(() => null);
      if (pack) await audio.setPack(pack).catch(() => 0);
    }
    const here = location.href;
    await intro.play(m, () => audio!.play(cue("intro")));
    if (location.href !== here) return;
  }
  saveRecentReplay(recentItem(m), "");
  location.href = webUrl(m.id); // the app opens it over this page
}

export async function matchPage(el: HTMLElement, raw: string, q: URLSearchParams, page: Page) {
  const id = realId(raw) ? raw : "";
  const [name, t] = [(q.get("u") ?? "").toLowerCase(), q.get("t") ?? ""];
  el.innerHTML = `<div class="match-page">${skeleton(5)}</div>`;
  const box = el.firstElementChild as HTMLElement;
  let m: MatchInfo | null = name && t ? await fromList(name, t, page.alive).catch(() => null) : null;
  if (!page.alive()) return;
  let file: { raw: any; text: string; copy: boolean } | null = null;
  let gone = !id;
  const stop = new AbortController();
  const load = async () => (file ??= await fetchReplayById(id, stop.signal));

  const draw = () => {
    if (!m || !page.alive()) return;
    noteStandings(m);
    rename(m);
    // A page of one's own match has oneself on the left, unless it was opened from the other's
    const plays = !gone && PLAYABLE.has(m.mode);
    const official = !gone && (!plays || stillThere(m.t, !!file?.copy));
    const app = official && (APP || !plays);
    const kept = !!loadRecentReplays().find((x) => x.id === id)?.keep;
    const here = `<a class="btn ${app ? "" : "primary"}" href="${viewer(id)}">${app ? "여기서 보기" : "▶ 리플레이 보기"}</a>`;
    const web = `<a class="btn" href="${webUrl(id)}" target="_blank" rel="noopener noreferrer">${DESKTOP ? "웹에서 ↗" : "테트리오 ↗"}</a>`;
    const there = DESKTOP ? `${plays ? `<a class="btn" ${officialLink(id)}>데스크톱에서 ↗</a>` : ""}${web}` : web;
    box.innerHTML = overviewHtml(m, { link: true, plays });
    box.querySelector(".mt-top")!.insertAdjacentHTML("afterend", `<div class="mt-act">${
      gone ? `<p class="note">리플레이는 테트리오에서 지워졌어요. 기록만 남아 있어요.</p>` : `${app ? `<button class="btn primary" data-game>▶ ${DESKTOP ? "데스크톱에서 보기" : "테트리오에서 보기"}</button>` : ""}${plays ? here : ""}${official && (!app || DESKTOP) ? there : ""}`
    }${gone ? "" : `<button class="btn ${kept ? "on" : ""}" data-keep aria-pressed="${kept}" title="이 기기에 저장돼요. 테트리오에서 지워져도 열려요">${kept ? "보관됨" : "보관"}</button>`}${
      m.who.length > 1 ? `<a class="btn" href="#/vs/${m.who.map((p) => encodeURIComponent(p.name)).join("/")}">비교</a>` : ""
    }</div>`);
    fillStandings(box, m);
    box.querySelector("[data-game]")?.addEventListener("click", () => {
      if (APP) void inGame(m!);
      else if (DESKTOP) location.href = officialUrl(id);
      else window.open(webUrl(id), "_blank", "noopener");
    });
    box.querySelectorAll<HTMLElement>("[data-round]").forEach((b) => b.addEventListener("click", () => (location.href = viewer(id, Number(b.dataset.round)))));
    box.querySelector<HTMLButtonElement>("[data-keep]")?.addEventListener("click", async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      const on = b.getAttribute("aria-pressed") === "true";
      b.disabled = true;
      if (!on) b.textContent = "받는 중…";
      let done = true;
      try {
        if (!on) saveRecentReplay(recentItem(m!), (await load()).text);
        done = await keepReplay(id, !on);
      } catch {
        done = false;
      }
      b.disabled = false;
      const now = done ? !on : on;
      b.setAttribute("aria-pressed", String(now));
      b.classList.toggle("on", now);
      b.textContent = !done ? "저장 못 했어요" : now ? "보관됨" : "보관";
    });
    if (file)
      void fillPace(box, async () => {
        const at = new URL("pace.js", location.href).href;
        const { paceOf } = (await import(/* the engine */ at)) as { paceOf(raw: any): Promise<Pace | null> };
        return paceOf(file!.raw);
      }, (frame) => (location.href = viewer(id, 0, frame)));
  };

  /** Flag and picture of the one whose page this did not come from. */
  const meet = async () => {
    const [known, f] = await Promise.all([loadKnown(), loadField().catch(() => null)]);
    const put = (p: MatchInfo["who"][number], c: string, av: number | undefined) => {
      if (p.c === c && p.av === av) return;
      Object.assign(p, { c: c || p.c, av: av ?? p.av });
      draw();
    };
    if (rename(m!)) draw();
    for (const p of m!.who) {
      const row = f?.row.get(p.name) ?? -1;
      if (!p.c || p.av == null) put(p, p.c || (known.get(p.name)?.c ?? (row >= 0 ? f!.c[row] : "")), p.av ?? known.get(p.name)?.av);
    }
    const lone = m!.who.filter((p) => p.av == null).map((p) => p.name);
    void meetMissing(lone, page.alive, (n, all) => {
      const p = m!.who.find((x) => x.name === n);
      const k = all.get(n);
      if (p && k) put(p, k.c, k.av);
    });
  };

  if (m) {
    draw();
    void meet().catch(() => {});
    if (m.rounds || gone) return;
  }
  if (gone) return void (box.innerHTML = `<div class="empty"><b>이 경기는 이제 볼 수 없어요</b><p>테트리오에서 지워졌고, 이 기기에도 기록이 없어요.</p><a class="btn" href="${name ? `#/u/${encodeURIComponent(name)}` : "#/"}">${name ? esc(name) : "홈"}</a></div>`);
  // Matches from before the rounds were noted, 40 LINES runs, links from elsewhere: the file says it all
  try {
    const got = await load();
    if (!page.alive()) return stop.abort();
    const r = parseReplayJSON(got.raw);
    let slots: number[] = slotsFor(r);
    if (name && r.players.length === 2 && name !== me() && r.players[slots[1]].username.toLowerCase() === name) slots = slots.reverse();
    const whole = { ...fromReplay(r, slots.slice(0, r.players.length)), id };
    if (m) whole.who = whole.who.map((p, i) => ({ ...p, league: m!.who[i]?.league }));
    m = whole;
    await Promise.race([loadField().catch(() => null), new Promise((ok) => setTimeout(ok, 1500))]); // who has another name now
    if (!page.alive()) return;
    if (got.text) saveRecentReplay(recentItem(m), got.text);
    draw();
  } catch (err) {
    if (!page.alive()) return;
    const lost = err instanceof LoadError && err.gone;
    if (m) {
      if (lost) {
        gone = true;
        draw();
      }
      return; // the rest of it is there
    }
    failure(box, page.redraw, err instanceof LoadError ? err.message : "이 리플레이는 못 읽어요");
    if (lost) box.querySelector("p")!.textContent = "";
  }
}

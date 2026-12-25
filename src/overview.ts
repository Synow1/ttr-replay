import { analyzeRound, derived, MEANING, numbersFor } from "./analysis";
import { MODE_NAME } from "./channel/format";
import { countryToFlag, getAvatarUrl, getRankStyle } from "./directory";
import { duelRows, esc, type DuelRow } from "./duel";
import { clock, type ParsedReplay, type ReplayUser } from "./engine";
import { paceHtml } from "./pace";
import { BUNDLED } from "./presets";
import { standingOf, type Standing } from "./standing";

// What a match was, before it is played: who against whom, how it went, round by round.

export const MODE_NAMES: Record<string, string> = {
  league: "TETRA LEAGUE", custom: "CUSTOM GAME", "40l": "40 LINES", blitz: "BLITZ", zen: "ZEN", zenith: "QUICK PLAY", zenithex: "EXPERT QUICK PLAY"
};
export const modeName = (r: ParsedReplay) => MODE_NAMES[r.gamemode.toLowerCase()] || (r.isMultiplayer ? "VERSUS" : r.gamemode.toUpperCase());

/** As the rest of the site calls it; modeName() is what TETR.IO writes on the screen. */
export const modeKorean = (r: ParsedReplay) => MODE_NAME[r.gamemode.toLowerCase()] || (r.isMultiplayer ? "커스텀 경기" : r.gamemode);

/** The target is the winner's final count; a tied (cut-off) set does not reveal it. */
export function firstTo(r: ParsedReplay): number {
  const wins = r.players.map((p) => p.wins).sort((a, b) => b - a);
  return r.isMultiplayer && wins[0] > wins[1] ? wins[0] : 0;
}

export const rankBadge = (rank: string) => {
  const st = getRankStyle(rank);
  return `<span class="rank-badge num" style="color:${st.fg};background:${st.bg};border-color:${st.border}">${st.label}</span>`;
};
export const picture = (p: ReplayUser) =>
  BUNDLED || p.id === "solo" ? "" : `<span class="face"><img src="${esc(getAvatarUrl(p))}" alt="" decoding="async" data-who="${esc(p.id)}" /></span>`;
export const trText = (s: Standing) => Math.round(s.tr).toLocaleString();

const when = (ts: string) => {
  const d = new Date(ts);
  return Number.isNaN(+d) ? "" : d.toLocaleString("ko-KR", { year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
};

function head(r: ParsedReplay): string {
  const ft = firstTo(r);
  return `<div class="ov-mode"><b>${esc(modeKorean(r))}${ft ? ` · ${ft}선승` : ""}</b><small>${esc(when(r.ts))}</small></div>`;
}

function player(p: ReplayUser, i: number, link: boolean): string {
  const name = `${countryToFlag(p.country)} ${esc(p.username)}`;
  return `<div class="ov-player p${i + 1}" data-id="${esc(p.id)}">${picture(p)}
    ${link && p.id !== "solo" ? `<a href="./#/u/${encodeURIComponent(p.username)}">${name} ›</a>` : `<strong>${name}</strong>`}
    <span class="ov-stand num"></span><span class="ov-now num"></span></div>`;
}

export function overviewHtml(r: ParsedReplay, slots: number[], link: boolean): string {
  const who = slots.map((i) => r.players[i]);
  const all = who.map((p) => numbersFor(r.rounds, p.id));
  const ratio = all.map((n) => n && derived(n));
  const row = (label: string, d: number, get: (i: number) => number | undefined, more: Partial<DuelRow> = {}): DuelRow => ({ label, d, v: who.map((_, i) => get(i) ?? null), ...more });

  if (!r.isMultiplayer || who.length < 2) {
    const n = all[0];
    if (!n) return head(r);
    const cells: [string, string][] = [
      ["PPS", n.pps.toFixed(2)],
      ["블록", `${n.pieces}`],
      ["입력", `${n.inputs}`],
      ["KPP", (n.pieces ? n.inputs / n.pieces : 0).toFixed(2)],
      ["피네스", `${(n.pieces ? (n.perfect / n.pieces) * 100 : 0).toFixed(1)}%`],
      ["실수", `${n.faults}`],
      ["쿼드", `${n.clears.quads || 0}`],
      ["최대 B2B", `${n.b2b}`]
    ];
    return `${head(r)}<div class="ov-solo">${player(who[0], 0, link)}<b class="ov-time num">${clock(n.sec).join("")}</b></div>
      <div class="ov-cells">${cells.map(([k, v]) => `<div ${MEANING[k] ? `data-about="${k}"` : ""}><small>${k}</small><b class="num">${v}</b></div>`).join("")}</div>
      ${r.gamemode.toLowerCase() === "40l" ? `<div id="ovPace" class="pace-box"></div>` : ""}`;
  }

  const longest = Math.max(1, ...r.rounds.map((rd) => rd.maxFrame));
  const rounds = r.rounds
    .map((rd, k) => {
      const [a, b] = who.map((p) => rd.players.find((q) => q.userId === p.id)?.summary);
      const won = who.findIndex((p) => p.id === rd.winnerUserId);
      const side = (s: typeof a, i: number) =>
        `<span class="ov-side ${won === i ? "won" : ""} num"><b>${s ? s.pps.toFixed(2) : "—"}</b><small>${s ? `${s.apm.toFixed(0)} · ${s.vs.toFixed(0)}` : ""}</small></span>`;
      return `<button class="ov-round w${won + 1}" data-round="${k}" aria-label="${k + 1}라운드부터 보기${won >= 0 ? `, ${esc(who[won].username)} 승` : ""}">
        ${side(a, 0)}<span class="ov-mid num"><b>${k + 1}</b><i><u style="width:${((rd.maxFrame / longest) * 100).toFixed(0)}%"></u></i><small>${clock(rd.maxFrame / 60)[0]}</small></span>${side(b, 1)}</button>`;
    })
    .join("");
  const [w1, w2] = who.map((p) => p.wins);
  return `${head(r)}
    <div class="ov-vs">${player(who[0], 0, link)}
      <div class="ov-score num"><b class="${w1 >= w2 ? "" : "less"}">${w1}</b><i>:</i><b class="${w2 >= w1 ? "" : "less"}">${w2}</b></div>
      ${player(who[1], 1, link)}<small>이름 밑은 지금 리그 평균, 아래 막대는 이 경기</small></div>
    <section class="ov-duel">${duelRows([
      row("APM", 1, (i) => all[i]?.apm),
      row("PPS", 2, (i) => all[i]?.pps),
      row("VS", 1, (i) => all[i]?.vs),
      row("APP", 3, (i) => ratio[i]?.app),
      row("DS/S", 3, (i) => ratio[i]?.dss)
    ])}</section>
    ${link ? `<a class="btn ov-compare" href="./#/vs/${who.map((p) => encodeURIComponent(p.username)).join("/")}">두 유저 비교</a>` : ""}
    <div class="ov-right"><div class="section-label">라운드 <small>누르면 거기부터 봐요 · PPS, APM · VS</small></div><div class="ov-rounds">${rounds}</div></div>`;
}

/** Where a 40 LINES run was slow; it has to be played through first, so it comes a moment later. */
export async function fillPace(box: HTMLElement, r: ParsedReplay, start: (frame: number) => void) {
  const at = box.querySelector("#ovPace");
  if (!at) return;
  const pace = (await analyzeRound(r, 0).catch(() => null))?.pace;
  if (!pace) return at.remove();
  at.innerHTML = paceHtml(pace);
  at.querySelectorAll<HTMLElement>("[data-at]").forEach((b) => b.addEventListener("click", () => start(Number(b.dataset.at))));
}

/** Rank, TR and how they play in the league come from elsewhere, so they are filled in when they are there. */
export function fillStandings(box: HTMLElement, r: ParsedReplay, slots: number[]) {
  for (const i of slots) {
    const p = r.players[i];
    const at = box.querySelector(`[data-id="${CSS.escape(p.id)}"] .ov-stand`);
    if (!at || p.id === "solo") continue;
    void standingOf(p.id, p.username).then((s) => {
      if (!s || !at.isConnected) return;
      const games = s.games && s.games < 10 ? `배치 ${s.games}/10` : "TR 없음";
      at.innerHTML = rankBadge(s.rank) + (s.tr ? `<b>${trText(s)}</b><small>TR${s.place ? ` · ${s.place}` : ""}</small>` : `<small>${games}</small>`);
      // Beside a solo run these would look like its own numbers
      if (r.isMultiplayer && s.pps) at.nextElementSibling!.innerHTML = [["APM", s.apm.toFixed(1)], ["PPS", s.pps.toFixed(2)], ["VS", s.vs.toFixed(1)]].map(([k, v]) => `<span><b>${v}</b><small>${k}</small></span>`).join("");
    });
  }
}

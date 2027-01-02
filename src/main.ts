import "./flags";
import { APP } from "./app";
import { archivedReplayText, loadArchive, type ArchivedReplay } from "./archive";
import { analyzeRound, type Highlight } from "./analysis";
import { ReplayAudio } from "./audio";
import { MODE_NAME, result } from "./channel/format";
import { cue } from "./cue";
import { ClipRecorder } from "./clip";
import {
  countryToFlag,
  estimatedPlace,
  fetchLiveLeaderboardViaProxy,
  fetchLiveUserViaProxy,
  getAvatarUrl,
  getChProxyUrl,
  SHARED_PROXY,
  getRankIconUrl,
  getRankStyle,
  isHidden,
  isRankIconReady,
  loadDirectory,
  markRankIconReady,
  searchDirectory,
  setChProxyUrl,
  type DirectoryPayload,
  type DirectoryPlayer
} from "./directory";
import { RoundRunner } from "./engine";
import {
  BUNDLED,
  canPlay,
  DEMO,
  extractReplayId,
  FEATURED_REPLAYS,
  fetchReplayById,
  keepReplay,
  LoadError,
  loadOfflineDemoReplay,
  loadRecentReplays,
  loadBackground,
  loadRenderSettings,
  RECENT_MAX,
  realId,
  saveBackground,
  saveRecentReplay,
  saveRenderSettings,
  type RecentReplayItem
} from "./presets";
import {
  BoardRenderer,
  type BoardLayoutMode,
  type PlayerCanvasSlot,
  type RenderSettings
} from "./renderer";
import { noPicture } from "./identicon";
import { boardFumen } from "./fumen";
import { duelRows, namesRow, type DuelRow } from "./duel";
import { MatchIntro } from "./intro";
import { firstTo, fromReplay, PLAYABLE, slotsFor, stillThere, type MatchInfo } from "./match";
import { me } from "./me";
import { fillPace, fillStandings, modeKorean, modeName, overviewHtml, recentItem } from "./overview";
import { clock, derived, MEANING, NOT_A_REPLAY, numbersFor, parseReplayJSON, type ParsedReplay } from "./replay";
import { MatchReport, reportTabs, type ReportTab } from "./report";
import { DESKTOP, officialUrl, webUrl } from "./official";
import { canShare, saveFile, shareFile } from "./savefile";
import { lookFirstIn } from "./standing";
import { importSkin, loadSavedSkin, type CustomSkin } from "./skin";
import { TOUCH_HEAD, type TouchMatch } from "./touch";
import { keepTouches, touchesFor } from "./touchfiles";
import { TouchPad } from "./touchpad";
import { loadBundledPack, loadSavedPack, readPackFiles, savePack } from "./soundpack";

const IN_GAME = DESKTOP ? "▶ 데스크톱에서 보기" : "▶ 테트리오에서 보기";
const HERE = "▶ 리플레이 보기";

/** Makes a link lead to TETR.IO with this replay. */
function leadOut(a: HTMLAnchorElement, id: string) {
  a.href = officialUrl(id);
  a.target = APP || DESKTOP ? "" : "_blank";
  if (DESKTOP) a.textContent = "데스크톱에서 ↗";
}

/** Where playing starts. */
interface Spot {
  round: number;
  frame: number;
}

type ViewMode = "2p" | "p1" | "p2";
type LoadTab = "ranking" | "search" | "direct";
type RankingFilter = "top" | "kr" | "hidden" | "named";
type SortKey = "tr" | "apm" | "pps" | "vs" | "app" | "dss" | "gxe" | "win" | "s40";

const SORTS: Record<SortKey, { label: string; get: (p: DirectoryPlayer) => number; show: (v: number) => string; low?: boolean }> = {
  tr: { label: "TR", get: (p) => p.tr, show: (v) => Math.round(v).toLocaleString() },
  apm: { label: "APM", get: (p) => p.apm, show: (v) => v.toFixed(1) },
  pps: { label: "PPS", get: (p) => p.pps, show: (v) => v.toFixed(2) },
  vs: { label: "VS", get: (p) => p.vs, show: (v) => v.toFixed(1) },
  app: { label: "APP", get: (p) => derived(p).app, show: (v) => v.toFixed(3) },
  dss: { label: "DS/S", get: (p) => derived(p).dss, show: (v) => v.toFixed(3) },
  gxe: { label: "GXE", get: (p) => p.gx || 0, show: (v) => `${v.toFixed(v >= 99.9 && v < 100 ? 3 : 2)}%` },
  win: { label: "승률", get: (p) => (p.gp ? ((p.gw || 0) / p.gp) * 100 : 0), show: (v) => `${v.toFixed(1)}%` },
  s40: { label: "40라인", get: (p) => p.s40?.[1] || 0, show: (v) => `${v.toFixed(2)}초`, low: true }
};
type ReelItem = { round: number; f: number; to: number; label: string; score: number };
const CLIP_MAX = 60; // seconds
const REEL_LEAD = 90; // frames shown before and after a moment

const SPEEDS = [0.25, 0.5, 1, 2, 5, 10];
// The engine follows these exactly; the rest would play a wrong game, so TETR.IO shows them
const MULTI_NAMES: Record<string, string> = { league: "TETRA LEAGUE" };
// After a round: FINISH!, then the score screen, then the next round
const SCORE_SCREEN_AT = 1300;
const NEXT_ROUND_AT = 3100;
const NAMED_SET = new Set([
  "5han",
  "icly",
  "caboozled_pie",
  "czsmall0402",
  "kazu",
  "doremy",
  "promooooooo",
  "uyeshota",
  "turtle",
  "vexsery",
  "vincehd",
  "firestorm"
]);

function escHtml(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

class ReplayViewerApp {
  readonly canvas = document.getElementById("stageCanvas") as HTMLCanvasElement;
  readonly stageEl = document.getElementById("stage") as HTMLElement;
  readonly renderer: BoardRenderer;
  readonly audio = new ReplayAudio();

  settings: RenderSettings = loadRenderSettings();
  replay: ParsedReplay | null = null;
  runner: RoundRunner | null = null;
  roundIdx = 0;

  // Directory browser state
  directory: DirectoryPayload | null = null;
  activeTab: LoadTab = "direct";
  rankingFilter: RankingFilter = "top";
  sortKey: SortKey = "tr";
  detailReturnTab: LoadTab = "ranking";

  // Player indices displayed in left/right slots (for >2p custom rooms)
  slotIndices: [number, number] = [0, 1];
  viewMode: ViewMode = "2p";

  playing = false;
  speedIdx = Math.max(2, SPEEDS.indexOf(this.settings.speed));
  #endMs = 0; // time since playback ran into the end of the round
  #endedByPlay = false;
  #lastRafMs = 0;
  #frameAcc = 0;
  #scrubbing = false;

  #danger = new WeakMap<object, { red: boolean; at: number }>();
  #idNow = ""; // the match on screen or on its way
  #download = new AbortController();
  readonly #report = new MatchReport(document.getElementById("reportBody")!);
  readonly #clip = new ClipRecorder();
  #clipFile: File | null = null;
  #dropClip = false; // another match was opened while recording
  #clipToLoopEnd = false;
  #loop: { a: number; b: number | null } | null = null;
  #reel: { items: ReelItem[]; at: number } | null = null;
  #marks: Highlight[] = [];
  #hudTimer = 0;
  #toastTimer = 0;
  #lastTapTime = 0;
  #lastTapZone: "left" | "center" | "right" | null = null;
  #singleTapTimer = 0;
  #skipRun: { zone: string; until: number; sec: number } | null = null; // more taps on a side after a double tap
  #resume = false; // the match was playing when a sheet stopped it
  readonly #focusBack = new Map<HTMLElement, Element | null>();
  #fromList = false; // the match on its way was picked in the list

  // DOM refs
  readonly elTitle = document.getElementById("matchTitle")!;
  readonly elPill = document.getElementById("scorePill")!;
  readonly elRoundScreen = document.getElementById("roundScreen")!;
  readonly elTopbar = document.getElementById("topbar")!;
  readonly elDock = document.getElementById("dock")!;
  readonly elSpeeds = document.getElementById("speedList")!;
  readonly elRoundStrip = document.getElementById("roundStrip")!;
  readonly elMultiPicker = document.getElementById("multiPicker")!;
  readonly elSelectP1 = document.getElementById("selectP1") as HTMLSelectElement;
  readonly elSelectP2 = document.getElementById("selectP2") as HTMLSelectElement;
  readonly elScrubber = document.getElementById("scrubber") as HTMLInputElement;
  readonly elTimeReadout = document.getElementById("timeReadout")!;
  readonly elStageHud = document.getElementById("stageHud")!;
  readonly elLoading = document.getElementById("loadingOverlay")!;
  readonly elLoadingText = document.getElementById("loadingText")!;
  readonly elError = document.getElementById("errorOverlay")!;
  readonly elErrorText = document.getElementById("errorText")!;

  readonly btnPlay = document.getElementById("btnPlay")!;
  readonly btnStepBack = document.getElementById("btnStepBack")!;
  readonly btnStepFwd = document.getElementById("btnStepFwd")!;
  readonly btnPrevRound = document.getElementById("btnPrevRound")!;
  readonly btnNextRound = document.getElementById("btnNextRound")!;
  readonly btnAutoNext = document.getElementById("btnAutoNext")!;
  readonly btnViewMode = document.getElementById("btnViewMode")!;
  readonly btnAudio = document.getElementById("btnAudio")!;
  readonly btnFullscreen = document.getElementById("btnFullscreen")!;

  #mute = () => {}; // set with the other sound controls
  #touchPad = new TouchPad(document.getElementById("touchPad")!);
  #touch: { of: ParsedReplay; match: TouchMatch | null } | null = null;
  #layOut = () => {}; // set in #setupResizeObserver
  #intro = new MatchIntro(document.getElementById("intro")!);
  #opening = 0; // counts up, so a slow download cannot replace a newer choice
  #waiting: ParsedReplay | null = null;

  constructor() {
    this.renderer = new BoardRenderer(this.canvas);
    this.#bindUI();
    this.#syncSettingsUI();
    this.#renderRecent();
    void this.#renderSamples();
    this.#setupResizeObserver();
    this.#loadFontAndBackground();
    this.#startLoop();
    this.#bootInitialReplay();
    this.#initDirectory();
  }

  async #initDirectory() {
    try {
      this.directory = await loadDirectory();
      const syncEl = document.getElementById("dirSyncLabel");
      if (syncEl && this.directory.syncedAt) {
        syncEl.textContent = `${this.directory.syncedAt.slice(5, 10)} 기준`;
      }
      this.#syncProxyButtons();
      this.#renderRankingList();
      this.#renderSearchResults("");
    } catch {
      // Non-fatal if gzip unsupported
    }
  }

  #syncProxyButtons() {
    const hasProxy = Boolean(getChProxyUrl());
    const refreshBtn = document.getElementById("btnLiveRefreshLb");
    if (refreshBtn) refreshBtn.style.display = hasProxy ? "inline-flex" : "none";
  }

  #setupResizeObserver() {
    const updateSize = () => {
      const r = this.stageEl.getBoundingClientRect();
      const pad = this.#touchPad.el;
      const low = pad.offsetParent && getComputedStyle(pad).position !== "absolute" ? pad : this.elDock; // beside the board on a phone held sideways
      const bottom = Math.max(0, r.bottom - low.getBoundingClientRect().top);
      this.stageEl.style.setProperty("--dock", `${bottom}px`);
      const top = this.elMultiPicker.classList.contains("visible") ? this.elMultiPicker : this.elTopbar;
      this.renderer.resize(r.width, r.height, {
        top: Math.max(0, top.getBoundingClientRect().bottom - r.top),
        bottom
      });
      this.#renderFrame();
    };
    const ro = new ResizeObserver(updateSize);
    for (const el of [this.stageEl, this.elTopbar, this.elMultiPicker, this.elDock, this.#touchPad.el]) ro.observe(el);
    this.#layOut = updateSize;
    window.addEventListener("orientationchange", () => setTimeout(updateSize, 120));
    updateSize();
  }

  async #loadFontAndBackground() {
    // Canvas text does not trigger or wait for web fonts by itself
    document.fonts?.load('20px "Gidole"').then(() => this.#renderFrame(), () => {});
    this.#applyBackground(loadBackground());
  }

  #applyBackground(url: string | null) {
    if (!url) {
      this.renderer.setBackground(null);
      this.#renderFrame();
      return;
    }
    const img = new Image();
    img.onload = () => {
      this.renderer.setBackground(img);
      this.#renderFrame();
    };
    img.src = url;
  }

  async #pickBackground(file: File) {
    const src = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = src;
      await img.decode();
      const k = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      const url = c.toDataURL("image/jpeg", 0.82);
      this.#applyBackground(url);
      this.#toast(saveBackground(url) ? "배경을 바꿨어요" : "바꿨는데 저장은 안 돼서 다시 열면 풀려요");
    } catch {
      this.#toast("이미지를 열지 못했어요");
    } finally {
      URL.revokeObjectURL(src);
    }
  }

  /** The match the address asked to play at once (?play=<round>&at=<frame>): a reload does so again. */
  #playsFrom = new URLSearchParams(location.search).has("play") ? extractReplayId(location.hash.slice(1)) : null;

  async #bootInitialReplay() {
    this.#probePictures();
    const link = document.getElementById("channelLink")!;
    const pages = !BUNDLED && location.protocol.startsWith("http"); // the site around the viewer
    if (!pages) link.remove();
    document.getElementById("btnErrorDemo")!.classList.toggle("hidden", pages);
    window.addEventListener("hashchange", () => {
      const id = this.#idInAddress();
      if (id && id !== this.#idNow) void this.loadFromId(id);
    });
    const q = new URLSearchParams(location.search);
    const id = this.#idInAddress() || extractReplayId(location.search);
    if (id && pages && !q.has("play") && this.settings.showOverview) return location.replace(`./#/match/${encodeURIComponent(id)}`); // the site shows what a match was
    if (id && canPlay(id)) return this.loadFromId(id, q.has("play") ? { round: Number(q.get("play")) || 0, frame: Number(q.get("at")) || 0 } : undefined);
    if (pages) return this.#openModal("modalLoad");
    if (BUNDLED && canPlay(FEATURED_REPLAYS[0].id)) return this.loadFromId(FEATURED_REPLAYS[0].id);
    this.loadParsed(parseReplayJSON(await loadOfflineDemoReplay()), true);
  }

  /** Also without the "R:": only a plain #<id> survives in the address bar of a hosted page. */
  #idInAddress() {
    return extractReplayId(location.hash.slice(1));
  }

  /** The address names the match on screen, so that a reload or a copied link gets the same one. */
  #setAddress() {
    const id = this.replay && realId(this.replay.id) ? this.replay.id : "";
    this.#idNow = id;
    try {
      if (BUNDLED) {
        if (id) location.hash = id;
      } else history.replaceState(history.state, "", location.pathname + (this.#playsFrom && this.#playsFrom === id ? location.search : "") + (id ? `#R:${id}` : ""));
    } catch {
      // ignore in sandboxed iframes
    }
  }

  async loadFromId(id: string, at?: Spot) {
    if (!canPlay(id)) {
      this.#fromList = this.#isOpen("modalLoad");
      this.#hideModals();
      this.#showNotBundled(id);
      return;
    }
    const job = ++this.#opening;
    this.#idNow = id;
    this.#beforeOpening(id, !!at);
    this.#showLoading("경기 불러오는 중…");
    try {
      const { raw, text, copy } = await fetchReplayById(id, this.#download.signal);
      if (job !== this.#opening) return; // closed, or another match was picked meanwhile
      const parsed = parseReplayJSON(raw);
      this.#remember(parsed, text);
      this.#present(parsed, copy ? "copy" : "server", at);
    } catch (err) {
      if (job === this.#opening) this.#failed(err, id);
    }
  }

  async loadFromFile(file: File) {
    const job = ++this.#opening;
    this.#idNow = "";
    this.#beforeOpening();
    this.#showLoading("파일 읽는 중…");
    try {
      const text = await file.text();
      if (job !== this.#opening) return;
      const parsed = parseReplayJSON(JSON.parse(text));
      if (!BUNDLED) this.#remember(parsed, text);
      this.#present(parsed, "file");
    } catch (err) {
      if (job === this.#opening) this.#failed(err);
    }
  }

  /** Files picked together: the touches first, so that the replay finds them. */
  async loadFromFiles(files: File[]) {
    const isTouch = await Promise.all(files.map(async (f) => (await f.slice(0, TOUCH_HEAD.length).text()) === TOUCH_HEAD));
    const replay = files.find((_, i) => !isTouch[i]);
    if (replay) for (const f of files.filter((_, i) => isTouch[i])) await keepTouches(await f.text());
    if (replay) await this.loadFromFile(replay);
    else await this.#gotTouches(await files[0].text());
  }

  // ===== FINGERS =====

  /** A file with touches was opened: for the match on screen, or for one opened later. */
  async #gotTouches(text: string) {
    await keepTouches(text);
    const r = this.replay;
    const match = r && (await touchesFor(r, text));
    if (r && match) {
      this.#touch = { of: r, match };
      this.#hideModals();
      this.#set({ showTouch: true });
      this.#syncTouch();
      return this.#toast("손가락을 리플레이에 맞췄어요");
    }
    const note = r ? "이 경기 때 터치가 아니에요. 저장했으니 그때 한 경기를 열면 손가락이 같이 보여요" : "터치 기록을 저장했어요. 이제 그때 한 경기를 열면 손가락이 같이 보여요";
    document.getElementById("loadNote")!.textContent = note;
    this.#toast(note);
  }

  /** Looks for the touches of a match that was opened; true if there are some. */
  async #findTouches(parsed: ParsedReplay): Promise<boolean> {
    if (this.#touch?.of === parsed) return !!this.#touch.match;
    const match = await touchesFor(parsed).catch(() => null);
    if (this.#touch?.of !== parsed && (this.replay === parsed || this.#waiting === parsed)) this.#touch = { of: parsed, match };
    this.#syncTouch();
    return !!match;
  }

  #touchesNow() {
    return this.#touch && this.#touch.of === this.replay ? this.#touch.match : null;
  }

  /** The small phone screen is there when this round's fingers are known and wanted. */
  #syncTouch() {
    const match = this.#touchesNow();
    const track = match?.rounds[this.roundIdx] ?? null;
    const el = this.#touchPad.el;
    const on = !!track && this.settings.showTouch;
    const was = !el.classList.contains("hidden");
    this.#touchPad.track = track;
    el.classList.toggle("hidden", !on);
    document.querySelector(".app")!.classList.toggle("with-touch", on);
    if (on) el.style.setProperty("--shape", String(this.#touchPad.shape));
    if (on && !was && match && getComputedStyle(el).position === "absolute" && this.viewMode === "2p") {
      // No room for two boards beside it: the one these fingers played
      this.viewMode = this.replay!.players[this.slotIndices[1]]?.id === match.userId && this.slotIndices[1] !== this.slotIndices[0] ? "p2" : "p1";
      this.#syncViewModeBtn();
    }
    const n = track?.strays.length ?? 0;
    const stray = document.getElementById("btnStray") as HTMLButtonElement;
    stray.innerHTML = n ? `애매한 터치 <b>${n}</b> ›` : "";
    stray.disabled = !n;
    this.#layOut();
    this.#renderFrame();
  }

  /** To a second before the next touch that lay between two buttons, or on none. */
  #nextStray() {
    const all = this.#touchPad.track?.strays;
    if (!all?.length || !this.runner) return;
    const now = this.runner.frame / 0.06;
    const next = all.find((t) => t > now + 1100) ?? all[0];
    this.#seekTo(Math.max(0, Math.round((next - 1000) * 0.06)));
    this.setPlaying(true);
    this.#syncTransportUI();
  }

  /** Into the list of recent matches, with its file. */
  #remember(parsed: ParsedReplay, text: string) {
    if (!realId(parsed.id)) return;
    saveRecentReplay(recentItem(fromReplay(parsed, slotsFor(parsed))), text);
    this.#renderRecent();
  }

  // ===== OVERVIEW, THEN THE PLAYERS COME IN, THEN PLAY =====

  /** With the overview on, it opens at once and fills in when the match is there; the list stays open below it. */
  #beforeOpening(id = "", plays = false) {
    this.#intro.skip();
    document.getElementById("loadNote")!.textContent = "";
    this.#dropClip = this.#clip.active;
    if (this.#dropClip) this.#clip.stop();
    this.#download.abort();
    this.#download = new AbortController();
    this.#fromList = this.#isOpen("modalLoad");
    if (this.playing) {
      this.setPlaying(false);
      this.#resume = true; // unless the new one takes its place
    }
    if (plays || !this.settings.showOverview) return this.#hideModals();
    document.getElementById("overviewBody")!.innerHTML = `<div class="ov-wait"><span>경기 불러오는 중…</span></div>`;
    for (const b of ["btnOverviewKeep", "btnOverviewOwn", "btnOverviewOfficial", "btnOverviewWeb"]) document.getElementById(b)!.classList.add("hidden");
    const go = document.getElementById("btnOverviewPlay") as HTMLButtonElement;
    go.disabled = true;
    go.textContent = APP ? IN_GAME : HERE;
    this.#openModal("modalOverview");
    if (!APP || !realId(id)) return;
    // TETR.IO needs only the id, so a slow download need not be waited for (it goes on meanwhile)
    const job = this.#opening;
    setTimeout(() => {
      if (job !== this.#opening || !go.disabled) return;
      go.disabled = false;
      go.onclick = () => this.#official(id);
    }, 1000);
  }

  /** TETR.IO shows a match itself as long as it still has it: in the app that is the way to watch. */
  #present(parsed: ParsedReplay, from: "server" | "copy" | "file", at?: Spot) {
    this.#hideOverlays();
    const plays = PLAYABLE.has(parsed.gamemode.toLowerCase());
    if (plays && (at || !this.settings.showOverview)) return void this.#start(parsed, at?.round ?? 0, at?.frame);
    this.#waiting = parsed;
    const slots = slotsFor(parsed).slice(0, parsed.players.length);
    const match = fromReplay(parsed, slots);
    const id = realId(parsed.id) ? parsed.id : "";
    const names = slots.map((i) => parsed.players[i].username);
    if (!this.replay) this.elTitle.textContent = names.join(" vs ");
    const body = document.getElementById("overviewBody")!;
    body.innerHTML = (plays ? "" : `<div class="hint-card">이 모드는 테트리오에서만 볼 수 있어요.</div>`) + overviewHtml(match, { link: !!document.getElementById("channelLink"), plays });
    body.scrollTop = 0;
    fillStandings(body, match);
    void fillPace(body, async () => (await analyzeRound(parsed, 0)).pace, (frame) => void this.#start(parsed, 0, frame));
    body.querySelectorAll<HTMLElement>("[data-round]").forEach((b) => b.addEventListener("click", () => void this.#start(parsed, Number(b.dataset.round))));
    const go = document.getElementById("btnOverviewPlay") as HTMLButtonElement;
    const own = document.getElementById("btnOverviewOwn") as HTMLButtonElement;
    const link = document.getElementById("btnOverviewOfficial") as HTMLAnchorElement;
    const inGame = !plays || (!!APP && !!id && from !== "file" && stillThere(parsed.ts, from === "copy"));
    go.textContent = inGame ? IN_GAME : HERE;
    go.disabled = inGame && !id;
    go.onclick = () => (!inGame ? void this.#start(parsed, 0) : APP ? void this.#inGame(match, id) : this.#official(id));
    own.classList.toggle("hidden", !inGame || !plays);
    own.onclick = () => void this.#start(parsed, 0);
    link.classList.toggle("hidden", !!APP || !id || !plays);
    leadOut(link, id);
    const web = document.getElementById("btnOverviewWeb") as HTMLAnchorElement;
    web.classList.toggle("hidden", !DESKTOP || !id);
    web.href = webUrl(id);
    this.#syncKeep(id);
    own.textContent = "여기서 보기";
    if (plays)
      void this.#findTouches(parsed).then((found) => {
        if (found && this.#waiting === parsed) (inGame ? own : go).textContent = inGame ? "터치랑 보기" : "▶ 터치랑 보기";
      });
    this.#openModal("modalOverview");
  }

  /** The button that keeps this match on the device for good. */
  #syncKeep(id: string) {
    const b = document.getElementById("btnOverviewKeep")!;
    const kept = !!loadRecentReplays().find((x) => x.id === id)?.keep;
    b.classList.toggle("hidden", !id || !!BUNDLED);
    b.classList.toggle("active", kept);
    b.setAttribute("aria-pressed", String(kept));
    b.textContent = kept ? "보관함" : "보관";
    b.onclick = async () => {
      const done = await keepReplay(id, !kept);
      this.#toast(!done ? "이 기기에는 저장이 안 돼요" : kept ? "보관을 풀었어요" : "저장했어요. 이제 지워져도 열려요");
      this.#syncKeep(id);
      this.#renderRecent();
    };
  }

  #official(id: string) {
    if (APP || DESKTOP) location.href = officialUrl(id); // the app opens it over this page, Desktop beside it
    else window.open(officialUrl(id), "_blank", "noopener");
  }

  /** In the app: the same entrance, then TETR.IO plays it. The overview is still there on the way back. */
  async #inGame(match: MatchInfo, id: string) {
    const job = ++this.#opening;
    this.setPlaying(false);
    if (this.settings.showIntro) {
      await this.#intro.play(match, () => this.audio.play(cue("intro")));
      if (job !== this.#opening) return;
    }
    this.#official(id);
  }

  async #start(parsed: ParsedReplay, round: number, frame = 0) {
    const job = ++this.#opening;
    this.#waiting = null;
    this.#hideModals();
    try {
      new RoundRunner(parsed, round); // before anything on screen changes
    } catch {
      return this.#showError("이 경기는 뷰어에서 재생하지 못해요.", realId(parsed.id) ? parsed.id : "");
    }
    this.loadParsed(parsed, false, round);
    if (frame) this.#jump(round, frame, false);
    if (this.settings.showIntro) {
      await this.#intro.play(fromReplay(parsed, this.slotIndices), () => this.audio.play(cue("intro")));
      if (job !== this.#opening) return;
    }
    this.setPlaying(true);
  }

  /** Closing the overview goes back to where it was opened; with nothing behind it, the match waits on its first frame. */
  #closeOverview() {
    this.#opening++;
    this.#download.abort();
    this.#intro.skip();
    this.#hideOverlays();
    document.getElementById("modalOverview")!.classList.add("hidden");
    this.#syncBehind();
    const parsed = this.#waiting;
    this.#waiting = null;
    const list = this.#isOpen("modalLoad");
    if (this.replay) {
      this.#setAddress();
      if (!list) this.#closeAllModals();
      return;
    }
    this.elTitle.textContent = "리플레이";
    if (list) return;
    if (this.#cameFromSite) history.back();
    else if (parsed && PLAYABLE.has(parsed.gamemode.toLowerCase())) this.loadParsed(parsed, false);
    else this.#openModal("modalLoad");
  }

  loadParsed(parsed: ParsedReplay, autoPlay = true, round = 0) {
    this.#hideOverlays();
    this.#resume = false;
    this.replay = parsed;
    this.elDock.style.visibility = "";
    this.#setAddress();
    this.slotIndices = slotsFor(parsed);
    const two = parsed.isMultiplayer && parsed.players.length >= 2;
    if (!two) this.viewMode = "p1";
    else if (this.btnViewMode.style.display === "none") this.viewMode = "2p"; // after another match for two it stays as it was
    this.btnViewMode.style.display = two ? "" : "none";
    this.#syncViewModeBtn();

    if (parsed.players.length > 2) {
      this.elMultiPicker.classList.add("visible");
      const opts = parsed.players
        .map((p, i) => `<option value="${i}">${escHtml(p.username)}</option>`)
        .join("");
      this.elSelectP1.innerHTML = opts;
      this.elSelectP2.innerHTML = opts;
      this.elSelectP1.value = String(this.slotIndices[0]);
      this.elSelectP2.value = String(this.slotIndices[1]);
    } else {
      this.elMultiPicker.classList.remove("visible");
    }

    void this.#findTouches(parsed);
    this.btnAutoNext.style.visibility = parsed.rounds.length > 1 ? "" : "hidden";
    this.#buildRoundPills();
    this.selectRound(round, autoPlay);
  }

  #syncHeader() {
    const r = this.replay;
    if (!r) return;
    const [i1, i2] = this.slotIndices;
    const p1 = r.players[i1];
    const p2 = r.players[i2];
    if (!r.isMultiplayer || !p1 || !p2) {
      this.elTitle.innerHTML = `<span class="w">Watching</span><span><em>${escHtml(p1?.username || "Solo")}</em></span><span>play <em>${escHtml(modeName(r.gamemode.toLowerCase(), r.players.length))}</em></span>`;
      this.elPill.hidden = true;
      return;
    }
    this.elTitle.innerHTML =
      `<span class="w">Watching</span><span class="v"><em>${escHtml(p1.username)}</em> vs <em>${escHtml(p2.username)}</em><i class="c">,</i></span>` +
      `<span>Round <em>${this.roundIdx + 1}<small>/${r.rounds.length}</small></em></span><span class="s" id="titleScore"></span>`;
    const set = (id: string, v: string) => (document.getElementById(id)!.textContent = v);
    const target = firstTo(fromReplay(r, this.slotIndices));
    const ft = target ? ` FT${target}` : "";
    set("pillMode", `${MULTI_NAMES[r.gamemode.toLowerCase()] || "VERSUS"}${ft}`);
    set("pillName1", p1.username);
    set("pillName2", p2.username);
    set("rsName1", p1.username);
    set("rsName2", p2.username);
    this.elPill.hidden = false;
    this.#syncScore();
  }

  /** Set score as of the current moment, so later results are not given away. */
  #scoreNow(): number[] {
    const r = this.replay!;
    if (this.runner?.isEnded) return r.rounds[this.roundIdx].scoreAfter;
    return this.roundIdx > 0 ? r.rounds[this.roundIdx - 1].scoreAfter : r.players.map(() => 0);
  }

  #syncScore() {
    if (!this.replay?.isMultiplayer) return;
    const now = this.#scoreNow();
    const [a, b] = this.slotIndices.map((i) => String(now[i] ?? 0));
    const set = (id: string, v: string) => {
      const el = document.getElementById(id);
      if (el && el.textContent !== v) el.textContent = v;
    };
    set("pillScore1", a);
    set("pillScore2", b);
    set("rsScore1", a);
    set("rsScore2", b);
    set("titleScore", `${a} - ${b}`);
  }

  #syncRoundScreen() {
    const more = !!this.replay && this.roundIdx < this.replay.rounds.length - 1;
    const show = this.#endedByPlay && this.playing && this.settings.autoNext && more && this.#endMs >= SCORE_SCREEN_AT;
    if (show === this.elRoundScreen.classList.contains("show")) return;
    this.elRoundScreen.classList.toggle("show", show);
    const win = this.runner?.round.winnerUserId;
    this.elRoundScreen.querySelectorAll(".rs-half").forEach((el, i) => {
      el.classList.toggle("won", show && this.replay!.players[this.slotIndices[i]]?.id === win);
    });
  }

  /** After the last round has played out, what one wants next is one tap away. */
  #syncAgain() {
    const last = !!this.replay && this.roundIdx === this.replay.rounds.length - 1;
    const show = last && this.#endedByPlay && !this.playing && this.#endMs > 1800 && !this.#reel && !this.#loop && !this.#clip.active;
    document.getElementById("again")!.classList.toggle("hidden", !show);
  }

  #buildRoundPills() {
    const r = this.replay;
    if (!r || r.rounds.length <= 1) {
      this.elRoundStrip.classList.add("hidden");
      return;
    }
    this.elRoundStrip.classList.remove("hidden");
    const p1Id = r.players[this.slotIndices[0]]?.id;
    const p2Id = r.players[this.slotIndices[1]]?.id;

    this.elRoundStrip.innerHTML = r.rounds
      .map((rd, idx) => {
        const dotCls = rd.winnerUserId === p1Id ? "p1" : rd.winnerUserId === p2Id ? "p2" : "";
        return `<button class="round-pill ${dotCls} ${idx === this.roundIdx ? "active" : ""}" data-round="${idx}" title="${idx + 1}라운드">${idx + 1}</button>`;
      })
      .join("");

    this.elRoundStrip.querySelectorAll<HTMLButtonElement>(".round-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.selectRound(Number(btn.dataset.round), true);
        this.#sayRound();
      });
    });
  }

  #sayRound() {
    this.#flashHud(`${this.roundIdx + 1}라운드`);
  }

  selectRound(index: number, autoPlay = true) {
    if (!this.replay) return;
    this.#reel = null;
    this.#loop = null;
    this.#marks = [];
    const clamped = Math.max(0, Math.min(index, this.replay.rounds.length - 1));
    this.roundIdx = clamped;
    this.#endMs = 0;
    this.#endedByPlay = false;
    this.#frameAcc = 0;

    this.runner = new RoundRunner(this.replay, clamped, (playerIdx, ev) => {
      if (!this.replay?.isMultiplayer) return this.audio.play(ev, 0);
      const side = this.slotIndices.findIndex((i) => this.#simIndex(i) === playerIdx);
      if (this.viewMode === "2p" ? side >= 0 : side === (this.viewMode === "p1" ? 0 : 1)) this.audio.play(ev, this.viewMode !== "2p" ? 0 : side ? 0.35 : -0.35);
    });

    this.elScrubber.max = String(Math.max(1, this.runner.maxFrame));
    this.elScrubber.value = "0";
    this.setPlaying(autoPlay);

    this.elRoundStrip.querySelectorAll<HTMLButtonElement>(".round-pill").forEach((btn) => {
      const active = Number(btn.dataset.round) === clamped;
      btn.classList.toggle("active", active);
      if (active) btn.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    });

    this.#syncHeader();
    this.#syncTransportUI();
    this.#renderFrame();
    this.#syncTouch();
    void this.#loadMarks();
  }

  /** Where a player of the match sits in this round; -1 for someone who was not in it (rooms with more than two). */
  #simIndex(player: number): number {
    return this.runner?.players.findIndex((p) => p.data.userId === this.replay?.players[player]?.id) ?? -1;
  }

  // ===== BIG MOMENTS, LOOP, CLIPS =====

  async #loadMarks() {
    const { replay, roundIdx } = this;
    this.#syncMarks();
    if (!replay) return;
    const a = await analyzeRound(replay, roundIdx).catch(() => null);
    if (!a || this.replay !== replay || this.roundIdx !== roundIdx) return;
    this.#marks = [...a.highlights].sort((x, y) => y.score - x.score).slice(0, 8).sort((x, y) => x.f - y.f);
    this.#syncMarks();
  }

  #syncMarks() {
    const max = Math.max(1, this.runner?.maxFrame ?? 1);
    const at = (f: number) => `${((Math.min(f, max) / max) * 100).toFixed(2)}%`;
    const span = this.#loop
      ? `<i class="span" style="left:${at(this.#loop.a)};width:${(((Math.min(this.#loop.b ?? this.#loop.a, max) - this.#loop.a) / max) * 100).toFixed(2)}%"></i>`
      : "";
    const right = this.replay?.isMultiplayer ? this.#simIndex(this.slotIndices[1]) : -1;
    const marks = this.settings.showMarkers ? this.#marks.map((h) => `<i style="left:${at(h.f)};border-top-color:var(--p${h.p === right ? 2 : 1})"></i>`).join("") : "";
    document.getElementById("markers")!.innerHTML = span + marks;
    this.#syncChips();
  }

  /** Small buttons over the stage for whatever is running, so it can be ended there. */
  #syncChips() {
    const items: [kind: string, text: string, close: boolean][] = [];
    if (this.#clip.active) items.push(["clip", `${Math.floor(this.#clip.seconds)}초 · 녹화 끝내기`, false]);
    if (this.#reel) items.push(["reel", `${this.#reel.at + 1}/${this.#reel.items.length} · ${this.#reel.items[this.#reel.at].label.replace(/ \(.*/, "")}`, true]);
    if (this.#loop) items.push(["loop", this.#loop.b == null ? "여기까지 반복" : "구간 반복", this.#loop.b != null]);
    const html = items.map(([k, text, close]) => `<button data-chip="${k}"><span>${text}</span>${close ? "<i>✕</i>" : ""}</button>`).join("");
    const el = document.getElementById("chips")!;
    if (el.dataset.html !== html) {
      el.dataset.html = html;
      el.innerHTML = html;
    }
  }

  #jump(round: number, frame: number, play = true) {
    if (round !== this.roundIdx) this.selectRound(round, false);
    this.#seekTo(Math.max(0, frame));
    this.setPlaying(play);
    this.#renderFrame();
  }

  #gotoMoment(dir: 1 | -1) {
    const now = this.runner?.frame ?? 0;
    const starts = this.#marks.map((h) => ({ h, f: Math.max(0, h.f - REEL_LEAD) }));
    const hit = dir > 0 ? starts.find((x) => x.f > now + 5) : starts.reverse().find((x) => x.f < now - 45);
    if (!hit) return this.#toast(dir > 0 ? "이 라운드엔 명장면이 더 없어요" : "앞에는 명장면이 없어요");
    this.#jump(this.roundIdx, hit.f, this.playing);
    this.#flashHud(hit.h.label, "center", 900);
  }

  /** Plays the moments back to back in match order; ones that overlap become a single stretch. */
  #playReel(list: Highlight[]) {
    const items: ReelItem[] = [];
    for (const h of [...list].sort((a, b) => a.round - b.round || a.f - b.f)) {
      const f = Math.max(0, h.f - REEL_LEAD);
      const to = h.to + REEL_LEAD;
      const last = items[items.length - 1];
      if (last && last.round === h.round && f <= last.to) {
        last.to = Math.max(last.to, to);
        if (h.score > last.score) Object.assign(last, { label: h.label, score: h.score });
      } else items.push({ round: h.round, f, to, label: h.label, score: h.score });
    }
    if (!items.length) return this.#toast("명장면이 없어요");
    this.#closeAllModals();
    this.#reelTo(items, 0);
  }

  #reelTo(items: ReelItem[], at: number) {
    this.#jump(items[at].round, items[at].f);
    this.#loop = null;
    this.#reel = { items, at }; // after the jump, which clears it on a round change
    this.#syncMarks();
  }

  async #startReel() {
    if (this.#reel) {
      this.#reel = null;
      this.#syncChips();
      return;
    }
    const replay = this.replay;
    if (!replay) return;
    this.#closeAllModals();
    this.#toast("명장면 찾는 중…");
    const all: Highlight[] = [];
    for (let i = 0; i < replay.rounds.length; i++) all.push(...(await analyzeRound(replay, i).catch(() => ({ highlights: [] }))).highlights);
    if (this.replay === replay) this.#playReel(all.sort((a, b) => b.score - a.score).slice(0, 10));
  }

  /** Runs after each played step: ends of a loop, of a moment, and of a clip. */
  #afterStep() {
    const r = this.runner!;
    // The window lets playback that was moved past the loop carry on
    if (this.#loop?.b != null && r.frame >= this.#loop.b && r.frame < this.#loop.b + 30) {
      if (this.#clipToLoopEnd) this.#clip.stop();
      this.#seekTo(this.#loop.a);
    } else if (this.#reel && (r.frame >= this.#reel.items[this.#reel.at].to || r.isEnded)) {
      const { items, at } = this.#reel;
      if (at + 1 < items.length) this.#reelTo(items, at + 1);
      else {
        this.#reel = null;
        this.setPlaying(false);
        this.#clip.stop();
        this.#syncChips();
      }
    }
  }

  #loopStart() {
    if (!this.runner) return;
    this.#reel = null;
    this.#loop = { a: this.runner.frame, b: null };
    this.#flashHud("반복 시작점");
    this.#syncMarks();
  }

  #loopEnd() {
    if (!this.runner) return;
    if (!this.#loop) return this.#toast("시작점부터 찍어 주세요");
    if (this.runner.frame - this.#loop.a < 15) return this.#toast("구간이 너무 짧아요");
    this.#loop.b = Math.min(this.runner.frame, this.runner.maxFrame);
    this.#jump(this.roundIdx, this.#loop.a);
    this.#flashHud("구간 반복");
    this.#syncMarks();
  }

  #loopClear() {
    this.#loop = null;
    this.#syncMarks();
  }

  #loopNext() {
    if (!this.#loop) this.#loopStart();
    else if (this.#loop.b == null) this.#loopEnd();
    else this.#loopClear();
  }

  async #toggleClip() {
    if (this.#clip.active) return this.#clip.stop();
    if (!this.runner || !this.replay) return;
    if (!ClipRecorder.supported) return this.#toast("이 브라우저는 녹화가 안 돼요");
    this.#closeAllModals();
    const loop = this.#loop;
    this.#clipToLoopEnd = loop?.b != null;
    if (this.#clipToLoopEnd) this.#seekTo(loop!.a);
    this.setPlaying(true);
    this.#renderFrame();
    const name = this.#fileBase(); // of the match recorded, whatever is open at the end
    this.#dropClip = false;
    const sound = this.audio.record();
    let job;
    try {
      job = this.#clip.start(this.canvas, this.renderer.frameRect, sound?.stream ?? null);
    } catch {
      sound?.done();
      return this.#toast("녹화를 시작하지 못했어요");
    }
    this.#syncChips();
    try {
      const { blob, ext } = await job;
      if (this.#dropClip) return this.#toast("녹화를 그만뒀어요");
      this.#clipFile = new File([blob], `${name}.${ext}`, { type: blob.type });
      const video = document.getElementById("clipVideo") as HTMLVideoElement;
      if (video.src) URL.revokeObjectURL(video.src);
      video.src = URL.createObjectURL(blob);
      document.getElementById("clipTitle")!.textContent = `클립 · ${(blob.size / 1048576).toFixed(1)} MB`;
      document.getElementById("btnClipShare")!.style.display = canShare(this.#clipFile) ? "" : "none";
      this.setPlaying(false);
      this.#openModal("modalClip");
    } catch {
      this.#toast("녹화하지 못했어요");
    } finally {
      sound?.done();
      this.#syncChips();
    }
  }

  #fileBase(): string {
    const r = this.replay!;
    const names = this.slotIndices.map((i) => r.players[i]?.username).filter((n, i, a) => n && a.indexOf(n) === i);
    return `${names.join("-vs-")}-R${this.roundIdx + 1}-${this.#fmtTime(this.runner?.frame ?? 0).replace(":", "m")}s`;
  }

  async #save(name: string, data: Blob) {
    const msg = await saveFile(name, data);
    if (msg) this.#toast(msg);
  }

  #shot() {
    if (!this.runner) return;
    this.#renderFrame();
    const { y, w, h } = this.renderer.frameRect;
    const copy = document.createElement("canvas");
    copy.width = w;
    copy.height = h;
    copy.getContext("2d")!.drawImage(this.canvas, 0, -y);
    copy.toBlob((b) => b && void this.#save(`${this.#fileBase()}.png`, b), "image/png");
  }

  #swapSides() {
    if (!this.replay?.isMultiplayer) return;
    this.slotIndices = [this.slotIndices[1], this.slotIndices[0]];
    if (this.viewMode !== "2p") this.viewMode = this.viewMode === "p1" ? "p2" : "p1";
    this.elSelectP1.value = String(this.slotIndices[0]);
    this.elSelectP2.value = String(this.slotIndices[1]);
    this.#syncViewModeBtn();
    this.#buildRoundPills();
    this.#syncHeader();
    this.#syncMarks();
    this.#renderFrame();
  }

  async #copyFumen(slot: number, count: number) {
    if (!this.replay || !this.runner) return;
    let code = "";
    try {
      code = boardFumen(this.replay, this.roundIdx, this.runner.frame, this.#simIndex(this.slotIndices[slot]), count);
    } catch {
      // shown below
    }
    if (!code) return this.#toast("퓨멘으로 못 바꿨어요");
    (document.getElementById("fumenText") as HTMLInputElement).value = code;
    (document.getElementById("fumenLink") as HTMLAnchorElement).href = `https://fumen.zui.jp/?${code}`;
    document.getElementById("fumenOut")!.classList.remove("hidden");
    try {
      await navigator.clipboard.writeText(code);
      this.#toast("퓨멘을 복사했어요");
    } catch {
      this.#toast("아래 칸에서 복사해 주세요");
    }
  }

  #openTools() {
    const r = this.replay;
    const multi = !!r?.isMultiplayer;
    const names = (multi ? this.slotIndices : [0]).map((i) => r?.players[i]?.username ?? "?");
    document.getElementById("fumenRow")!.innerHTML = names
      .map((n, i) => `<button class="btn" data-fumen="${i}:0">${escHtml(n)} 지금 판</button><button class="btn" data-fumen="${i}:10">${escHtml(n)} 다음 10수</button>`)
      .join("");
    document.getElementById("fumenOut")!.classList.add("hidden");
    const [title, hint] = !this.#loop ? ["여기부터 반복", "그다음 끝나는 곳을 골라요"] : this.#loop.b == null ? ["여기까지 반복", "시작점은 찍었어요"] : ["반복 끄기", "반복 중"];
    document.getElementById("loopTitle")!.textContent = title;
    document.getElementById("loopHint")!.textContent = hint;
    document.getElementById("clipHint")!.textContent = this.#loop?.b != null ? "반복 구간만 영상으로" : `소리까지 영상으로 (최대 ${CLIP_MAX}초)`;
    const button = (tool: string) => document.querySelector(`[data-tool="${tool}"]`) as HTMLButtonElement;
    for (const tool of ["prevMoment", "nextMoment", "reel", "swap"]) button(tool).classList.toggle("hidden", !multi);
    const touch = this.#touchesNow();
    document.getElementById("touchTitle")!.textContent = touch && this.settings.showTouch ? "내 터치 끄기" : "내 터치 보기";
    document.getElementById("touchHint")!.textContent = touch ? "손가락이 닿은 자리" : "앱에서 보낸 터치 기록 파일 고르기";
    for (const tool of ["official", "link"]) button(tool).disabled = !r || !realId(r.id); // files can come without an id
    this.#openModal("modalTools");
  }

  #openReport(tab?: ReportTab) {
    const r = this.replay;
    if (!r) return;
    if (tab) this.#report.tab = tab;
    const slots = r.isMultiplayer ? this.slotIndices : [0];
    const [a, b] = slots.map((i) => r.players[i]);
    document.getElementById("summaryModalTitle")!.textContent = b ? `${a.username} ${a.wins} - ${b.wins} ${b.username}` : `${a.username} · ${modeKorean(r.gamemode.toLowerCase(), 1)}`;
    this.#openModal("modalSummary"); // first, so the graphs can measure their width
    this.#report.open({
      replay: r,
      slots,
      round: this.roundIdx,
      frame: this.runner?.frame ?? 0,
      jump: (round, frame) => {
        this.#closeAllModals();
        this.#reel = null;
        this.#jump(round, frame);
        this.#syncChips();
      },
      playAll: (items) => this.#playReel(items),
      save: (name, data) => void this.#save(name, data)
    });
    this.#syncReportTabs();
  }

  #syncReportTabs() {
    const has = reportTabs(this.replay!);
    document.querySelectorAll<HTMLButtonElement>("[data-report]").forEach((b) => {
      const tab = b.dataset.report as ReportTab;
      b.classList.toggle("active", tab === this.#report.tab);
      b.classList.toggle("hidden", !has.includes(tab));
    });
  }

  #useTool(tool: string) {
    const close = () => this.#closeAllModals();
    if (tool === "prevMoment" || tool === "nextMoment") {
      close();
      this.#gotoMoment(tool === "nextMoment" ? 1 : -1);
    } else if (tool === "reel") void this.#startReel();
    else if (tool === "loop") {
      close();
      this.#loopNext();
    } else if (tool === "clip") void this.#toggleClip();
    else if (tool === "shot") {
      close();
      this.#shot();
    } else if (tool === "swap") {
      close();
      this.#swapSides();
    } else if (tool === "touch") {
      if (!this.#touchesNow()) return (document.getElementById("fileInput") as HTMLInputElement).click();
      close();
      this.#set({ showTouch: !this.settings.showTouch });
      this.#syncTouch();
    } else if (tool === "official") this.#official(this.replay!.id);
    else if (tool === "link") void this.#copyLink();
  }

  async #copyLink() {
    const { id } = this.replay!;
    this.#closeAllModals();
    try {
      await navigator.clipboard.writeText(BUNDLED ? webUrl(id) : `${location.origin}${location.pathname}#R:${id}`);
      this.#toast("링크를 복사했어요");
    } catch {
      this.#toast(`R:${id}`);
    }
  }

  setPlaying(on: boolean) {
    if (on && !this.runner) return;
    if (on && this.runner!.isEnded) {
      this.runner!.seek(0);
      this.#endMs = 0;
      this.#endedByPlay = false;
    }
    this.#scrubbing = false;
    this.playing = on;
    this.#frameAcc = 0;
    this.#syncTransportUI();
  }

  #seekTo(frame: number) {
    if (!this.runner) return;
    this.runner.seek(frame);
    this.#endMs = 0;
    this.#endedByPlay = false;
  }

  /** Single-frame stepping always pauses first. */
  stepFrames(n: number) {
    this.setPlaying(false);
    this.seekDeltaFrames(n);
  }

  seekDeltaFrames(delta: number) {
    if (!this.runner) return;
    const next = Math.max(0, Math.min(this.runner.maxFrame + 1, this.runner.frame + delta));
    this.#seekTo(next);
    this.#syncTransportUI();
    this.#renderFrame();
  }

  #startLoop() {
    const tick = (now: number) => {
      if (this.#lastRafMs === 0) this.#lastRafMs = now;
      const dt = Math.min(80, now - this.#lastRafMs);
      this.#lastRafMs = now;

      const r = this.runner;
      if (r && this.playing && !this.#scrubbing) {
        if (!r.isEnded) {
          this.#frameAcc += (dt * 60 * SPEEDS[this.speedIdx]) / 1000;
          const steps = Math.min(24, Math.floor(this.#frameAcc));
          if (steps > 0) {
            this.#frameAcc -= steps;
            for (let i = 0; i < steps && !r.isEnded; i++) r.step(true);
            this.#dangerAlarm();
            if (r.isEnded) this.audio.play(cue("finish"));
            this.#afterStep();
            this.#syncTransportUI();
          }
        } else {
          this.#endedByPlay = true;
          const more = this.settings.autoNext && !!this.replay && this.roundIdx < this.replay.rounds.length - 1;
          if (!more) this.setPlaying(false);
          else if (this.#endMs >= NEXT_ROUND_AT) this.selectRound(this.roundIdx + 1, true);
        }
        this.#renderFrame();
      }
      // The end-of-round animation keeps running after playback itself has stopped
      if (this.#endedByPlay && this.#endMs < 4000) {
        this.#endMs += dt;
        this.#renderFrame();
      }
      this.#syncRoundScreen();
      this.#syncAgain();
      if (this.#clip.active) {
        this.#clip.frame(this.canvas, this.renderer.frameRect);
        if (this.#clip.seconds >= CLIP_MAX) this.#clip.stop();
        this.#syncChips();
      }

      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /** Beep when a shown board enters the red state, at most once every 4 s of play per board. */
  #dangerAlarm() {
    for (const { sim } of this.#getActiveSlots()) {
      const red = this.renderer.isDanger(sim);
      const last = this.#danger.get(sim);
      if (red && !last?.red && !(last && sim.currentFrame - last.at < 240)) {
        this.audio.play(cue("danger"));
        this.#danger.set(sim, { red, at: sim.currentFrame });
      } else this.#danger.set(sim, { red, at: last?.at ?? -999 });
    }
  }

  #getActiveSlots(): PlayerCanvasSlot[] {
    if (!this.replay || !this.runner) return [];
    const rd = this.runner.round;
    const ended = this.runner.isEnded;

    const makeSlot = (pIdx: number): PlayerCanvasSlot | null => {
      const sim = this.runner!.players[pIdx];
      if (!sim) return null;
      return {
        sim,
        label: sim.data.username,
        isWinnerOfRound: rd.winnerUserId === sim.data.userId,
        roundEnded: ended,
        endMs: this.#endMs,
        matchOver: ended && this.#endedByPlay && this.roundIdx === this.replay!.rounds.length - 1,
        isMultiplayer: this.replay!.isMultiplayer
      };
    };

    if (!this.replay.isMultiplayer || this.runner.players.length === 1) {
      const s = makeSlot(0);
      return s ? [s] : [];
    }
    const shown = this.viewMode === "p1" ? [0] : this.viewMode === "p2" ? [1] : [0, 1];
    return shown.map((side) => makeSlot(this.#simIndex(this.slotIndices[side]))).filter((s) => s !== null);
  }

  #computeLayoutMode(slotCount: number): BoardLayoutMode {
    if (slotCount <= 1) return "full";
    const rect = this.stageEl.getBoundingClientRect();
    if (rect.width >= 720 || (rect.width > rect.height && rect.width >= 520)) {
      return "full";
    }
    return "compact";
  }

  #renderFrame() {
    if (!this.runner) return;
    const slots = this.#getActiveSlots();
    const layout = this.#computeLayoutMode(slots.length);
    this.renderer.render(slots, layout, this.settings, this.runner.frame);
    if (this.#touchPad.track && this.settings.showTouch) this.#touchPad.draw(this.runner.frame / 0.06);
  }

  #syncTransportUI() {
    const r = this.runner;
    document.getElementById("icoPause")!.style.display = this.playing ? "" : "none";
    document.getElementById("icoPlay")!.style.display = this.playing ? "none" : "";
    this.elSpeeds.querySelectorAll("button").forEach((b, i) => b.classList.toggle("active", i === this.speedIdx));
    document.getElementById("speedState")!.textContent = `${SPEEDS[this.speedIdx]}x`;
    document.getElementById("btnSpeed")!.classList.toggle("active", SPEEDS[this.speedIdx] !== 1);
    this.btnAutoNext.classList.toggle("active", this.settings.autoNext);
    document.getElementById("autoNextState")!.textContent = this.settings.autoNext ? "켬" : "끔";
    const rounds = this.replay?.rounds.length ?? 1;
    (this.btnNextRound as HTMLButtonElement).disabled = this.roundIdx >= rounds - 1;

    if (!r) return;
    const cur = Math.min(r.frame, r.maxFrame);
    if (!this.#scrubbing) {
      this.elScrubber.value = String(cur);
    }
    this.elScrubber.style.setProperty("--p", `${((cur / Math.max(1, r.maxFrame)) * 100).toFixed(2)}%`);
    const [min, ms] = clock(this.replay!.isMultiplayer ? cur / 60 : r.players[0].seconds);
    this.elTimeReadout.innerHTML = `${min}<small>${ms}</small> <small>/ ${this.#fmtTime(r.maxFrame)}</small>`;
    this.#syncScore();
  }

  #closeSpeeds(): boolean {
    const open = this.elSpeeds.classList.contains("open");
    this.elSpeeds.classList.remove("open");
    return open;
  }

  #syncViewModeBtn() {
    document.getElementById("viewState")!.textContent = { "2p": "1·2", p1: "1P", p2: "2P" }[this.viewMode];
    this.btnViewMode.classList.toggle("active", this.viewMode !== "2p");
  }

  #fmtTime(frames: number): string {
    const totalSec = Math.floor(frames / 60);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  /** What a tap or key just did, on the board itself; whole sentences go to #toast. */
  #flashHud(text: string, side: "left" | "center" | "right" = "center", ms = 800) {
    this.elStageHud.textContent = text;
    this.elStageHud.className = `stage-hud num show ${side === "center" ? "" : side}`;
    window.clearTimeout(this.#hudTimer);
    this.#hudTimer = window.setTimeout(() => this.elStageHud.classList.remove("show"), ms);
  }

  /** A message to read, over everything, open sheets too. */
  #toast(text: string) {
    const el = document.getElementById("toast")!;
    el.textContent = text;
    el.classList.add("show");
    window.clearTimeout(this.#toastTimer);
    this.#toastTimer = window.setTimeout(() => el.classList.remove("show"), Math.min(3000, Math.max(1600, 600 + text.length * 80)));
  }

  #showLoading(msg: string) {
    this.elError.classList.add("hidden");
    this.elLoadingText.textContent = msg;
    this.elLoading.classList.remove("hidden");
    if (!this.replay) this.elTitle.textContent = "불러오는 중…";
  }

  /** Bundled build only: this match is not on the page, so point to the ways that still work. */
  #showNotBundled(id: string) {
    this.setPlaying(false);
    this.#showError("이 경기는 여기 안 들어 있어요. 파일을 받아서 열거나 테트리오에서 볼 수 있어요.");
    const box = document.getElementById("missingActions")!;
    (box.querySelector(".get") as HTMLAnchorElement).href = `https://inoue.szy.lol/api/replay/${encodeURIComponent(id)}`;
    leadOut(box.querySelector(".official") as HTMLAnchorElement, id);
    box.classList.remove("hidden");
  }

  #playMark(id: string): string {
    return canPlay(id) ? `<span class="play-chevron">▶</span>` : `<span class="play-chevron away" title="여기 안 들어 있음">↗</span>`;
  }

  /** A bad file is said where it was picked; a match that did not come covers the stage with ways on. */
  #failed(err: unknown, id = "") {
    const said = String((err as Error)?.message);
    const msg = /[가-힣]/.test(said) ? said : id ? "이 경기를 열지 못했어요." : NOT_A_REPLAY;
    if (this.#fromList && !id) {
      this.#openModal("modalLoad");
      this.#closeOverview();
      document.getElementById("loadNote")!.textContent = msg;
      return;
    }
    this.#hideModals();
    this.#showError(msg, id, !(err instanceof LoadError && err.gone));
  }

  /** `id`: the match in question, `again`: trying once more can help. */
  #showError(msg: string, id = "", again = false) {
    document.getElementById("missingActions")!.classList.add("hidden");
    this.elLoading.classList.add("hidden");
    this.elErrorText.textContent = msg;
    this.elError.classList.remove("hidden");
    if (!this.replay) this.elTitle.textContent = "못 열었어요";
    const retry = document.getElementById("btnErrorRetry")!;
    retry.classList.toggle("hidden", !id || !again);
    retry.onclick = () => {
      if (this.#fromList) this.#openModal("modalLoad"); // under the overview again, as the first time
      void this.loadFromId(id);
    };
    const link = document.getElementById("btnErrorOfficial") as HTMLAnchorElement;
    link.classList.toggle("hidden", !realId(id));
    link.classList.toggle("primary", !again);
    leadOut(link, id);
    document.getElementById("btnErrorClose")!.textContent = this.replay ? "닫기" : "뒤로";
  }

  /** From an error or a download back to the match on screen or to the list; false when there is neither. */
  #closeOverlay(): boolean {
    if (!this.replay && !this.#fromList) return false;
    this.#opening++;
    this.#download.abort();
    this.#hideOverlays();
    if (this.replay) {
      this.#setAddress();
      this.#closeAllModals();
    } else this.#openModal("modalLoad");
    return true;
  }

  #hideOverlays() {
    this.elLoading.classList.add("hidden");
    this.elError.classList.add("hidden");
  }

  // ===== SHEETS =====

  #isOpen(id: string) {
    return !document.getElementById(id)!.classList.contains("hidden");
  }

  /** The match waits under a sheet, so that "now" is still the moment the person reacted to. A recording goes on. */
  #openModal(id: string) {
    if (this.playing && !this.#clip.active) {
      this.setPlaying(false);
      this.#resume = true;
    }
    document.getElementById(id)!.classList.remove("hidden");
    this.#syncBehind();
  }

  #hideModals() {
    (document.getElementById("clipVideo") as HTMLVideoElement).pause();
    document.querySelectorAll(".modal-backdrop").forEach((m) => m.classList.add("hidden"));
    this.#syncBehind();
  }

  /** Closes what is open and lets the match go on from where the sheet stopped it, unless an error covers it. */
  #closeAllModals() {
    this.#hideModals();
    if (!this.#resume || !this.elError.classList.contains("hidden")) return;
    this.#resume = false;
    this.playing = true; // not setPlaying: between two rounds that would start the ended one again
    this.#syncTransportUI();
  }

  /** The keyboard stays out of what is behind an open sheet, the list under an overview too, and comes back to where it was. */
  #syncBehind() {
    const covered: [HTMLElement, boolean][] = [
      [document.querySelector<HTMLElement>(".app")!, !!document.querySelector(".modal-backdrop:not(.hidden)")],
      [document.getElementById("modalLoad")!, this.#isOpen("modalOverview")]
    ];
    for (const [el, now] of covered) {
      if (now === el.inert) continue;
      if (now) this.#focusBack.set(el, document.activeElement);
      el.inert = now;
      if (!now) (this.#focusBack.get(el) as HTMLElement | null)?.focus({ preventScroll: true });
    }
  }

  /** ✕, a tap beside the sheet and (after #stepBack) Esc and the phone's back key. False when there is nothing left to close but the page. */
  #closeTop(): boolean {
    if (this.#closeSpeeds()) return true;
    const list = this.#isOpen("modalLoad");
    const bare = !this.replay && this.elError.classList.contains("hidden"); // nothing behind the sheets
    if (this.#isOpen("modalOverview")) {
      if (bare && !list) return false;
      this.#closeOverview();
    } else if (document.querySelector(".modal-backdrop:not(.hidden)")) {
      if (bare && list) return false;
      this.#closeAllModals();
    } else return !!document.querySelector(".stage-overlay:not(.hidden)") && this.#closeOverlay();
    return true;
  }

  /** The back key and Esc also go from a player's page back to the list it was opened from. */
  #stepBack(): boolean {
    const inPlayer = !this.#isOpen("modalOverview") && document.getElementById("playerDetailView")!.offsetParent;
    if (inPlayer) this.#setLoadTab(this.detailReturnTab);
    return !!inPlayer || this.#closeTop();
  }

  /** The person closes a sheet: the first one, with nothing behind it, leads back to where they came from. */
  #dismiss() {
    if (this.#closeTop()) return;
    if (this.#isOpen("modalOverview")) this.#closeOverview();
    else if (this.#isOpen("modalLoad")) this.#leave();
  }

  /** Back to the page this was opened from, else to the first page. */
  #leave() {
    if (this.#cameFromSite) history.back();
    else location.href = "./";
  }

  get #cameFromSite() {
    return document.referrer.startsWith(location.origin) && history.length > 1;
  }

  // ===== 3-TAB REPLAY BROWSER (RANKING / SEARCH / DIRECT) =====

  #setLoadTab(tab: LoadTab) {
    this.activeTab = tab;
    document.querySelectorAll<HTMLButtonElement>(".tab-btn[data-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    document.getElementById("tabRanking")!.classList.toggle("active", tab === "ranking");
    document.getElementById("tabSearch")!.classList.toggle("active", tab === "search");
    document.getElementById("tabDirect")!.classList.toggle("active", tab === "direct");

    if (tab === "ranking") {
      document.getElementById("rankingListView")!.style.display = "flex";
      document.getElementById("playerDetailView")!.style.display = "none";
    } else if (tab === "search") {
      const inp = document.getElementById("searchUserInput") as HTMLInputElement;
      setTimeout(() => inp?.focus(), 60);
    }
    document.getElementById("loadModalBody")!.scrollTop = 0;
  }

  /** Profile picture; nothing where pictures cannot be shown (see #probePictures). */
  #renderAvatarHtml(p: { id: string; av?: number }): string {
    return BUNDLED || !p.id ? "" : `<div class="avatar-box"><img src="${escHtml(getAvatarUrl({ id: p.id, av: p.av || undefined }))}" alt="" loading="lazy" decoding="async" data-who="${escHtml(p.id)}" /></div>`;
  }

  /** Pictures come from tetr.io; the lists make room for them only once one has loaded. */
  #probePictures() {
    if (BUNDLED) return;
    try {
      if (localStorage.getItem("ttr_ch_pics")) document.documentElement.classList.add("pics");
    } catch {
      // private mode
    }
    document.addEventListener("load", (e) => {
      const t = e.target;
      if (t instanceof HTMLImageElement && "rankImg" in t.dataset && t.naturalWidth > 0) {
        markRankIconReady(t.getAttribute("src") || "");
        t.parentElement?.classList.add("has-img");
      }
    }, true);
    window.addEventListener("error", (e) => {
      const t = e.target;
      if (t instanceof HTMLImageElement && "pic" in t.dataset) {
        if (noPicture(t)) return;
        t.remove();
      } else if (t instanceof HTMLImageElement && "who" in t.dataset) {
        noPicture(t);
      }
    }, true);
    const probe = new Image();
    probe.onload = () => document.documentElement.classList.add("pics");
    probe.onerror = () => document.documentElement.classList.remove("pics");
    probe.src = getAvatarUrl({ id: "5e9d4eec530bc13f9fdcd2c0" });
  }

  #renderRankBadgeHtml(rank: string): string {
    const st = getRankStyle(rank);
    const src = getRankIconUrl(rank);
    const img = src ? `<img class="rank-img" src="${escHtml(src)}" alt="" decoding="async" data-pic data-rank-img />` : "";
    return `<span class="rank-badge num${isRankIconReady(src) ? " has-img" : ""}" style="color:${st.fg};background:${st.bg};border-color:${st.border}" aria-label="${escHtml(st.label)}"><span class="rank-txt" aria-hidden="true">${st.label}</span>${img}</span>`;
  }

  /** Official standing, "≈n" for a hidden rank placed by TR, or a dash. */
  #placeOf(p: DirectoryPlayer): { text: string; est: boolean; top: number } {
    if (p.s > 0) return { text: `#${p.s}`, est: false, top: p.s };
    const es = this.directory ? estimatedPlace(this.directory.players, p) : 0;
    return es ? { text: `≈${es}`, est: true, top: es } : { text: "—", est: false, top: 0 };
  }

  #renderPlayerRowHtml(p: DirectoryPlayer, sort: SortKey = "tr", nth = 1): string {
    const est = isHidden(p);
    const place = sort === "tr" ? this.#placeOf(p) : { text: `${est ? "≈" : ""}${nth}`, est, top: nth };
    const flag = countryToFlag(p.c);
    const countryTxt = flag ? `${flag} ` : p.c ? `${escHtml(p.c)} ` : "";
    const v = SORTS[sort].get(p);
    return `<button class="player-row" data-uid="${escHtml(p.id)}">
      <span class="player-rank-num num ${place.top < 1 || place.top > 100 ? "" : `lit ${place.top === 1 ? "p1" : place.top <= 10 ? "p10" : "p100"}`} ${place.est ? "est" : ""}">${place.text}</span>
      ${this.#renderAvatarHtml(p)}
      ${this.#renderRankBadgeHtml(p.r)}
      <div class="player-main">
        <div class="player-name-line">${countryTxt}${escHtml(p.u)}</div>
        <div class="player-sub num">${p.apm.toFixed(0)} APM · ${p.pps.toFixed(2)} PPS · ${p.vs.toFixed(0)} VS</div>
      </div>
      <div class="player-right">
        <div class="player-tr num">${v > 0 ? SORTS[sort].show(v) : "—"}</div>
        <div class="player-tr-lbl num">${SORTS[sort].label}</div>
      </div>
    </button>`;
  }

  #renderRankingList() {
    const container = document.getElementById("rankingList")!;
    const all = this.directory?.players;
    if (!all?.length) {
      container.innerHTML = `<div class="hint" style="padding:12px">랭킹 불러오는 중…</div>`;
      return;
    }
    const inTop = (p: DirectoryPlayer) => (p.s >= 1 && p.s <= 100) || estimatedPlace(all, p) > 0;
    const pick: Record<RankingFilter, (p: DirectoryPlayer) => boolean> = {
      top: inTop,
      kr: (p) => p.c === "KR",
      hidden: isHidden,
      named: (p) => NAMED_SET.has(p.u.toLowerCase())
    };
    const sort = SORTS[this.sortKey];
    const have = (key: SortKey) => all.some((p) => SORTS[key].get(p) > 0);
    document.getElementById("sortRow")!.innerHTML = (Object.keys(SORTS) as SortKey[])
      .filter(have)
      .map((k) => `<button class="filter-pill ${k === this.sortKey ? "active" : ""}" data-sort="${k}">${SORTS[k].label}</button>`)
      .join("");
    const list = all
      .filter(pick[this.rankingFilter])
      .sort((a, b) => (sort.get(b) > 0 ? 1 : 0) - (sort.get(a) > 0 ? 1 : 0) || (sort.low ? sort.get(a) - sort.get(b) : sort.get(b) - sort.get(a)));
    document.getElementById("rankingNote")!.textContent =
      list.some(isHidden) ? "≈는 랭크가 ?라서 순위에 안 들어가는 유저예요. 들어간다면 몇 위쯤인지예요." : "";

    // Only those with a rank count. A "?" stands where it would, and pushes no one down
    let n = 0;
    const nth = list.map((p) => (isHidden(p) ? n + 1 : ++n));
    container.innerHTML = list.length
      ? list.map((p, i) => this.#renderPlayerRowHtml(p, this.sortKey, nth[i])).join("")
      : `<div class="hint" style="padding:12px">해당하는 유저가 없어요.</div>`;
    const byId = new Map(list.map((p) => [p.id, p]));
    container.querySelectorAll<HTMLButtonElement>(".player-row").forEach((btn) => {
      btn.addEventListener("click", () => {
        const player = byId.get(btn.dataset.uid!);
        if (player) this.#openPlayerDetail(player, "ranking");
      });
    });
  }

  async #openPlayerDetail(player: DirectoryPlayer, returnTab: LoadTab) {
    this.detailReturnTab = returnTab;
    // Switch visibly to tabRanking panel so the unified detail view renders cleanly
    document.querySelectorAll<HTMLButtonElement>(".tab-btn[data-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === returnTab);
    });
    document.getElementById("tabRanking")!.classList.add("active");
    document.getElementById("tabSearch")!.classList.remove("active");
    document.getElementById("tabDirect")!.classList.remove("active");
    document.getElementById("rankingListView")!.style.display = "none";
    document.getElementById("playerDetailView")!.style.display = "flex";
    document.getElementById("loadModalBody")!.scrollTop = 0;

    // If a live-refreshed leaderboard player has empty tl[] and proxy is set, fetch their matches live!
    let target = player;
    if (!target.tl.length && getChProxyUrl()) {
      document.getElementById("detailMatchList")!.innerHTML =
        `<div style="color:var(--muted);font-size:12px;padding:10px">최근 경기 불러오는 중…</div>`;
      try {
        target = await fetchLiveUserViaProxy(player.u);
      } catch {
        // fallback to existing data
      }
    }

    const flag = countryToFlag(target.c);
    const place = this.#placeOf(target);
    const standingTxt = place.est ? `예상 ${place.text}위 · 공식 순위 없음` : target.s > 0 ? `세계 ${place.text}` : isHidden(target) ? "공식 순위 없음" : "100위 밖";
    const d = derived(target);
    const pool = (this.directory?.players || []).filter((p) => p.tr > 0 && !isHidden(p));
    // Where each number stands among those in the list with a rank
    const about = isHidden(target) ? "≈" : "";
    const cell = (k: SortKey) => {
      const v = SORTS[k].get(target);
      if (!(v > 0)) return "";
      const n = 1 + pool.filter((p) => SORTS[k].get(p) > 0 && (SORTS[k].low ? SORTS[k].get(p) < v : SORTS[k].get(p) > v)).length;
      return `<span data-about="${SORTS[k].label}" data-more="이 목록 ${pool.length}명 중 ${about}${n}위"><strong>${SORTS[k].show(v)}</strong> ${SORTS[k].label} <small>${about}${n}위</small></span>`;
    };
    const facts = [
      target.gl ? `Glicko ${target.gl} ± ${target.rd}` : "",
      target.gp ? `${target.gp.toLocaleString()}판 ${(target.gw || 0).toLocaleString()}승` : "",
      target.br && target.br !== "z" ? `최고 랭크 ${target.br.toUpperCase()}` : "",
      target.s1 ? `시즌 1 ${target.s1}위` : "",
      target.last ? `마지막 리그 ${target.last}` : ""
    ].filter(Boolean);
    const why = isHidden(target)
      ? `<div class="hint" style="margin-top:6px">랭크가 ?인 이유: 레이팅 오차가 커서 테트리오가 랭크를 숨겨 둔 상태${target.rd ? ` (±${target.rd})` : ""}.${target.pr && target.pr !== "z" ? ` TR로만 보면 ${escHtml(target.pr.toUpperCase())}급.` : ""}</div>`
      : "";
    const extLink = document.getElementById("btnDetailProfileExt") as HTMLAnchorElement;
    const channel = document.getElementById("channelLink"); // gone where the channel pages are not
    extLink.href = `${channel ? "./#/u/" : "https://ch.tetr.io/u/"}${encodeURIComponent(target.u)}`;
    extLink.target = channel ? "" : "_blank";
    if (channel) extLink.textContent = "전체 프로필";

    document.getElementById("detailProfileCard")!.innerHTML = `
      ${this.#renderAvatarHtml(target)}
      <div style="flex:1 1 auto;min-width:0">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          ${this.#renderRankBadgeHtml(target.r)}
          <strong style="font-size:15px">${flag ? `${flag} ` : ""}${escHtml(target.u)}</strong>
          <span class="num" style="font-size:11px;color:var(--muted)">${standingTxt}</span>
        </div>
        <div class="profile-stats-grid num">
          ${(["tr", "apm", "pps", "vs", "app", "dss", "gxe", "win"] as SortKey[]).map(cell).join("")}
          <span data-about="VS/APM"><strong>${d.vsapm.toFixed(2)}</strong> VS/APM</span>
        </div>
        ${facts.length ? `<div class="hint" style="margin-top:5px">${facts.map(escHtml).join(" · ")}</div>` : ""}
        ${why}
        </div>
      </div>
    `;

    this.#renderCompare(target);

    // 40L PB button
    const sprintSlot = document.getElementById("detailSprintSlot")!;
    if (target.s40) {
      const [rid, sec, pps] = target.s40;
      sprintSlot.innerHTML = `<button class="match-row" data-replay="${escHtml(rid)}">
        <span class="wl-pill sprint">40라인</span>
        <div class="match-info">
          <div class="match-opp">40라인 최고 기록</div>
          <div class="match-meta num">${pps.toFixed(2)} PPS</div>
        </div>
        <div class="match-score num">${SORTS.s40.show(sec)} ${this.#playMark(rid)}</div>
      </button>`;
      sprintSlot.querySelector<HTMLButtonElement>(".match-row")?.addEventListener("click", () => {
        this.loadFromId(rid);
      });
    } else {
      sprintSlot.innerHTML = "";
    }

    void this.#renderArchive(target.id);

    // Recent TL Matches
    const matchListEl = document.getElementById("detailMatchList")!;
    if (!target.tl.length) {
      matchListEl.innerHTML = `<div class="hint-card">
        볼 수 있는 최근 리그 경기가 없어요. 테트리오는 리플레이를 얼마 뒤에 지워요.
      </div>`;
      return;
    }

    matchListEl.innerHTML = target.tl
      .map((m) => {
        const [rid, date, opp, myW, oppW, apm, pps, vs] = m;
        const win = myW >= oppW;
        return `<button class="match-row" data-replay="${escHtml(rid)}">
          <span class="wl-pill ${win ? "win" : "loss"}">${win ? "승" : "패"}</span>
          <div class="match-info">
            <div class="match-opp">vs ${escHtml(opp)}</div>
            <div class="match-meta num">${escHtml(date)} · ${apm.toFixed(0)} APM · ${pps.toFixed(2)} PPS · ${vs} VS</div>
          </div>
          <div class="match-score num">${myW} - ${oppW} ${this.#playMark(rid)}</div>
        </button>`;
      })
      .join("");

    matchListEl.querySelectorAll<HTMLButtonElement>(".match-row").forEach((btn) => {
      btn.addEventListener("click", () => this.loadFromId(btn.dataset.replay!));
    });
  }

  #renderCompare(me: DirectoryPlayer) {
    const box = document.getElementById("detailCompare")!;
    const others = (this.directory?.players || []).filter((p) => p.id !== me.id && p.tr > 0).sort((a, b) => b.tr - a.tr);
    box.innerHTML = `<div class="compare-row"><select class="text-input" aria-label="비교할 유저"><option value="">다른 유저와 비교…</option>${others
      .map((p) => `<option value="${escHtml(p.id)}">${escHtml(p.u)} (${this.#placeOf(p).text})</option>`)
      .join("")}</select></div><div class="compare-out"></div>`;
    const out = box.querySelector<HTMLElement>(".compare-out")!;
    box.querySelector("select")!.addEventListener("change", (e) => {
      const it = others.find((p) => p.id === (e.target as HTMLSelectElement).value);
      if (!it) return void (out.innerHTML = "");
      const two = [me, it];
      const digits: Partial<Record<SortKey, number>> = { tr: 0, apm: 1, pps: 2, vs: 1, app: 3, dss: 3, gxe: 2, win: 1, s40: 2 };
      const rows: DuelRow[] = (Object.keys(SORTS) as SortKey[])
        .map((k) => ({ label: SORTS[k].label, v: two.map((p) => SORTS[k].get(p) || null), d: digits[k], low: SORTS[k].low, unit: k === "gxe" || k === "win" ? "%" : k === "s40" ? "초" : "" }))
        .filter((r) => r.v.some((x) => x != null));
      // Both lists may hold the same match, so count each one once
      const met = new Map<string, [number, number]>();
      for (const m of me.tl) if (m[2] === it.u) met.set(m[0], [m[3], m[4]]);
      for (const m of it.tl) if (m[2] === me.u) met.set(m[0], [m[4], m[3]]);
      const won = [...met.values()].filter(([a, b]) => a > b).length;
      out.innerHTML = `${namesRow([me.u, it.u])}<section>${duelRows(rows)}</section>${
        met.size ? `<div class="hint">최근 맞대결 ${met.size}번: ${escHtml(me.u)} ${won}승, ${escHtml(it.u)} ${met.size - won}승</div>` : ""
      }`;
    });
  }

  async #renderArchive(playerId: string) {
    const box = document.getElementById("detailArchive")!;
    const modesEl = document.getElementById("archiveModes")!;
    const listEl = document.getElementById("archiveList")!;
    box.dataset.player = playerId;
    box.classList.add("hidden");
    modesEl.innerHTML = listEl.innerHTML = "";
    const all = (await loadArchive())?.replays.filter((r) => r.p === playerId) || [];
    if (!all.length || box.dataset.player !== playerId) return;
    box.classList.remove("hidden");
    const tabs = Object.entries(MODE_NAME).map(([m, label]) => ({ m, label, rows: all.filter((r) => r.m === m) })).filter((t) => t.rows.length);

    const show = (mode: string, limit: number) => {
      const rows = tabs.find((t) => t.m === mode)!.rows;
      modesEl.innerHTML = tabs
        .map((t) => `<button class="filter-pill ${t.m === mode ? "active" : ""}" data-m="${t.m}">${t.label} ${t.rows.length}</button>`)
        .join("");
      modesEl.querySelectorAll<HTMLButtonElement>("button").forEach((b) => b.addEventListener("click", () => show(b.dataset.m!, 30)));
      const playable = PLAYABLE.has(mode);
      listEl.innerHTML =
        (playable ? "" : `<div class="hint-card">이 모드는 뷰어에서 재생이 안 돼요. 누르면 파일로 받아져요.</div>`) +
        rows.slice(0, limit).map((r) => this.#archiveRowHtml(r, playable)).join("") +
        (rows.length > limit ? `<button class="btn more">더 보기 (${rows.length - limit})</button>` : "");
      listEl.querySelectorAll<HTMLButtonElement>(".match-row").forEach((b) =>
        b.addEventListener("click", () => (playable ? this.loadFromId(b.dataset.replay!) : void this.#downloadArchived(b.dataset.replay!)))
      );
      listEl.querySelector(".more")?.addEventListener("click", () => show(mode, limit + 100));
    };
    show(tabs[0].m, 30);
  }

  #archiveRowHtml(r: ArchivedReplay, playable: boolean): string {
    const n = (v: number | undefined, d = 0) => (v ?? 0).toFixed(d);
    const time = (s = 0) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
    let pill = `<span class="wl-pill sprint">${MODE_NAME[r.m]}</span>`;
    let title = "";
    let meta = `${n(r.pps, 2)} PPS`;
    let score = "";
    if (r.m === "league") {
      const win = r.w! > r.l!;
      pill = `<span class="wl-pill ${win ? "win" : "loss"}">${win ? "승" : "패"}</span>`;
      title = `vs ${escHtml(r.opp || "?")}`;
      meta = `${n(r.apm)} APM · ${n(r.pps, 2)} PPS · ${r.vs} VS`;
      score = `${r.w} - ${r.l}`;
    } else if (r.m === "40l") title = result("40l", r.sec! * 1000);
    else if (r.m === "blitz") title = `${(r.score ?? 0).toLocaleString()}점`;
    else {
      title = `${n(r.alt, 1)}m`;
      score = time(r.sec);
    }
    return `<button class="match-row" data-replay="${escHtml(r.id)}">
      ${pill}
      <div class="match-info">
        <div class="match-opp">${title}</div>
        <div class="match-meta num">${escHtml(r.ts.slice(0, 10))} · ${meta}</div>
      </div>
      <div class="match-score num">${score} <span class="play-chevron">${playable ? "▶" : "↓"}</span></div>
    </button>`;
  }

  async #downloadArchived(id: string) {
    const text = await archivedReplayText(id);
    if (!text) return this.#toast("파일을 못 받았어요");
    await this.#save(`${id}.ttr`, new Blob([text], { type: "application/octet-stream" }));
  }

  #renderSearchResults(rawQuery: string) {
    const q = rawQuery.trim();
    const statusEl = document.getElementById("searchStatus")!;
    const outEl = document.getElementById("searchResults")!;
    const hasProxy = Boolean(getChProxyUrl());

    if (!q) {
      const totalPlayers = this.directory?.players.length || 0;
      const totalReplays = this.directory?.players.reduce((acc, p) => acc + p.tl.length + (p.s40 ? 1 : 0), 0) || 0;
      statusEl.textContent = `유저 ${totalPlayers}명, 경기 ${totalReplays}개 중에서 찾아요`;
      const quickNames = ["turtle", "5han", "vexsery", "icly", "caboozled_pie", "kazu", "doremy", "firestorm"];
      outEl.innerHTML = `
        <div>
          <div class="section-label">이름난 유저</div>
          <div class="filter-pills">
            ${quickNames
              .map((n) => `<button class="filter-pill quick-search-chip" data-q="${n}">${n}</button>`)
              .join("")}
          </div>
        </div>
        <div class="hint-card">
          <div>닉네임 일부만 쳐도 돼요. 세계 100위 안, 한국 상위권, ? 랭크 고수와 그 상대까지 나와요.</div>
          <div>리플레이 링크(<span class="num">tetr.io/#R:…</span>)를 붙여 넣어도 열려요.</div>
        </div>
      `;
      outEl.querySelectorAll<HTMLButtonElement>(".quick-search-chip").forEach((btn) => {
        btn.addEventListener("click", () => {
          const inp = document.getElementById("searchUserInput") as HTMLInputElement;
          inp.value = btn.dataset.q!;
          this.#renderSearchResults(inp.value);
        });
      });
      return;
    }

    // If user pasted a replay link / ID directly into search box, offer 1-tap open!
    const maybeReplayId = extractReplayId(q);
    if (maybeReplayId) {
      statusEl.textContent = "리플레이 링크예요";
      outEl.innerHTML = `<button class="match-row" id="btnQuickOpenReplay">
        <span class="wl-pill sprint">ID</span>
        <div class="match-info">
          <div class="match-opp num">R:${escHtml(maybeReplayId)}</div>
          <div class="match-meta">눌러서 열기</div>
        </div>
        <div class="match-score">${this.#playMark(maybeReplayId)}</div>
      </button>`;
      document.getElementById("btnQuickOpenReplay")?.addEventListener("click", () => {
        this.loadFromId(maybeReplayId);
      });
      return;
    }

    if (!this.directory) {
      statusEl.textContent = "불러오는 중…";
      outEl.innerHTML = "";
      return;
    }

    const { players, matches } = searchDirectory(this.directory, q);
    statusEl.textContent = `유저 ${players.length}명 · 경기 ${matches.length}개`;

    const parts: string[] = [];

    if (players.length) {
      parts.push(`<div>
        <div class="section-label">유저</div>
        <div class="player-list" id="searchPlayerList">
          ${players.map((p) => this.#renderPlayerRowHtml(p)).join("")}
        </div>
      </div>`);
    }

    if (matches.length) {
      parts.push(`<div>
        <div class="section-label">경기</div>
        <div class="player-list" id="searchMatchList">
          ${matches
            .map(
              (m) => `<button class="match-row" data-replay="${escHtml(m.replayId)}">
                <div class="match-info">
                  <div class="match-opp">${escHtml(m.p1)} vs ${escHtml(m.p2)}</div>
                  <div class="match-meta num">${escHtml(m.date)} · ${m.p1Apm.toFixed(0)} APM · ${m.p1Pps.toFixed(2)} PPS · ${m.p1Vs} VS</div>
                </div>
                <div class="match-score num">${m.p1Wins} - ${m.p2Wins} ${this.#playMark(m.replayId)}</div>
              </button>`
            )
            .join("")}
        </div>
      </div>`);
    }

    // Always offer live proxy query or ch.tetr.io direct fallback when searching arbitrary names
    const exactFound = players.some((p) => p.u.toLowerCase() === q.toLowerCase());
    if (hasProxy) {
      parts.push(`<div class="hint-card">
        <div><strong>${escHtml(q)}</strong>의 최신 기록을 테트리오에서 바로 불러올 수 있어요.</div>
        <div class="hint-actions">
          <button id="btnRunLiveLookup" class="btn primary">최신 기록 불러오기</button>
        </div>
      </div>`);
    } else if (!exactFound) {
      parts.push(`<div class="hint-card">
        <div><strong>${escHtml(q)}</strong>: 이 목록(${this.directory.players.length}명)에 없어요. ${BUNDLED ? "프로필에서 경기를 골라 테트리오에서 보거나, 리플레이 파일을 받아 열기 탭에서 열어 주세요." : "공식 프로필에서 리플레이 링크를 복사해 붙여 넣으면 볼 수 있어요."}</div>
        <div class="hint-actions">
          <a class="btn primary" href="https://ch.tetr.io/u/${encodeURIComponent(q.toLowerCase())}" target="_blank" rel="noopener noreferrer">공식 프로필 ↗</a>
          ${BUNDLED ? "" : `<button id="btnOpenProxySettings" class="btn">모든 유저 조회 설정</button>`}
        </div>
      </div>`);
    }

    outEl.innerHTML = parts.join("");

    // Bind player row clicks
    const byId = new Map(players.map((p) => [p.id, p]));
    outEl.querySelectorAll<HTMLButtonElement>("#searchPlayerList .player-row").forEach((btn) => {
      btn.addEventListener("click", () => {
        const player = byId.get(btn.dataset.uid!);
        if (player) this.#openPlayerDetail(player, "search");
      });
    });

    // Bind match row clicks
    outEl.querySelectorAll<HTMLButtonElement>("#searchMatchList .match-row").forEach((btn) => {
      btn.addEventListener("click", () => this.loadFromId(btn.dataset.replay!));
    });

    // Bind live proxy lookup
    document.getElementById("btnRunLiveLookup")?.addEventListener("click", () => {
      this.#runLiveUserLookup(q);
    });

    // Bind proxy settings shortcut
    document.getElementById("btnOpenProxySettings")?.addEventListener("click", () => {
      this.#closeAllModals();
      this.#syncSettingsUI();
      this.#openModal("modalSettings");
      setTimeout(() => (document.getElementById("proxyUrlInput") as HTMLInputElement)?.focus(), 80);
    });
  }

  async #runLiveUserLookup(username: string) {
    const statusEl = document.getElementById("searchStatus")!;
    statusEl.textContent = "불러오는 중…";
    try {
      const livePlayer = await fetchLiveUserViaProxy(username);
      statusEl.textContent = "불러왔어요";
      await this.#openPlayerDetail(livePlayer, "search");
    } catch (err: any) {
      statusEl.textContent = err?.message || "못 불러왔어요. 조금 뒤에 다시 해 주세요.";
    }
  }

  /** Matches opened before: the kept ones first, then the latest. */
  #renderRecent(limit = 12) {
    const all = loadRecentReplays();
    const kept = all.filter((x) => x.keep);
    const rest = all.filter((x) => !x.keep);
    const row = (x: RecentReplayItem) => this.#listRow(x.id, x.title, [x.score, x.date].filter(Boolean).join(" · "));
    document.getElementById("keptSection")!.classList.toggle("hidden", !kept.length);
    document.getElementById("keptList")!.innerHTML = kept.map(row).join("");
    document.getElementById("recentSection")!.classList.toggle("hidden", !!kept.length && !rest.length);
    const list = document.getElementById("recentList")!;
    list.innerHTML =
      (rest.slice(0, limit).map(row).join("") || `<div class="hint">프로필이나 랭킹에서 경기를 누르면 여기 남아요.</div>`) +
      (rest.length > limit ? `<button class="btn more">더 보기 (${rest.length - limit})</button>` : "");
    list.querySelector(".more")?.addEventListener("click", () => this.#renderRecent(RECENT_MAX));
  }

  /** Something to watch for someone without matches of their own: the newest in the archive, which do not expire. */
  async #renderSamples() {
    let rows = "";
    if (BUNDLED) rows = FEATURED_REPLAYS.map((x) => this.#listRow(x.id, x.title, x.meta)).join("");
    else {
      const all = await loadArchive();
      const of = (mode: string, n: number) => all?.replays.filter((r) => r.m === mode).slice(0, n) ?? [];
      const day = (r: ArchivedReplay) => r.ts.slice(0, 10);
      rows =
        of("league", 3).map((r) => this.#listRow(r.id, `${all!.players[r.p]} vs ${r.opp}`, `${r.w} - ${r.l} · ${day(r)}`)).join("") +
        of("40l", 1).map((r) => this.#listRow(r.id, `${all!.players[r.p]} · 40라인`, `${result("40l", r.sec! * 1000)} · ${day(r)}`)).join("");
    }
    document.getElementById("sampleList")!.innerHTML = rows;
    document.getElementById("sampleSection")!.classList.toggle("hidden", !rows);
  }

  #listRow(id: string, title: string, meta: string): string {
    return `<button class="preset-item" data-id="${escHtml(id)}"><span><b class="preset-title">${escHtml(title)}</b><small class="preset-meta num">${escHtml(meta)}</small></span>${this.#playMark(id)}</button>`;
  }

  #useSkin(skin: CustomSkin) {
    this.renderer.customSkin = skin;
    document.getElementById("skinCustom")!.classList.remove("hidden");
    this.#renderFrame();
  }

  #set(patch: Partial<RenderSettings>) {
    this.settings = { ...this.settings, ...patch };
    saveRenderSettings(this.settings);
    this.#syncSettingsUI();
    this.#renderFrame();
  }

  /** The next match starts at 1x or 2x, as chosen last; the other speeds are for a moment. */
  #setSpeed(i: number) {
    this.speedIdx = i;
    if (SPEEDS[i] === 1 || SPEEDS[i] === 2) this.#set({ speed: SPEEDS[i] });
    this.#syncTransportUI();
  }

  #syncSettingsUI() {
    document.getElementById("skinConnected")!.classList.toggle("active", this.settings.skin === "connected");
    document.getElementById("skinFlat")!.classList.toggle("active", this.settings.skin === "flat");
    document.getElementById("skinCustom")!.classList.toggle("active", this.settings.skin === "custom");
    (document.getElementById("ghostSlider") as HTMLInputElement).value = String(Math.round(this.settings.ghostOpacity * 100));
    document.getElementById("ghostValLabel")!.textContent = `${Math.round(this.settings.ghostOpacity * 100)}%`;
    (document.getElementById("chkGrid") as HTMLInputElement).checked = this.settings.showGrid;
    (document.getElementById("chkBeams") as HTMLInputElement).checked = this.settings.showAttackBeams;
    (document.getElementById("chkBounce") as HTMLInputElement).checked = this.settings.boardBounce;
    (document.getElementById("chkKeys") as HTMLInputElement).checked = this.settings.showKeys;
    (document.getElementById("chkStats") as HTMLInputElement).checked = this.settings.showStats;
    (document.getElementById("chkMore") as HTMLInputElement).checked = this.settings.moreStats;
    (document.getElementById("chkMarkers") as HTMLInputElement).checked = this.settings.showMarkers;
    (document.getElementById("chkIntro") as HTMLInputElement).checked = this.settings.showIntro;
    (document.getElementById("chkOverview") as HTMLInputElement).checked = this.settings.showOverview;
    (document.getElementById("proxyUrlInput") as HTMLInputElement).value = getChProxyUrl();
  }

  #bindUI() {
    if (BUNDLED || APP || SHARED_PROXY) document.getElementById("proxyRow")!.style.display = "none";
    document.getElementById("btnMissingFile")!.addEventListener("click", () => {
      document.getElementById("fileInput")!.click();
    });
    // Transport buttons
    this.btnPlay.addEventListener("click", () => this.setPlaying(!this.playing));
    this.btnStepBack.addEventListener("click", () => this.stepFrames(-1));
    this.btnStepFwd.addEventListener("click", () => this.stepFrames(1));
    document.getElementById("btnBack3")!.addEventListener("click", () => {
      this.seekDeltaFrames(-180);
      this.#flashHud("-3초", "left");
    });
    document.getElementById("btnFwd3")!.addEventListener("click", () => {
      this.seekDeltaFrames(180);
      this.#flashHud("+3초", "right");
    });
    this.btnPrevRound.addEventListener("click", () => {
      if (!this.runner) return;
      if (this.roundIdx > 0) {
        this.selectRound(this.roundIdx - 1, this.playing);
        return this.#sayRound();
      }
      this.seekDeltaFrames(-this.runner.frame);
      this.#flashHud("처음으로");
    });
    this.btnNextRound.addEventListener("click", () => {
      if (this.replay && this.roundIdx < this.replay.rounds.length - 1) {
        this.selectRound(this.roundIdx + 1, this.playing);
        this.#sayRound();
      }
    });
    this.elSpeeds.innerHTML = SPEEDS.map((v) => `<button title="${v}배속">${v}x</button>`).join("");
    this.elSpeeds.querySelectorAll("button").forEach((b, i) =>
      b.addEventListener("click", () => {
        this.#setSpeed(i);
        this.#closeSpeeds();
        this.#flashHud(`${SPEEDS[i]}x`);
      })
    );
    // On a phone held upright the speeds open from one button; a tap anywhere else only closes them
    document.getElementById("btnSpeed")!.addEventListener("click", () => this.elSpeeds.classList.toggle("open"));
    document.addEventListener("click", (e) => {
      if (!(e.target as Element).closest("#btnSpeed, #speedList") && this.#closeSpeeds()) e.stopPropagation();
    }, true);

    this.btnAutoNext.addEventListener("click", () => {
      this.#set({ autoNext: !this.settings.autoNext });
      this.#flashHud(this.settings.autoNext ? "라운드가 끝나면 이어서 봐요" : "라운드마다 멈춰요");
      this.#syncTransportUI();
    });

    const link = document.getElementById("channelLink")!;
    link.addEventListener("click", (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || !this.#cameFromSite) return;
      e.preventDefault();
      this.#leave();
    });
    // The app asks this before it leaves the page: true means that something was closed instead
    (window as any).ttrBack = () => this.#stepBack();

    // Scrubber
    this.elScrubber.addEventListener("pointerdown", () => {
      this.#scrubbing = true;
    });
    this.elScrubber.addEventListener("input", () => {
      if (!this.runner) return;
      this.#seekTo(Number(this.elScrubber.value));
      this.#reel = null;
      this.#syncChips();
      this.#syncTransportUI();
      this.#renderFrame();
    });
    const endScrub = () => {
      if (this.#scrubbing) this.elScrubber.blur(); // the keys go back to playback
      this.#scrubbing = false;
    };
    for (const type of ["pointerup", "change", "pointercancel", "lostpointercapture"]) this.elScrubber.addEventListener(type, endScrub);

    // View mode toggle
    this.btnViewMode.addEventListener("click", () => {
      if (this.viewMode === "2p") this.viewMode = "p1";
      else if (this.viewMode === "p1") this.viewMode = "p2";
      else this.viewMode = "2p";
      this.#syncViewModeBtn();
      this.#renderFrame();
      const one = this.replay?.players[this.slotIndices[this.viewMode === "p2" ? 1 : 0]];
      this.#flashHud(this.viewMode === "2p" ? "둘 다 보기" : `${one?.username}만 보기`);
    });

    // Multi-player custom room selector
    const onMultiChange = () => {
      this.slotIndices = [Number(this.elSelectP1.value), Number(this.elSelectP2.value)];
      this.#buildRoundPills();
      this.#syncHeader();
      this.#syncMarks();
      this.#renderFrame();
    };
    this.elSelectP1.addEventListener("change", onMultiChange);
    this.elSelectP2.addEventListener("change", onMultiChange);

    // Audio: on by default, starts with the first tap or key (browser rule)
    const syncAudio = () => {
      const on = this.audio.enabled && this.audio.volume > 0;
      const icons = ["iconMuted", "iconUnmuted"].map((id) => document.getElementById(id)!);
      icons.forEach((x, i) => (x.style.display = on === !!i ? "" : "none"));
      const level = Math.round(this.audio.volume * 100);
      document.getElementById("btnMute")!.innerHTML = icons[Number(on)].outerHTML.replace(/ id="\w+"/, "");
      document.getElementById("volNow")!.textContent = on ? `${level}` : "끔";
      vol.value = quick.value = String(level);
      quick.style.setProperty("--k", `${on ? level : 0}%`);
    };
    const vol = document.getElementById("volumeSlider") as HTMLInputElement;
    const quick = document.getElementById("volQuick") as HTMLInputElement;
    const pop = document.getElementById("volPop")!;
    syncAudio();
    for (const type of ["pointerup", "keydown"]) window.addEventListener(type, () => this.audio.unlock(), true);
    vol.addEventListener("input", () => (this.audio.setVolume(Number(vol.value) / 100), syncAudio()));
    vol.addEventListener("change", () => this.audio.play(cue("harddrop")));
    this.#mute = () => {
      const next = !this.audio.enabled || !this.audio.volume;
      if (next && !this.audio.volume) this.audio.setVolume(0.5);
      this.audio.setEnabled(next);
      syncAudio();
      this.#flashHud(next ? "소리 켬" : "소리 끔");
    };
    // With a mouse the speaker brings up the slider; by touch, where the volume keys are at hand, it only turns the sound on and off
    const fine = matchMedia("(hover: hover) and (pointer: fine)");
    const show = (open: boolean) => {
      pop.classList.toggle("hidden", !open);
      this.btnAudio.classList.toggle("active", open);
      if (!open) return;
      const r = this.btnAudio.getBoundingClientRect();
      pop.style.left = `${Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, r.left + r.width / 2 - pop.offsetWidth / 2))}px`;
      pop.style.bottom = `${innerHeight - r.top + 8}px`;
    };
    this.btnAudio.addEventListener("click", () => (fine.matches ? show(pop.classList.contains("hidden")) : this.#mute()));
    document.getElementById("btnMute")!.addEventListener("click", () => this.#mute());
    const loud = (v: number) => {
      this.audio.setVolume(Math.max(0, Math.min(100, v)) / 100);
      if (!this.audio.enabled) this.audio.setEnabled(true); // whoever moves it wants to hear it
      syncAudio();
    };
    quick.addEventListener("input", () => loud(Number(quick.value)));
    quick.addEventListener("change", () => this.audio.play(cue("harddrop")));
    quick.addEventListener("pointerup", () => quick.blur()); // the arrow keys are for the replay again
    for (const x of [pop, this.btnAudio])
      x.addEventListener("wheel", (e) => {
        if (!fine.matches || pop.classList.contains("hidden")) return;
        e.preventDefault();
        loud(Math.round(this.audio.volume * 100) - Math.sign(e.deltaY) * 5);
      }, { passive: false });
    document.addEventListener("pointerdown", (e) => {
      if (!(e.target as Element).closest("#volPop, #btnAudio")) show(false);
    }, true);
    window.addEventListener("resize", () => show(false));
    window.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || pop.classList.contains("hidden")) return;
      e.stopImmediatePropagation();
      show(false);
    }, true);

    // Fullscreen + Android Chrome landscape lock
    this.btnFullscreen.addEventListener("click", async () => {
      try {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
          const orient = screen.orientation as any;
          if (orient && typeof orient.lock === "function") {
            orient.lock("landscape").catch(() => {});
          }
        } else {
          await document.exitFullscreen();
          const orient = screen.orientation as any;
          if (orient && typeof orient.unlock === "function") {
            orient.unlock();
          }
        }
      } catch {
        this.#toast("기기 회전을 켜서 가로로 돌려보세요");
      }
    });

    document.getElementById("btnAgain")!.addEventListener("click", () => this.selectRound(0, true));
    document.getElementById("btnAgainReport")!.addEventListener("click", () => this.#openReport("stats"));

    // Modals open/close
    document.getElementById("btnLoad")!.addEventListener("click", () => {
      this.#openModal("modalLoad");
    });
    document.getElementById("btnErrorClose")!.addEventListener("click", () => this.#closeOverlay() || this.#leave());
    document.getElementById("btnErrorDemo")!.addEventListener("click", () => this.loadFromId(DEMO));
    document.getElementById("btnSummary")!.addEventListener("click", () => {
      this.#openReport();
    });
    document.querySelectorAll<HTMLButtonElement>("[data-report]").forEach((b) =>
      b.addEventListener("click", () => {
        this.#report.show(b.dataset.report as ReportTab);
        this.#syncReportTabs();
      })
    );
    document.getElementById("btnTools")!.addEventListener("click", () => this.#openTools());
    document.querySelectorAll<HTMLButtonElement>("[data-tool]").forEach((b) => b.addEventListener("click", () => this.#useTool(b.dataset.tool!)));
    document.getElementById("fumenRow")!.addEventListener("click", (e) => {
      const which = (e.target as HTMLElement).closest<HTMLElement>("[data-fumen]")?.dataset.fumen;
      if (which) void this.#copyFumen(...(which.split(":").map(Number) as [number, number]));
    });
    document.getElementById("chips")!.addEventListener("click", (e) => {
      const chip = (e.target as HTMLElement).closest<HTMLElement>("[data-chip]")?.dataset.chip;
      if (chip === "clip") this.#clip.stop();
      else if (chip === "reel") void this.#startReel();
      else if (chip === "loop") this.#loopNext();
    });
    const saveClip = document.getElementById("btnClipSave") as HTMLButtonElement;
    saveClip.addEventListener("click", async () => {
      if (!this.#clipFile) return;
      saveClip.disabled = true; // a second press would write it twice
      await this.#save(this.#clipFile.name, this.#clipFile);
      saveClip.disabled = false;
    });
    const share = document.getElementById("btnClipShare") as HTMLButtonElement;
    share.addEventListener("click", async () => {
      if (!this.#clipFile) return;
      share.disabled = true;
      if (!(await shareFile(this.#clipFile))) this.#toast("공유하지 못했어요");
      share.disabled = false;
    });
    document.getElementById("sortRow")!.addEventListener("click", (e) => {
      const key = (e.target as HTMLElement).closest<HTMLElement>("[data-sort]")?.dataset.sort as SortKey | undefined;
      if (!key) return;
      this.sortKey = key;
      this.#renderRankingList();
    });
    document.getElementById("btnSettings")!.addEventListener("click", () => {
      this.#syncSettingsUI();
      this.#openModal("modalSettings");
    });

    document.querySelectorAll<HTMLElement>(".modal-backdrop").forEach((sheet) => {
      sheet.addEventListener("click", (e) => {
        if (e.target !== sheet && !(e.target as Element).closest(".modal-close")) return;
        this.#dismiss();
      });
    });

    // The short names of numbers say what they mean when tapped
    document.addEventListener("click", (e) => {
      const el = (e.target as Element).closest<HTMLElement>("[data-about]");
      const name = el?.dataset.about;
      if (name && (MEANING[name] || el.dataset.more)) this.#toast([MEANING[name] ? `${name}: ${MEANING[name]}` : name, el.dataset.more].filter(Boolean).join(" · "));
    });

    document.getElementById("tabDirect")!.addEventListener("click", (e) => {
      const id = (e.target as Element).closest<HTMLElement>("[data-id]")?.dataset.id;
      if (id) void this.loadFromId(id);
    });

    // 3-Tab Browser bindings
    document.querySelectorAll<HTMLButtonElement>(".tab-btn[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => this.#setLoadTab(btn.dataset.tab as LoadTab));
    });

    document.querySelectorAll<HTMLButtonElement>(".filter-pill[data-filter]").forEach((pill) => {
      pill.addEventListener("click", () => {
        this.rankingFilter = pill.dataset.filter as RankingFilter;
        document.querySelectorAll<HTMLButtonElement>(".filter-pill[data-filter]").forEach((p) => {
          p.classList.toggle("active", p.dataset.filter === this.rankingFilter);
        });
        this.#renderRankingList();
      });
    });

    document.getElementById("btnDetailBack")!.addEventListener("click", () => {
      this.#setLoadTab(this.detailReturnTab);
    });

    // Live leaderboard refresh (when proxy is set)
    document.getElementById("btnLiveRefreshLb")!.addEventListener("click", async () => {
      const btn = document.getElementById("btnLiveRefreshLb") as HTMLButtonElement;
      btn.textContent = "갱신 중…";
      btn.disabled = true;
      try {
        const liveTop = await fetchLiveLeaderboardViaProxy();
        // Merge existing match caches by player id so already-known matches stay instant
        const prevMap = new Map((this.directory?.players || []).map((p) => [p.id, p]));
        const merged = liveTop.map((p) => {
          const prev = prevMap.get(p.id);
          return prev ? { ...p, tl: prev.tl, s40: prev.s40 } : p;
        });
        // Preserve non-top50 KR & named players
        const topIds = new Set(merged.map((p) => p.id));
        for (const old of this.directory?.players || []) {
          if (!topIds.has(old.id)) merged.push(old);
        }
        this.directory = { syncedAt: "LIVE", players: merged, isLive: true };
        const syncEl = document.getElementById("dirSyncLabel");
        if (syncEl) syncEl.textContent = "방금";
        this.#renderRankingList();
      } catch (err: any) {
        this.#toast(err?.message || "갱신하지 못했어요");
      } finally {
        btn.textContent = "실시간 갱신";
        btn.disabled = false;
      }
    });

    // Search tab bindings
    const searchInput = document.getElementById("searchUserInput") as HTMLInputElement;
    searchInput.addEventListener("input", () => {
      this.#renderSearchResults(searchInput.value);
    });
    document.getElementById("searchUserForm")!.addEventListener("submit", (e) => {
      e.preventDefault();
      const q = searchInput.value.trim();
      if (!q) return;
      const maybeId = extractReplayId(q);
      if (maybeId) {
        this.loadFromId(maybeId);
        return;
      }
      if (getChProxyUrl()) {
        this.#runLiveUserLookup(q);
      } else {
        this.#renderSearchResults(q);
      }
    });

    // A pasted link or id; bare ids are not always hexadecimal
    const idInput = document.getElementById("replayIdInput") as HTMLInputElement;
    const note = document.getElementById("loadNote")!;
    idInput.addEventListener("input", () => (note.textContent = ""));
    document.getElementById("loadIdForm")!.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = idInput.value.trim();
      if (!text) return;
      const id = extractReplayId(text) || (realId(text) && /[\dA-Z]/.test(text) ? text : null);
      if (id) void this.loadFromId(id);
      else note.textContent = "리플레이 주소나 ID가 아니에요. 예: tetr.io/#R:27fe56e1a65f";
    });

    // File input + drag/drop
    const fileInput = document.getElementById("fileInput") as HTMLInputElement;
    const dropzone = document.getElementById("fileDropzone")!;
    fileInput.addEventListener("change", () => {
      const files = [...(fileInput.files || [])];
      fileInput.value = "";
      if (files.length) void this.loadFromFiles(files);
    });
    document.getElementById("btnStray")!.addEventListener("click", () => this.#nextStray());
    document.getElementById("btnTouchOff")!.addEventListener("click", () => {
      this.#set({ showTouch: false });
      this.#syncTouch();
      this.#toast("도구에서 다시 켤 수 있어요");
    });
    const handleDrop = (e: DragEvent) => {
      e.preventDefault();
      dropzone.classList.remove("dragover");
      const files = [...(e.dataTransfer?.files ?? [])];
      if (files.length) void this.loadFromFiles(files);
      else open(e.dataTransfer?.getData("text") ?? "");
    };
    dropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      dropzone.classList.add("dragover");
    });
    dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
    dropzone.addEventListener("drop", handleDrop);
    // Anywhere else too: a browser would leave the page for a file that misses the box
    const elsewhere = (e: DragEvent) => !e.defaultPrevented && !(e.target as Element).closest?.("input, textarea");
    window.addEventListener("dragover", (e) => elsewhere(e) && e.preventDefault());
    window.addEventListener("drop", (e) => elsewhere(e) && handleDrop(e));
    const open = (text: string) => {
      const id = extractReplayId(text.trim());
      if (id) void this.loadFromId(id);
      return !!id;
    };
    window.addEventListener("paste", (e) => {
      if ((e.target as Element).closest?.("input, textarea")) return;
      if (open(e.clipboardData?.getData("text") ?? "")) e.preventDefault();
    });

    // Settings bindings
    const updateSettings = (patch: Partial<RenderSettings>) => this.#set(patch);
    document.getElementById("skinConnected")!.addEventListener("click", () => updateSettings({ skin: "connected" }));
    document.getElementById("skinFlat")!.addEventListener("click", () => updateSettings({ skin: "flat" }));
    document.getElementById("skinCustom")!.addEventListener("click", () => updateSettings({ skin: "custom" }));
    const skinInput = document.getElementById("skinInput") as HTMLInputElement;
    const skinLabel = document.getElementById("skinLabel")!;
    skinInput.addEventListener("change", async () => {
      const files = [...(skinInput.files || [])];
      skinInput.value = "";
      if (!files.length) return;
      skinLabel.textContent = "불러오는 중…";
      const res = await importSkin(files);
      if (!res) {
        skinLabel.textContent = "쓸 수 있는 스킨 그림이 없어요. 테트리오나 Jstris용 스킨 파일인지 확인해 주세요.";
        return;
      }
      this.#useSkin(res.skin);
      skinLabel.textContent = res.saved ? "내 스킨을 불러왔어요 (이 기기에만 저장)" : "불러왔는데 저장은 안 돼서 다시 열면 풀려요";
      updateSettings({ skin: "custom" });
    });
    void loadSavedSkin().then((skin) => {
      if (skin) this.#useSkin(skin);
      else if (this.settings.skin === "custom") updateSettings({ skin: "connected" });
    });
    document.getElementById("ghostSlider")!.addEventListener("input", (e) => {
      updateSettings({ ghostOpacity: Number((e.target as HTMLInputElement).value) / 100 });
    });
    const packInput = document.getElementById("packInput") as HTMLInputElement;
    const packLabel = document.getElementById("packLabel")!;
    const packHint = packLabel.textContent!;
    const showPack = (n: number) => (packLabel.textContent = n ? `내 소리 ${n}개 쓰는 중 (이 기기에만 저장)` : packHint);
    packInput.addEventListener("change", async () => {
      const files = [...(packInput.files || [])];
      packInput.value = "";
      if (!files.length) return;
      this.audio.setEnabled(true);
      syncAudio();
      packLabel.textContent = "불러오는 중…";
      try {
        // Loose files add to what is already loaded; a zip starts over
        const zip = files.some((f) => /\.zip$/i.test(f.name));
        const pack = { ...(zip ? {} : await loadSavedPack().catch(() => null)), ...(await readPackFiles(files)) };
        const n = await this.audio.setPack(pack);
        if (!n) throw new Error();
        showPack(n);
        await savePack(pack).catch(() => (packLabel.textContent = `내 소리 ${n}개 쓰는 중 (저장은 안 돼서 다시 열면 풀려요)`));
        this.audio.play(cue("harddrop"));
      } catch {
        const old = (await loadSavedPack().catch(() => null)) || (await loadBundledPack());
        await this.audio.setPack(old);
        packLabel.textContent = "쓸 수 있는 소리가 없어요. harddrop, move, rotate, combo_1 같은 이름의 소리 파일이 필요해요.";
      }
    });
    document.getElementById("btnPackReset")!.addEventListener("click", () => {
      void savePack(null).catch(() => {});
      void loadBundledPack().then((pack) => this.audio.setPack(pack)).then(showPack);
    });
    loadSavedPack()
      .catch(() => null)
      .then((pack) => pack || loadBundledPack())
      .then((pack) => {
        if (pack) void this.audio.setPack(pack).then(showPack);
      })
      .catch(() => {});

    const bgInput = document.getElementById("bgInput") as HTMLInputElement;
    bgInput.addEventListener("change", () => {
      if (bgInput.files?.[0]) this.#pickBackground(bgInput.files[0]);
      bgInput.value = "";
    });
    document.getElementById("btnBgReset")!.addEventListener("click", () => {
      saveBackground(null);
      this.#applyBackground(null);
    });
    document.getElementById("chkGrid")!.addEventListener("change", (e) => {
      updateSettings({ showGrid: (e.target as HTMLInputElement).checked });
    });
    document.getElementById("chkBeams")!.addEventListener("change", (e) => {
      updateSettings({ showAttackBeams: (e.target as HTMLInputElement).checked });
    });
    document.getElementById("chkBounce")!.addEventListener("change", (e) => {
      updateSettings({ boardBounce: (e.target as HTMLInputElement).checked });
    });
    document.getElementById("chkKeys")!.addEventListener("change", (e) => {
      updateSettings({ showKeys: (e.target as HTMLInputElement).checked });
    });
    document.getElementById("chkStats")!.addEventListener("change", (e) => {
      updateSettings({ showStats: (e.target as HTMLInputElement).checked });
    });
    document.getElementById("chkMore")!.addEventListener("change", (e) => {
      updateSettings({ moreStats: (e.target as HTMLInputElement).checked });
    });
    document.getElementById("chkIntro")!.addEventListener("change", (e) => {
      updateSettings({ showIntro: (e.target as HTMLInputElement).checked });
    });
    document.getElementById("chkOverview")!.addEventListener("change", (e) => {
      updateSettings({ showOverview: (e.target as HTMLInputElement).checked });
    });
    document.getElementById("chkMarkers")!.addEventListener("change", (e) => {
      updateSettings({ showMarkers: (e.target as HTMLInputElement).checked });
      this.#syncMarks();
    });
    document.getElementById("btnSaveProxy")!.addEventListener("click", () => {
      const inp = document.getElementById("proxyUrlInput") as HTMLInputElement;
      setChProxyUrl(inp.value);
      this.#syncProxyButtons();
      this.#renderSearchResults((document.getElementById("searchUserInput") as HTMLInputElement).value);
      this.#toast(inp.value.trim() ? "저장했어요" : "지웠어요");
    });
    // Touch / Click gestures on canvas stage
    this.canvas.addEventListener("click", (e) => {
      if (!this.runner) return;
      const rect = this.canvas.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
      const zone: "left" | "center" | "right" = relX < 0.32 ? "left" : relX > 0.68 ? "right" : "center";
      const now = performance.now();

      // Two taps on a side skip, and every further one there skips on
      const run = this.#skipRun?.zone === zone && now < this.#skipRun.until ? this.#skipRun : null;
      if (run || (zone !== "center" && this.#lastTapZone === zone && now - this.#lastTapTime < 280)) {
        window.clearTimeout(this.#singleTapTimer);
        const from = this.runner.frame;
        this.seekDeltaFrames(zone === "left" ? -180 : 180);
        const sec = (run?.sec ?? 0) + Math.abs(this.runner.frame - from) / 60; // less than 3 at either end
        this.#skipRun = { zone, until: now + 600, sec };
        this.#flashHud(`${zone === "left" ? "-" : "+"}${Math.round(sec)}초`, zone as "left" | "right", 600);
        return;
      }

      this.#skipRun = null;
      this.#lastTapTime = now;
      this.#lastTapZone = zone;
      window.clearTimeout(this.#singleTapTimer);
      this.#singleTapTimer = window.setTimeout(() => {
        this.setPlaying(!this.playing);
        this.#flashHud(this.playing ? "▶ 재생" : "⏸ 정지");
      }, zone === "center" ? 0 : 210);
    });

    // Keyboard shortcuts
    window.addEventListener("keydown", (e) => {
      const at = e.target instanceof Element ? e.target : document.body;
      if (e.key === "Escape" && !e.isComposing) return void (this.#stepBack() || this.#dismiss());
      if (document.querySelector(".modal-backdrop:not(.hidden)")) {
        // The match behind a sheet hears no keys; the overview takes the obvious ones as "play"
        if (this.#isOpen("modalOverview") && (e.key === "Enter" || e.code === "Space") && !at.closest("a, button")) {
          e.preventDefault();
          document.getElementById("btnOverviewPlay")!.click();
        }
        return;
      }
      if (at.matches("input:not([type=range]), textarea, select") || (at.id === "volQuick" && e.key.startsWith("Arrow"))) return;
      if (e.code === "Space") {
        e.preventDefault();
        this.setPlaying(!this.playing);
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        this.seekDeltaFrames(this.playing ? -180 : -1);
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        this.seekDeltaFrames(this.playing ? 180 : 1);
      } else if (e.key === "[") {
        if (this.replay && this.roundIdx > 0) this.selectRound(this.roundIdx - 1, this.playing);
      } else if (e.key === "]") {
        if (this.replay && this.roundIdx < this.replay.rounds.length - 1) this.selectRound(this.roundIdx + 1, this.playing);
      } else if (e.key >= "1" && e.key <= "6") {
        this.#setSpeed(Number(e.key) - 1);
        this.#flashHud(`${SPEEDS[this.speedIdx]}x`);
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) this.#letterKey(e);
    });
  }

  /** Letters by position on the keyboard, so they also work with a Korean layout. */
  #letterKey(e: KeyboardEvent) {
    if (e.key === "?") return this.#openTools();
    const act: Record<string, () => void> = {
      Comma: () => this.#gotoMoment(-1),
      Period: () => this.#gotoMoment(1),
      KeyH: () => void this.#startReel(),
      KeyA: () => this.#loopStart(),
      KeyB: () => this.#loopEnd(),
      Backslash: () => this.#loopClear(),
      KeyG: () => this.#openReport(),
      KeyR: () => void this.#toggleClip(),
      KeyS: () => this.#shot(),
      KeyF: () => void this.#copyFumen(0, 0),
      KeyV: () => this.btnViewMode.click(),
      KeyX: () => this.#swapSides(),
      KeyM: () => this.#mute(),
      KeyL: () => this.#openModal("modalLoad")
    };
    act[e.code]?.();
  }
}

lookFirstIn(async () => (await loadDirectory()).players);
new ReplayViewerApp();

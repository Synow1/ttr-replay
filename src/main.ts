import { archivedReplayText, loadArchive, type ArchivedReplay } from "./archive";
import { ReplayAudio } from "./audio";
import {
  countryToFlag,
  fetchLiveLeaderboardViaProxy,
  fetchLiveUserViaProxy,
  getChProxyUrl,
  getRankStyle,
  loadDirectory,
  searchDirectory,
  setChProxyUrl,
  type DirectoryPayload,
  type DirectoryPlayer
} from "./directory";
import { cue, parseReplayJSON, RoundRunner, type ParsedReplay } from "./engine";
import {
  BUNDLED,
  canPlay,
  extractReplayId,
  FEATURED_REPLAYS,
  fetchReplayById,
  loadOfflineDemoReplay,
  loadRecentReplays,
  loadBackground,
  loadRenderSettings,
  saveBackground,
  saveRecentReplay,
  saveRenderSettings
} from "./presets";
import {
  BoardRenderer,
  type BoardLayoutMode,
  type PlayerCanvasSlot,
  type RenderSettings
} from "./renderer";
import { importSkin, loadSavedSkin, type CustomSkin } from "./skin";
import { loadBundledPack, loadSavedPack, readPackFiles, savePack } from "./soundpack";



type ViewMode = "2p" | "p1" | "p2";
type LoadTab = "ranking" | "search" | "direct";
type RankingFilter = "top50" | "kr" | "named";

const SPEEDS = [0.25, 0.5, 1, 2, 5, 10];
const SOLO_NAMES: Record<string, string> = { "40l": "40 LINES", blitz: "BLITZ", zen: "ZEN", zenith: "QUICK PLAY", zenithex: "EXPERT QUICK PLAY" };
const ARCHIVE_TABS: [string, string][] = [["league", "테트라 리그"], ["40l", "40라인"], ["blitz", "블리츠"], ["zenith", "퀵플레이"], ["zenithex", "엑스퍼트"]];
// The engine follows these exactly; the rest are offered as files for the official client
const ARCHIVE_PLAYABLE = new Set(["league", "40l"]);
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
  activeTab: LoadTab = "ranking";
  rankingFilter: RankingFilter = "top50";
  detailReturnTab: LoadTab = "ranking";

  // Player indices displayed in left/right slots (for >2p custom rooms)
  slotIndices: [number, number] = [0, 1];
  viewMode: ViewMode = "2p";

  playing = false;
  speedIdx = 2; // 1.0x
  autoNext = true;
  #endMs = 0; // time since playback ran into the end of the round
  #endedByPlay = false;
  #lastRafMs = 0;
  #frameAcc = 0;
  #scrubbing = false;

  #danger = new WeakMap<object, { red: boolean; at: number }>();
  #hashId = "";
  #hudTimer = 0;
  #lastTapTime = 0;
  #lastTapZone: "left" | "center" | "right" | null = null;
  #singleTapTimer = 0;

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

  constructor() {
    this.renderer = new BoardRenderer(this.canvas);
    this.#bindUI();
    this.#syncSettingsUI();
    this.#renderFeaturedAndRecent();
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
      const top = this.elMultiPicker.classList.contains("visible") ? this.elMultiPicker : this.elTopbar;
      this.renderer.resize(r.width, r.height, {
        top: Math.max(0, top.getBoundingClientRect().bottom - r.top),
        bottom: Math.max(0, r.bottom - this.elDock.getBoundingClientRect().top)
      });
      this.#renderFrame();
    };
    const ro = new ResizeObserver(updateSize);
    for (const el of [this.stageEl, this.elTopbar, this.elMultiPicker, this.elDock]) ro.observe(el);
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
      this.#flashHud(saveBackground(url) ? "배경 변경됨" : "적용됨 (저장 공간 부족)");
    } catch {
      this.#flashHud("이미지를 열지 못했어요");
    } finally {
      URL.revokeObjectURL(src);
    }
  }

  async #bootInitialReplay() {
    if (BUNDLED) {
      // Only a plain #<id> survives in the address bar of a hosted page
      const fromHash = () => extractReplayId(window.location.hash.slice(1));
      window.addEventListener("hashchange", () => {
        const id = fromHash();
        if (id && id !== this.#hashId) this.loadFromId(id);
      });
      const first = [fromHash(), FEATURED_REPLAYS[0].id].find((id) => id && canPlay(id));
      if (first) {
        await this.loadFromId(first);
        return;
      }
    }
    const hashId = extractReplayId(window.location.hash || window.location.search);
    if (hashId) {
      await this.loadFromId(hashId);
      return;
    }
    try {
      this.#showLoading("샘플 리플레이 준비 중…");
      const raw = await loadOfflineDemoReplay();
      this.loadParsed(parseReplayJSON(raw), true);
    } catch (err: any) {
      this.#showError(err?.message || "초기 리플레이를 불러오지 못했습니다.");
    }
  }

  async loadFromId(idOrUrl: string) {
    const id = extractReplayId(idOrUrl) || (idOrUrl === "__offline_demo__" ? "__offline_demo__" : null);
    if (!id) {
      this.#showError("올바른 TETR.IO 리플레이 링크(tetr.io/#R:...) 또는 ID를 입력해주세요.");
      return;
    }
    this.#closeAllModals();
    if (id !== "__offline_demo__" && !canPlay(id)) {
      this.#showNotBundled(id);
      return;
    }
    this.#showLoading(id === "__offline_demo__" ? "내장 샘플 불러오는 중…" : `리플레이 ${id} 다운로드 중…`);
    try {
      const raw = await fetchReplayById(id);
      const parsed = parseReplayJSON(raw);
      if (id !== "__offline_demo__") {
        try {
          this.#hashId = id;
          if (BUNDLED) window.location.hash = id;
          else history.replaceState(null, "", `#R:${parsed.id}`);
        } catch {
          // ignore in sandboxed iframes
        }
        const score = parsed.isMultiplayer
          ? `${parsed.players[0]?.wins ?? 0}-${parsed.players[1]?.wins ?? 0}`
          : parsed.gamemode.toUpperCase();
        const title = parsed.isMultiplayer
          ? `${parsed.players[0]?.username ?? "P1"} vs ${parsed.players[1]?.username ?? "P2"}`
          : `${parsed.players[0]?.username ?? "Solo"} · ${parsed.gamemode.toUpperCase()}`;
        saveRecentReplay({
          id: parsed.id,
          title,
          score,
          date: parsed.ts.slice(0, 10),
          ts: Date.now()
        });
        this.#renderFeaturedAndRecent();
      }
      this.loadParsed(parsed, true);
    } catch (err: any) {
      this.#showError(err?.message || "리플레이 다운로드에 실패했습니다.");
    }
  }

  async loadFromFile(file: File) {
    this.#closeAllModals();
    this.#showLoading(`${file.name} 분석 중…`);
    try {
      const text = await file.text();
      const raw = JSON.parse(text);
      const parsed = parseReplayJSON(raw);
      this.loadParsed(parsed, true);
    } catch (err: any) {
      this.#showError(err?.message || "파일을 파싱하지 못했습니다. 올바른 .ttrm / .ttr 파일인지 확인해주세요.");
    }
  }

  loadParsed(parsed: ParsedReplay, autoPlay = true) {
    this.#hideOverlays();
    this.replay = parsed;
    this.slotIndices = [0, Math.min(1, Math.max(0, parsed.players.length - 1))];
    this.viewMode = parsed.isMultiplayer && parsed.players.length >= 2 ? "2p" : "p1";

    this.btnViewMode.style.display = parsed.isMultiplayer && parsed.players.length >= 2 ? "" : "none";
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

    this.btnAutoNext.style.visibility = parsed.rounds.length > 1 ? "" : "hidden";
    this.#buildRoundPills();
    this.selectRound(0, autoPlay);
  }

  #syncHeader() {
    const r = this.replay;
    if (!r) return;
    const [i1, i2] = this.slotIndices;
    const p1 = r.players[i1];
    const p2 = r.players[i2];
    if (!r.isMultiplayer || !p1 || !p2) {
      const mode = SOLO_NAMES[r.gamemode.toLowerCase()] || r.gamemode;
      this.elTitle.innerHTML = `<span class="w">Watching</span><span><em>${escHtml(p1?.username || "Solo")}</em></span><span>play <em>${escHtml(mode)}</em></span>`;
      this.elPill.hidden = true;
      return;
    }
    this.elTitle.innerHTML =
      `<span class="w">Watching</span><span class="v"><em>${escHtml(p1.username)}</em> vs <em>${escHtml(p2.username)}</em><i class="c">,</i></span>` +
      `<span>Round <em>${this.roundIdx + 1}<small>/${r.rounds.length}</small></em></span><span class="s" id="titleScore"></span>`;
    const set = (id: string, v: string) => (document.getElementById(id)!.textContent = v);
    // The target is the winner's final count; a tied (cut-off) set does not reveal it
    const wins = r.players.map((p) => p.wins).sort((a, b) => b - a);
    const ft = wins[0] > wins[1] ? ` FT${wins[0]}` : "";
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
    const show = this.#endedByPlay && this.playing && this.autoNext && more && this.#endMs >= SCORE_SCREEN_AT;
    if (show === this.elRoundScreen.classList.contains("show")) return;
    this.elRoundScreen.classList.toggle("show", show);
    const win = this.runner?.round.winnerUserId;
    this.elRoundScreen.querySelectorAll(".rs-half").forEach((el, i) => {
      el.classList.toggle("won", show && this.replay!.players[this.slotIndices[i]]?.id === win);
    });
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
      });
    });
  }

  selectRound(index: number, autoPlay = true) {
    if (!this.replay) return;
    const clamped = Math.max(0, Math.min(index, this.replay.rounds.length - 1));
    this.roundIdx = clamped;
    this.#endMs = 0;
    this.#endedByPlay = false;
    this.#frameAcc = 0;

    this.runner = new RoundRunner(this.replay, clamped, (playerIdx, ev) => {
      if (!this.replay?.isMultiplayer) {
        this.audio.play(ev, 0);
        return;
      }
      if (this.viewMode === "p1") {
        if (playerIdx === this.slotIndices[0]) this.audio.play(ev, 0);
      } else if (this.viewMode === "p2") {
        if (playerIdx === this.slotIndices[1]) this.audio.play(ev, 0);
      } else {
        if (playerIdx === this.slotIndices[0]) this.audio.play(ev, -0.35);
        else if (playerIdx === this.slotIndices[1]) this.audio.play(ev, 0.35);
      }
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
  }

  setPlaying(on: boolean) {
    if (on && this.runner && this.runner.isEnded) {
      this.runner.seek(0);
      this.#endMs = 0;
      this.#endedByPlay = false;
    }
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
            this.#syncTransportUI();
          }
        } else {
          this.#endedByPlay = true;
          const more = this.autoNext && !!this.replay && this.roundIdx < this.replay.rounds.length - 1;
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
    const lineGoal = this.replay.gamemode.toLowerCase() === "40l" ? 40 : 0;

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
        lineGoal,
        isMultiplayer: this.replay!.isMultiplayer
      };
    };

    if (!this.replay.isMultiplayer || this.runner.players.length === 1) {
      const s = makeSlot(0);
      return s ? [s] : [];
    }
    if (this.viewMode === "p1") {
      const s = makeSlot(this.slotIndices[0]);
      return s ? [s] : [];
    }
    if (this.viewMode === "p2") {
      const s = makeSlot(this.slotIndices[1]);
      return s ? [s] : [];
    }
    const s1 = makeSlot(this.slotIndices[0]);
    const s2 = makeSlot(this.slotIndices[1]);
    return [s1, s2].filter(Boolean) as PlayerCanvasSlot[];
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
  }

  #syncTransportUI() {
    const r = this.runner;
    document.getElementById("icoPause")!.style.display = this.playing ? "" : "none";
    document.getElementById("icoPlay")!.style.display = this.playing ? "none" : "";
    this.elSpeeds.querySelectorAll("button").forEach((b, i) => b.classList.toggle("active", i === this.speedIdx));
    this.btnAutoNext.classList.toggle("active", this.autoNext);
    document.getElementById("autoNextState")!.textContent = this.autoNext ? "켬" : "끔";
    const rounds = this.replay?.rounds.length ?? 1;
    (this.btnNextRound as HTMLButtonElement).disabled = this.roundIdx >= rounds - 1;

    if (!r) return;
    const cur = Math.min(r.frame, r.maxFrame);
    if (!this.#scrubbing) {
      this.elScrubber.value = String(cur);
    }
    this.elScrubber.style.setProperty("--p", `${((cur / Math.max(1, r.maxFrame)) * 100).toFixed(2)}%`);
    const ms = Math.floor(((cur % 60) * 1000) / 60);
    this.elTimeReadout.innerHTML = `${this.#fmtTime(cur)}<small>.${String(ms).padStart(3, "0")}</small> <small>/ ${this.#fmtTime(r.maxFrame)}</small>`;
    this.#syncScore();
  }

  #syncViewModeBtn() {
    if (this.viewMode === "2p") this.btnViewMode.textContent = "1·2";
    else if (this.viewMode === "p1") this.btnViewMode.textContent = "1P";
    else this.btnViewMode.textContent = "2P";
    this.btnViewMode.classList.toggle("active", this.viewMode !== "2p");
  }

  #fmtTime(frames: number): string {
    const totalSec = Math.floor(frames / 60);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  #flashHud(text: string, side: "left" | "center" | "right" = "center") {
    this.elStageHud.textContent = text;
    this.elStageHud.className = `stage-hud num show ${side === "center" ? "" : side}`;
    window.clearTimeout(this.#hudTimer);
    this.#hudTimer = window.setTimeout(() => {
      this.elStageHud.classList.remove("show");
    }, 450);
  }

  #showLoading(msg: string) {
    this.elError.classList.add("hidden");
    this.elLoadingText.textContent = msg;
    this.elLoading.classList.remove("hidden");
  }

  /** Bundled build only: this match is not on the page, so point to the ways that still work. */
  #showNotBundled(id: string) {
    this.setPlaying(false);
    this.#showError("이 경기는 여기 안 들어 있어요. 파일을 받아서 열거나 테트리오에서 볼 수 있어요.");
    const enc = encodeURIComponent(id);
    const box = document.getElementById("missingActions")!;
    (box.querySelector(".get") as HTMLAnchorElement).href = `https://inoue.szy.lol/api/replay/${enc}`;
    (box.querySelector(".official") as HTMLAnchorElement).href = `https://tetr.io/#R:${enc}`;
    box.classList.remove("hidden");
  }

  #playMark(id: string): string {
    return canPlay(id) ? `<span class="play-chevron">▶</span>` : `<span class="play-chevron away" title="여기 안 들어 있음">↗</span>`;
  }

  #showError(msg: string) {
    document.getElementById("missingActions")!.classList.add("hidden");
    this.elLoading.classList.add("hidden");
    this.elErrorText.textContent = msg;
    this.elError.classList.remove("hidden");
  }

  #hideOverlays() {
    this.elLoading.classList.add("hidden");
    this.elError.classList.add("hidden");
  }

  #openModal(id: string) {
    document.getElementById(id)?.classList.remove("hidden");
  }

  #closeAllModals() {
    document.querySelectorAll(".modal-backdrop").forEach((m) => m.classList.add("hidden"));
  }

  // ===== 3-TAB REPLAY BROWSER (RANKING / SEARCH / DIRECT) =====

  #setLoadTab(tab: LoadTab) {
    this.activeTab = tab;
    document.querySelectorAll<HTMLButtonElement>(".tab-btn").forEach((b) => {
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

  #renderAvatarHtml(p: { id: string; u: string; av?: number }): string {
    const name = p.u || "?";
    const initial = escHtml(name.slice(0, 2).toUpperCase());
    const minoCols = [
      ["#c93542", "#f56774"],
      ["#cc6d27", "#f79c52"],
      ["#c79e28", "#f5cf58"],
      ["#82ba32", "#b2eb60"],
      ["#31ba91", "#63edc3"],
      ["#5a4dc7", "#8b7ff5"],
      ["#a844b3", "#db74e6"]
    ];
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    const [bg, hi] = minoCols[h % minoCols.length];
    return `<div class="avatar-box" style="background:linear-gradient(180deg, ${bg}44 0%, #1c182b 100%);border-color:${bg}88;box-shadow:inset 0 2px 0 ${hi}88;color:#f4f2fa">${initial}</div>`;
  }

  #renderRankBadgeHtml(rank: string): string {
    const st = getRankStyle(rank);
    return `<span class="rank-badge num" style="color:${st.fg};background:${st.bg};border-color:${st.border}">${st.label}</span>`;
  }

  #renderPlayerRowHtml(p: DirectoryPlayer, indexOverride?: number): string {
    const standing = indexOverride ?? (p.s > 0 ? p.s : 0);
    const rankStr = standing > 0 ? `#${standing}` : "—";
    const top3Cls = standing > 0 && standing <= 3 ? "top3" : "";
    const flag = countryToFlag(p.c);
    const countryTxt = flag ? `${flag} ` : p.c ? `${escHtml(p.c)} ` : "";
    const trTxt = p.tr > 0 ? Math.round(p.tr).toLocaleString() : "—";

    return `<button class="player-row" data-uid="${escHtml(p.id)}">
      <span class="player-rank-num num ${top3Cls}">${rankStr}</span>
      ${this.#renderAvatarHtml(p)}
      ${this.#renderRankBadgeHtml(p.r)}
      <div class="player-main">
        <div class="player-name-line">${countryTxt}${escHtml(p.u)}</div>
        <div class="player-sub num">${p.apm.toFixed(0)} APM · ${p.pps.toFixed(2)} PPS · ${p.vs.toFixed(0)} VS</div>
      </div>
      <div class="player-right">
        <div class="player-tr num">${trTxt}</div>
        <div class="player-tr-lbl num">TR</div>
      </div>
    </button>`;
  }

  #renderRankingList() {
    const container = document.getElementById("rankingList")!;
    if (!this.directory || !this.directory.players.length) {
      container.innerHTML = `<div style="color:var(--muted);font-size:12px;padding:12px">랭킹 데이터를 불러오는 중…</div>`;
      return;
    }

    let list: DirectoryPlayer[] = [];
    if (this.rankingFilter === "top50") {
      list = this.directory.players.filter((p) => p.s >= 1 && p.s <= 50).sort((a, b) => a.s - b.s);
    } else if (this.rankingFilter === "kr") {
      list = this.directory.players
        .filter((p) => p.c === "KR")
        .sort((a, b) => (a.s || 999999) - (b.s || 999999));
    } else {
      list = this.directory.players
        .filter((p) => NAMED_SET.has(p.u.toLowerCase()) || p.s === 0 || p.s > 50)
        .sort((a, b) => b.tr - a.tr);
    }

    container.innerHTML = list.map((p) => this.#renderPlayerRowHtml(p)).join("");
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
    document.querySelectorAll<HTMLButtonElement>(".tab-btn").forEach((b) => {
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
    const standingTxt = target.s > 0 ? `#${target.s} Global` : "Unranked / Legend";
    const extLink = document.getElementById("btnDetailProfileExt") as HTMLAnchorElement;
    extLink.href = `https://ch.tetr.io/u/${encodeURIComponent(target.u)}`;

    document.getElementById("detailProfileCard")!.innerHTML = `
      ${this.#renderAvatarHtml(target)}
      <div style="flex:1 1 auto;min-width:0">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          ${this.#renderRankBadgeHtml(target.r)}
          <strong style="font-size:15px">${flag ? `${flag} ` : ""}${escHtml(target.u)}</strong>
          <span class="num" style="font-size:11px;color:var(--muted)">${standingTxt}</span>
        </div>
        <div class="profile-stats-grid num">
          <span><strong>${target.tr > 0 ? Math.round(target.tr).toLocaleString() : "—"}</strong> TR</span>
          <span><strong>${target.apm.toFixed(1)}</strong> APM</span>
          <span><strong>${target.pps.toFixed(2)}</strong> PPS</span>
          <span><strong>${target.vs.toFixed(1)}</strong> VS</span>
        </div>
      </div>
    `;

    // 40L PB button
    const sprintSlot = document.getElementById("detailSprintSlot")!;
    if (target.s40) {
      const [rid, sec, pps] = target.s40;
      sprintSlot.innerHTML = `<button class="match-row" data-replay="${escHtml(rid)}">
        <span class="wl-pill sprint">40L</span>
        <div class="match-info">
          <div class="match-opp">40 LINES 최고 기록 (PB)</div>
          <div class="match-meta num">${pps.toFixed(2)} PPS · 솔로 스프린트</div>
        </div>
        <div class="match-score num">${sec.toFixed(2)}s ${this.#playMark(rid)}</div>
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
        저장된 최근 Tetra League 경기가 없습니다. <a href="https://ch.tetr.io/u/${encodeURIComponent(target.u)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent)">ch.tetr.io 프로필</a>에서 리플레이 링크를 복사해 열 수 있습니다.
      </div>`;
      return;
    }

    matchListEl.innerHTML = target.tl
      .map((m) => {
        const [rid, date, opp, myW, oppW, apm, pps, vs] = m;
        const win = myW >= oppW;
        return `<button class="match-row" data-replay="${escHtml(rid)}">
          <span class="wl-pill ${win ? "win" : "loss"}">${win ? "WIN" : "LOSS"}</span>
          <div class="match-info">
            <div class="match-opp">vs ${escHtml(opp)}</div>
            <div class="match-meta num">${escHtml(date)} · ${apm.toFixed(0)} APM · ${pps.toFixed(2)} · ${vs} VS</div>
          </div>
          <div class="match-score num">${myW} - ${oppW} ${this.#playMark(rid)}</div>
        </button>`;
      })
      .join("");

    matchListEl.querySelectorAll<HTMLButtonElement>(".match-row").forEach((btn) => {
      btn.addEventListener("click", () => this.loadFromId(btn.dataset.replay!));
    });
  }

  async #renderArchive(playerId: string) {
    const box = document.getElementById("detailArchive")!;
    const modesEl = document.getElementById("archiveModes")!;
    const listEl = document.getElementById("archiveList")!;
    box.dataset.player = playerId;
    box.classList.add("hidden");
    const all = (await loadArchive())?.replays.filter((r) => r.p === playerId) || [];
    if (!all.length || box.dataset.player !== playerId) return;
    box.classList.remove("hidden");
    const tabs = ARCHIVE_TABS.map(([m, label]) => ({ m, label, rows: all.filter((r) => r.m === m) })).filter((t) => t.rows.length);

    const show = (mode: string, limit: number) => {
      const rows = tabs.find((t) => t.m === mode)!.rows;
      modesEl.innerHTML = tabs
        .map((t) => `<button class="filter-pill ${t.m === mode ? "active" : ""}" data-m="${t.m}">${t.label} ${t.rows.length}</button>`)
        .join("");
      modesEl.querySelectorAll<HTMLButtonElement>("button").forEach((b) => b.addEventListener("click", () => show(b.dataset.m!, 30)));
      const playable = ARCHIVE_PLAYABLE.has(mode);
      listEl.innerHTML =
        (playable ? "" : `<div class="hint-card">이 모드는 뷰어에서 재생이 안 돼요. 누르면 파일로 받아져요.</div>`) +
        rows.slice(0, limit).map((r) => this.#archiveRowHtml(r, playable)).join("") +
        (rows.length > limit ? `<button class="btn more" style="height:36px">더 보기 (${rows.length - limit})</button>` : "");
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
    let pill = `<span class="wl-pill sprint">${r.m === "40l" ? "40L" : r.m === "blitz" ? "BLZ" : "QP"}</span>`;
    let title = "";
    let meta = `${n(r.pps, 2)} PPS`;
    let score = "";
    if (r.m === "league") {
      const win = r.w! > r.l!;
      pill = `<span class="wl-pill ${win ? "win" : "loss"}">${win ? "WIN" : "LOSS"}</span>`;
      title = `vs ${escHtml(r.opp || "?")}`;
      meta = `${n(r.apm)} APM · ${n(r.pps, 2)} · ${r.vs} VS`;
      score = `${r.w} - ${r.l}`;
    } else if (r.m === "40l") title = `${n(r.sec, 3)}s`;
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
    if (!text) return this.#flashHud("파일을 못 받았어요");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/octet-stream" }));
    a.download = `${id}.ttr`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  #renderSearchResults(rawQuery: string) {
    const q = rawQuery.trim();
    const statusEl = document.getElementById("searchStatus")!;
    const outEl = document.getElementById("searchResults")!;
    const hasProxy = Boolean(getChProxyUrl());

    if (!q) {
      const totalPlayers = this.directory?.players.length || 0;
      const totalReplays =
        this.directory?.players.reduce((acc, p) => acc + p.tl.length + (p.s40 ? 1 : 0), 0) || 0;
      statusEl.textContent = `내장 색인: ${totalPlayers}명 · ${totalReplays}경기 즉시 검색${hasProxy ? " (+ 실시간 프록시 연결됨)" : ""}`;
      const quickNames = ["turtle", "5han", "vexsery", "icly", "caboozled_pie", "kazu", "doremy", "firestorm"];
      outEl.innerHTML = `
        <div>
          <div class="section-label">인기 플레이어 바로 검색</div>
          <div style="display:flex;flex-wrap:wrap;gap:6px">
            ${quickNames
              .map((n) => `<button class="filter-pill quick-search-chip" data-q="${n}">${n}</button>`)
              .join("")}
          </div>
        </div>
        <div class="hint-card">
          <div>• 닉네임 일부만 입력해도 <strong>Top 50 · 한국 Top 10 · 네임드</strong>와 이들과 대전한 상대방 경기까지 즉시 찾아 바로 재생합니다.</div>
          <div>• <span class="num">tetr.io/#R:...</span> 링크나 리플레이 ID를 검색창에 그대로 붙여넣고 엔터를 눌러도 바로 열립니다.</div>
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
      statusEl.textContent = `리플레이 ID 감지됨: ${maybeReplayId}`;
      outEl.innerHTML = `<button class="match-row" id="btnQuickOpenReplay">
        <span class="wl-pill sprint">ID</span>
        <div class="match-info">
          <div class="match-opp num">R:${escHtml(maybeReplayId)}</div>
          <div class="match-meta">탭해서 리플레이 바로 다운로드 및 재생</div>
        </div>
        <div class="match-score">열기 ${this.#playMark(maybeReplayId)}</div>
      </button>`;
      document.getElementById("btnQuickOpenReplay")?.addEventListener("click", () => {
        this.loadFromId(maybeReplayId);
      });
      return;
    }

    if (!this.directory) {
      statusEl.textContent = "색인 로딩 중…";
      outEl.innerHTML = "";
      return;
    }

    const { players, matches } = searchDirectory(this.directory, q);
    statusEl.textContent = `플레이어 ${players.length}명 · 관련 경기 ${matches.length}건`;

    const parts: string[] = [];

    if (players.length) {
      parts.push(`<div>
        <div class="section-label">플레이어 (${players.length})</div>
        <div class="player-list" id="searchPlayerList">
          ${players.map((p) => this.#renderPlayerRowHtml(p)).join("")}
        </div>
      </div>`);
    }

    if (matches.length) {
      parts.push(`<div>
        <div class="section-label">매칭된 경기 리플레이 (${matches.length})</div>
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
        <div>TETR.IO 서버에서 <strong>${escHtml(q)}</strong> 계정의 최신 전적을 실시간 조회할 수 있습니다.</div>
        <div class="hint-actions">
          <button id="btnRunLiveLookup" class="btn primary" style="height:30px">실시간 조회: ${escHtml(q)}</button>
        </div>
      </div>`);
    } else if (!exactFound) {
      parts.push(`<div class="hint-card">
        <div><strong>${escHtml(q)}</strong> 계정은 기본 내장 63명(Top 50·KR·네임드) 목록에 없습니다. ${BUNDLED ? "프로필에서 경기를 골라 테트리오에서 보거나, 리플레이 파일을 받아 링크 · 파일 탭에서 열어 주세요." : `TETR.IO 공식 API(ch.tetr.io)가 브라우저 직접 요청을 차단해, 프로필에서 <span class="num">#R:...</span> 링크를 복사하거나 설정에서 무료 프록시를 연결하면 모든 유저를 실시간 검색할 수 있습니다.`}</div>
        <div class="hint-actions">
          <a class="btn primary" style="height:29px;text-decoration:none" href="https://ch.tetr.io/u/${encodeURIComponent(q.toLowerCase())}" target="_blank" rel="noopener noreferrer">ch.tetr.io/u/${escHtml(q)} 열기 ↗</a>
          ${BUNDLED ? "" : `<button id="btnOpenProxySettings" class="btn" style="height:29px">프록시 설정</button>`}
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
    statusEl.textContent = `TETR.IO 서버에서 '${username}' 조회 중…`;
    try {
      const livePlayer = await fetchLiveUserViaProxy(username);
      statusEl.textContent = `'${livePlayer.u}' 실시간 조회 완료`;
      await this.#openPlayerDetail(livePlayer, "search");
    } catch (err: any) {
      statusEl.textContent = err?.message || "실시간 조회에 실패했습니다.";
    }
  }

  #renderFeaturedAndRecent() {
    const fl = document.getElementById("featuredList")!;
    fl.innerHTML = FEATURED_REPLAYS.map(
      (item) => `<button class="preset-item" data-id="${item.id}">
        <div>
          <div class="preset-title">${escHtml(item.title)}</div>
          <div class="preset-meta num">${escHtml(item.meta)}</div>
        </div>
        <span class="tag-pill">${escHtml(item.tag)}</span>
      </button>`
    ).join("");
    fl.querySelectorAll<HTMLButtonElement>(".preset-item").forEach((btn) => {
      btn.addEventListener("click", () => this.loadFromId(btn.dataset.id!));
    });

    const recent = loadRecentReplays();
    const sec = document.getElementById("recentSection")!;
    const rl = document.getElementById("recentList")!;
    if (!recent.length) {
      sec.style.display = "none";
      return;
    }
    sec.style.display = "block";
    rl.innerHTML = recent
      .map(
        (item) => `<button class="preset-item" data-id="${escHtml(item.id)}">
          <div>
            <div class="preset-title">${escHtml(item.title)}</div>
            <div class="preset-meta num">${escHtml(item.score)} · ${escHtml(item.date)} · ${escHtml(item.id)}</div>
          </div>
          <span class="tag-pill">열기</span>
        </button>`
      )
      .join("");
    rl.querySelectorAll<HTMLButtonElement>(".preset-item").forEach((btn) => {
      btn.addEventListener("click", () => this.loadFromId(btn.dataset.id!));
    });
  }

  #renderSummaryModal() {
    const r = this.replay;
    if (!r) return;
    const head = document.getElementById("summaryHead")!;
    const body = document.getElementById("summaryBody")!;
    const title = document.getElementById("summaryModalTitle")!;

    if (!r.isMultiplayer) {
      const s = r.rounds[0].players[0].summary;
      title.textContent = `${s.username} · ${r.gamemode.toUpperCase()} 요약`;
      head.innerHTML = `<tr><th>항목</th><th>기록</th></tr>`;
      body.innerHTML = [
        ["시간", `${(s.frames / 60).toFixed(2)}s`],
        ["라인 / 피스", `${s.lines}L / ${s.pieces}P`],
        ["PPS", s.pps.toFixed(2)],
        ["Quads / T-Spins", `${s.quads} / ${s.tspins}`]
      ]
        .map(([k, v]) => `<tr><td>${k}</td><td class="num">${v}</td></tr>`)
        .join("");
      return;
    }

    const i1 = this.slotIndices[0];
    const i2 = this.slotIndices[1];
    const p1 = r.players[i1];
    const p2 = r.players[i2];
    title.textContent = `${p1.username} ${p1.wins} - ${p2.wins} ${p2.username} · 라운드별 스탯`;

    head.innerHTML = `<tr>
      <th>R</th>
      <th>승자</th>
      <th>시간</th>
      <th style="color:var(--p1)">${escHtml(p1.username.slice(0, 9))}</th>
      <th style="color:var(--p2)">${escHtml(p2.username.slice(0, 9))}</th>
    </tr>`;

    body.innerHTML = r.rounds
      .map((rd, idx) => {
        const s1 = rd.players[i1]?.summary;
        const s2 = rd.players[i2]?.summary;
        const p1Won = rd.winnerUserId === p1.id;
        const winCol = p1Won ? "var(--p1)" : "var(--p2)";
        const winnerName = p1Won ? p1.username : p2.username;
        return `<tr class="${idx === this.roundIdx ? "active-row" : ""}" data-round="${idx}">
          <td class="num">R${idx + 1}</td>
          <td style="color:${winCol};font-weight:700">${escHtml(winnerName)}</td>
          <td class="num">${this.#fmtTime(rd.maxFrame)}</td>
          <td class="num">${s1 ? `${s1.apm.toFixed(0)} / ${s1.pps.toFixed(2)} / ${s1.vs.toFixed(0)}` : "-"}</td>
          <td class="num">${s2 ? `${s2.apm.toFixed(0)} / ${s2.pps.toFixed(2)} / ${s2.vs.toFixed(0)}` : "-"}</td>
        </tr>`;
      })
      .join("");

    body.querySelectorAll<HTMLTableRowElement>("tr").forEach((tr) => {
      tr.addEventListener("click", () => {
        this.selectRound(Number(tr.dataset.round), true);
        this.#closeAllModals();
      });
    });
  }

  #useSkin(skin: CustomSkin) {
    this.renderer.customSkin = skin;
    document.getElementById("skinCustom")!.classList.remove("hidden");
    this.#renderFrame();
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
    (document.getElementById("proxyUrlInput") as HTMLInputElement).value = getChProxyUrl();
  }

  #bindUI() {
    if (BUNDLED) document.getElementById("proxyRow")!.style.display = "none";
    document.getElementById("btnMissingFile")!.addEventListener("click", () => {
      document.getElementById("fileInput")!.click();
    });
    // Transport buttons
    this.btnPlay.addEventListener("click", () => this.setPlaying(!this.playing));
    this.btnStepBack.addEventListener("click", () => this.stepFrames(-1));
    this.btnStepFwd.addEventListener("click", () => this.stepFrames(1));
    document.getElementById("btnBack3")!.addEventListener("click", () => this.seekDeltaFrames(-180));
    document.getElementById("btnFwd3")!.addEventListener("click", () => this.seekDeltaFrames(180));
    this.btnPrevRound.addEventListener("click", () => {
      if (this.replay && this.roundIdx > 0) this.selectRound(this.roundIdx - 1, this.playing);
      else if (this.runner) this.seekDeltaFrames(-this.runner.frame);
    });
    this.btnNextRound.addEventListener("click", () => {
      if (this.replay && this.roundIdx < this.replay.rounds.length - 1) {
        this.selectRound(this.roundIdx + 1, this.playing);
      }
    });
    this.elSpeeds.innerHTML = SPEEDS.map((v) => `<button title="${v}배속">${v}x</button>`).join("");
    this.elSpeeds.querySelectorAll("button").forEach((b, i) =>
      b.addEventListener("click", () => {
        this.speedIdx = i;
        this.#syncTransportUI();
      })
    );
    this.btnAutoNext.addEventListener("click", () => {
      this.autoNext = !this.autoNext;
      this.#syncTransportUI();
    });

    // Scrubber
    this.elScrubber.addEventListener("pointerdown", () => {
      this.#scrubbing = true;
    });
    this.elScrubber.addEventListener("input", () => {
      if (!this.runner) return;
      this.#seekTo(Number(this.elScrubber.value));
      this.#syncTransportUI();
      this.#renderFrame();
    });
    const endScrub = () => {
      this.#scrubbing = false;
    };
    this.elScrubber.addEventListener("pointerup", endScrub);
    this.elScrubber.addEventListener("change", endScrub);

    // View mode toggle
    this.btnViewMode.addEventListener("click", () => {
      if (this.viewMode === "2p") this.viewMode = "p1";
      else if (this.viewMode === "p1") this.viewMode = "p2";
      else this.viewMode = "2p";
      this.#syncViewModeBtn();
      this.#renderFrame();
    });

    // Multi-player custom room selector
    const onMultiChange = () => {
      this.slotIndices = [Number(this.elSelectP1.value), Number(this.elSelectP2.value)];
      this.#buildRoundPills();
      this.#syncHeader();
      this.#renderFrame();
    };
    this.elSelectP1.addEventListener("change", onMultiChange);
    this.elSelectP2.addEventListener("change", onMultiChange);

    // Audio: on by default, starts with the first tap or key (browser rule)
    const syncAudio = () => {
      const on = this.audio.enabled;
      document.getElementById("iconMuted")!.style.display = on ? "none" : "";
      document.getElementById("iconUnmuted")!.style.display = on ? "" : "none";
    };
    syncAudio();
    for (const type of ["pointerup", "keydown"]) window.addEventListener(type, () => this.audio.unlock(), true);
    const vol = document.getElementById("volumeSlider") as HTMLInputElement;
    vol.value = String(Math.round(this.audio.volume * 100));
    vol.addEventListener("input", () => this.audio.setVolume(Number(vol.value) / 100));
    this.btnAudio.addEventListener("click", () => {
      const next = !this.audio.enabled;
      this.audio.setEnabled(next);
      syncAudio();
      this.#flashHud(next ? "효과음 ON" : "효과음 OFF");
    });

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
        this.#flashHud("기기 회전을 켜서 가로로 돌려보세요");
      }
    });

    // Modals open/close
    document.getElementById("btnLoad")!.addEventListener("click", () => {
      this.#openModal("modalLoad");
    });
    document.getElementById("btnErrorOpenLoad")!.addEventListener("click", () => {
      this.#openModal("modalLoad");
    });
    document.getElementById("btnErrorRetryDemo")!.addEventListener("click", () => this.loadFromId("__offline_demo__"));
    document.getElementById("btnSummary")!.addEventListener("click", () => {
      this.#renderSummaryModal();
      this.#openModal("modalSummary");
    });
    document.getElementById("btnSettings")!.addEventListener("click", () => {
      this.#syncSettingsUI();
      this.#openModal("modalSettings");
    });

    document.querySelectorAll(".modal-close").forEach((btn) => {
      btn.addEventListener("click", () => this.#closeAllModals());
    });
    document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) this.#closeAllModals();
      });
    });

    // 3-Tab Browser bindings
    document.querySelectorAll<HTMLButtonElement>(".tab-btn").forEach((btn) => {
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
        if (syncEl) syncEl.textContent = "LIVE";
        this.#renderRankingList();
      } catch (err: any) {
        this.#flashHud(err?.message || "갱신 실패");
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

    // Load ID form (Tab 3)
    document.getElementById("loadIdForm")!.addEventListener("submit", (e) => {
      e.preventDefault();
      const input = document.getElementById("replayIdInput") as HTMLInputElement;
      if (input.value.trim()) this.loadFromId(input.value);
    });

    // File input + drag/drop
    const fileInput = document.getElementById("fileInput") as HTMLInputElement;
    const dropzone = document.getElementById("fileDropzone")!;
    fileInput.addEventListener("change", () => {
      if (fileInput.files && fileInput.files[0]) {
        this.loadFromFile(fileInput.files[0]);
        fileInput.value = "";
      }
    });
    const handleDrop = (e: DragEvent) => {
      e.preventDefault();
      dropzone.classList.remove("dragover");
      const file = e.dataTransfer?.files?.[0];
      if (file) this.loadFromFile(file);
    };
    dropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      dropzone.classList.add("dragover");
    });
    dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
    dropzone.addEventListener("drop", handleDrop);
    this.stageEl.addEventListener("dragover", (e) => e.preventDefault());
    this.stageEl.addEventListener("drop", handleDrop);

    // Settings bindings
    const updateSettings = (patch: Partial<RenderSettings>) => {
      this.settings = { ...this.settings, ...patch };
      saveRenderSettings(this.settings);
      this.#syncSettingsUI();
      this.#renderFrame();
    };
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
    document.getElementById("btnSaveProxy")!.addEventListener("click", () => {
      const inp = document.getElementById("proxyUrlInput") as HTMLInputElement;
      setChProxyUrl(inp.value);
      this.#syncProxyButtons();
      this.#renderSearchResults((document.getElementById("searchUserInput") as HTMLInputElement).value);
      this.#flashHud(inp.value.trim() ? "프록시 저장됨" : "프록시 해제됨");
    });
    document.getElementById("btnCopyLink")!.addEventListener("click", async () => {
      const url = BUNDLED && this.replay ? `https://tetr.io/#R:${this.replay.id}` : window.location.href;
      try {
        await navigator.clipboard.writeText(url);
        this.#flashHud("링크 복사됨");
      } catch {
        this.#flashHud(this.replay ? `R:${this.replay.id}` : "복사 실패");
      }
      this.#closeAllModals();
    });

    // Touch / Click gestures on canvas stage
    this.canvas.addEventListener("click", (e) => {
      if (!this.runner) return;
      const rect = this.canvas.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
      const zone: "left" | "center" | "right" = relX < 0.32 ? "left" : relX > 0.68 ? "right" : "center";
      const now = performance.now();

      if (zone !== "center" && this.#lastTapZone === zone && now - this.#lastTapTime < 280) {
        window.clearTimeout(this.#singleTapTimer);
        this.#lastTapTime = 0;
        const delta = zone === "left" ? -180 : 180;
        this.seekDeltaFrames(delta);
        this.#flashHud(zone === "left" ? "-3초" : "+3초", zone);
        return;
      }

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
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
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
        this.speedIdx = Number(e.key) - 1;
        this.#syncTransportUI();
        this.#flashHud(`${SPEEDS[this.speedIdx]}x`);
      } else if (e.key === "Escape") {
        this.#closeAllModals();
      }
    });
  }
}

new ReplayViewerApp();

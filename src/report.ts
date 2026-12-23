import { analyzeRound, derived, numbersFor, rate, SAMPLE, type Highlight, type PlayerNumbers, type RoundAnalysis } from "./analysis";
import type { ParsedReplay } from "./engine";

// The match report: graphs over time, numbers side by side, big moments, round table.

export type ReportTab = "graph" | "stats" | "moments" | "rounds";

export interface ReportHost {
  replay: ParsedReplay;
  slots: number[]; // which players are shown left and right (one for solo runs)
  round: number;
  frame: number;
  jump(round: number, frame: number): void;
  playAll(items: Highlight[]): void;
  save(name: string, data: Blob): void;
}

export const esc = (s: unknown) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const clock = (f: number) => `${Math.floor(f / 3600)}:${String(Math.floor(f / 60) % 60).padStart(2, "0")}`;
const COLORS = ["var(--p1)", "var(--p2)"];
const dot = (i: number) => `<i class="key-dot" style="background:${COLORS[i]}"></i>`;

export function namesRow(names: string[]): string {
  return `<div class="duel-names">${names.map((n, i) => `<span>${dot(i)}${esc(n)}</span>`).join("")}</div>`;
}

export interface DuelRow {
  label: string;
  hint?: string;
  v: (number | null)[];
  d?: number; // decimals
  unit?: string;
  low?: boolean; // smaller is better
  flat?: boolean; // neither is better
}

/** One line per number, bars growing from the middle; a single column when there is one player. */
export function duelRows(rows: DuelRow[]): string {
  return rows
    .map((r) => {
      const max = Math.max(...r.v.map((x) => Math.abs(x ?? 0)), 1e-9);
      const txt = (x: number | null | undefined) => (x == null ? "—" : `${x.toLocaleString("en-US", { minimumFractionDigits: r.d ?? 0, maximumFractionDigits: r.d ?? 0 })}${r.unit ?? ""}`);
      const name = `<span class="duel-label">${esc(r.label)}${r.hint ? `<small>${esc(r.hint)}</small>` : ""}</span>`;
      if (r.v.length < 2) return `<div class="duel solo">${name}<b class="num">${txt(r.v[0])}</b></div>`;
      const [a, b] = r.v;
      const tie = r.flat || a == null || b == null || txt(a) === txt(b);
      const aWins = !tie && (r.low ? a! < b! : a! > b!);
      const bar = (x: number | null, i: number) => `<span><i style="width:${((Math.abs(x ?? 0) / max) * 100).toFixed(1)}%;background:${COLORS[i]}"></i></span>`;
      return `<div class="duel">
        <b class="num ${!tie && !aWins ? "less" : ""}">${txt(a)}</b>${name}<b class="num ${aWins ? "less" : ""}">${txt(b)}</b>
        <div class="duel-bars">${bar(a, 0)}${bar(b, 1)}</div>
      </div>`;
    })
    .join("");
}

const CLEARS: [string, string][] = [
  ["singles", "싱글"],
  ["doubles", "더블"],
  ["triples", "트리플"],
  ["quads", "쿼드"],
  ["tspinsingles", "T스핀 싱글"],
  ["tspindoubles", "T스핀 더블"],
  ["tspintriples", "T스핀 트리플"],
  ["minitspinsingles", "미니 스핀 싱글"],
  ["minitspindoubles", "미니 스핀 더블"],
  ["minitspintriples", "미니 스핀 트리플"],
  ["allclear", "올클리어"]
];

export class MatchReport {
  tab: ReportTab = "graph";
  #round = 0;
  #whole = true;
  #byTime = false;
  #job = 0;
  readonly #body: HTMLElement;
  #host!: ReportHost;

  constructor(body: HTMLElement) {
    this.#body = body;
  }

  open(host: ReportHost) {
    this.#host = host;
    this.#round = host.round;
    this.show(this.tab);
  }

  show(tab: ReportTab) {
    this.tab = tab;
    this.#job++;
    this.#body.scrollTop = 0;
    if (tab === "graph") void this.#graph();
    else if (tab === "stats") this.#stats();
    else if (tab === "moments") void this.#moments();
    else this.#rounds();
  }

  get #players() {
    return this.#host.slots.map((i) => this.#host.replay.players[i]);
  }

  #roundPicker(extra = ""): string {
    const n = this.#host.replay.rounds.length;
    if (n < 2) return "";
    return `<div class="round-picker">${extra}${this.#host.replay.rounds
      .map((_, i) => `<button class="filter-pill ${!(extra && this.#whole) && i === this.#round ? "active" : ""}" data-r="${i}">${i + 1}</button>`)
      .join("")}</div>`;
  }

  #bindRounds(redraw: () => void) {
    this.#body.querySelectorAll<HTMLButtonElement>("[data-r]").forEach((b) =>
      b.addEventListener("click", () => {
        this.#whole = b.dataset.r === "all";
        if (!this.#whole) this.#round = Number(b.dataset.r);
        redraw();
      })
    );
    const row = this.#body.querySelector<HTMLElement>(".round-picker");
    const on = row?.querySelector<HTMLElement>(".active");
    if (row && on) row.scrollLeft = on.offsetLeft - row.clientWidth / 2;
  }

  // ---------------------------------------------------------------- graphs

  async #graph() {
    const job = ++this.#job;
    const rd = this.#host.replay.rounds[this.#round];
    this.#body.innerHTML = `${this.#roundPicker()}<div class="hint">계산 중…</div>`;
    this.#bindRounds(() => void this.#graph());
    let a: RoundAnalysis;
    try {
      a = await analyzeRound(this.#host.replay, this.#round);
    } catch {
      if (job === this.#job) this.#body.querySelector(".hint")!.textContent = "이 라운드는 분석하지 못했어요.";
      return;
    }
    if (job !== this.#job) return;
    const who = this.#players.map((p) => rd.players.findIndex((q) => q.userId === p.id)).filter((i) => i >= 0);
    const multi = this.#host.replay.isMultiplayer;
    const charts: { title: string; sub: string; d: number; data: number[][] }[] = [
      ...(multi ? [{ title: "공격 속도", sub: "APM, 최근 8초", d: 0, data: who.map((i) => rate(a.attack[i], 8, 60)) }] : []),
      { title: "블록 속도", sub: "PPS, 최근 5초", d: 2, data: who.map((i) => rate(a.pieces[i], 5, 1)) },
      { title: "쌓인 높이", sub: "줄", d: 0, data: who.map((i) => a.height[i]) },
      ...(multi ? [{ title: "누적 공격", sub: "줄", d: 0, data: who.map((i) => a.attack[i]) }] : [])
    ];
    const here = this.#round === this.#host.round ? Math.min(this.#host.frame, a.frames) : 0;
    this.#body.innerHTML = `${this.#roundPicker()}
      ${who.length > 1 ? namesRow(this.#players.map((p) => p.username)) : ""}
      <div class="charts" tabindex="0" role="group" aria-label="시간별 그래프. 좌우 화살표로 움직이고 엔터로 그 장면을 봐요">
        ${charts.map((c, i) => `<figure><figcaption><span>${c.title} <small>${c.sub}</small></span><span class="read num" data-c="${i}"></span></figcaption><div class="plot"></div></figure>`).join("")}
      </div>
      <button class="btn primary go-frame"></button>`;
    this.#bindRounds(() => void this.#graph());

    const box = this.#body.querySelector<HTMLElement>(".charts")!;
    const plots = [...box.querySelectorAll<HTMLElement>(".plot")];
    const W = Math.max(240, plots[0].clientWidth);
    const H = 84;
    const L = 30;
    const x = (f: number) => L + (f / Math.max(1, a.frames)) * (W - L - 6);
    plots.forEach((el, i) => (el.innerHTML = chartSvg(charts[i].data, W, H, L, x, a.frames, i === plots.length - 1)));
    const go = this.#body.querySelector<HTMLButtonElement>(".go-frame")!;
    let cur = here;
    const place = (f: number) => {
      cur = Math.max(0, Math.min(a.frames, Math.round(f)));
      const k = Math.min(charts[0].data[0].length - 1, Math.round(cur / SAMPLE));
      charts.forEach((c, i) => {
        box.querySelector(`[data-c="${i}"]`)!.innerHTML = c.data.map((d, j) => `<span>${who.length > 1 ? dot(j) : ""}${d[k].toFixed(c.d)}</span>`).join("");
        const line = plots[i].querySelector(".cur")!;
        line.setAttribute("x1", String(x(cur)));
        line.setAttribute("x2", String(x(cur)));
      });
      go.textContent = `${clock(cur)} 장면 보기 ▶`;
    };
    place(here);
    const at = (e: PointerEvent) => {
      const r = plots[0].getBoundingClientRect();
      place(((e.clientX - r.left - L) / (r.width - L - 6)) * a.frames);
    };
    box.addEventListener("pointerdown", at);
    box.addEventListener("pointermove", at);
    box.addEventListener("dblclick", () => this.#host.jump(this.#round, cur));
    box.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") place(cur + (e.key === "ArrowLeft" ? -60 : 60));
      else if (e.key === "Enter") this.#host.jump(this.#round, cur);
      else return;
      e.preventDefault();
      e.stopPropagation();
    });
    go.addEventListener("click", () => this.#host.jump(this.#round, cur));
  }

  // ---------------------------------------------------------------- numbers

  #stats() {
    const { replay } = this.#host;
    const rounds = this.#whole ? replay.rounds : [replay.rounds[this.#round]];
    const n = this.#players.map((p) => numbersFor(rounds, p.id));
    const d = n.map((x) => (x ? derived(x) : null));
    const v = (f: (x: PlayerNumbers) => number) => n.map((x) => (x ? f(x) : null));
    const e = (k: keyof ReturnType<typeof derived>) => d.map((x) => (x ? x[k] : null));
    const per = (a: number, b: number) => (b ? a / b : 0);
    const vs = replay.isMultiplayer;
    const main: DuelRow[] = [
      ...(vs ? [{ label: "APM", hint: "분당 공격", v: v((x) => x.apm), d: 1 }] : []),
      { label: "PPS", hint: "초당 블록", v: v((x) => x.pps), d: 2 },
      ...(vs
        ? [
            { label: "VS", hint: "공격 + 쓰레기 처리", v: v((x) => x.vs), d: 1 },
            { label: "APP", hint: "블록당 공격", v: e("app"), d: 3 },
            { label: "DS/S", hint: "초당 지운 쓰레기 줄", v: e("dss"), d: 3 },
            { label: "DS/P", hint: "블록당 지운 쓰레기 줄", v: e("dsp"), d: 3 },
            { label: "VS/APM", hint: "높을수록 처리 위주", v: e("vsapm"), d: 3, flat: true }
          ]
        : [])
    ];
    const hands: DuelRow[] = [
      { label: "KPP", hint: "블록당 키 입력", v: v((x) => per(x.inputs, x.pieces)), d: 2, low: true },
      { label: "KPS", hint: "초당 키 입력", v: v((x) => per(x.inputs, x.sec)), d: 2 },
      { label: "피네스", hint: "최소 입력으로 놓은 비율", v: v((x) => per(x.perfect, x.pieces) * 100), d: 1, unit: "%" },
      { label: "피네스 실수", v: v((x) => x.faults), low: true },
      { label: "홀드", hint: "블록당", v: v((x) => per(x.holds, x.pieces) * 100), d: 1, unit: "%", flat: true }
    ];
    const attack: DuelRow[] = [
      { label: "만든 공격", hint: "상쇄 전", v: v((x) => x.attack) },
      { label: "보낸 줄", v: v((x) => x.sent) },
      { label: "받은 줄", v: v((x) => x.received), low: true },
      { label: "지운 쓰레기 줄", v: v((x) => x.dug), flat: true },
      { label: "최대 스파이크", v: v((x) => x.spike) },
      { label: "최대 콤보", v: v((x) => x.combo) },
      { label: "최대 B2B", v: v((x) => x.b2b) }
    ];
    const clears: DuelRow[] = CLEARS.map(([k, label]) => ({ label, v: v((x) => x.clears[k] || 0), flat: true })).filter((r) => r.v.some((x) => x));
    const handling = this.#handling(rounds[0].index);
    const all = replay.rounds.length > 1 ? `<button class="filter-pill ${this.#whole ? "active" : ""}" data-r="all">전체</button>` : "";
    this.#body.innerHTML = `${this.#roundPicker(all)}
      ${this.#players.length > 1 ? namesRow(this.#players.map((p) => p.username)) : ""}
      <section>${duelRows(main)}</section>
      <div class="section-label">손</div><section>${duelRows(hands)}</section>
      ${vs ? `<div class="section-label">공격과 쓰레기</div><section>${duelRows(attack)}</section>` : ""}
      ${clears.length ? `<div class="section-label">줄 지우기</div><section>${duelRows(clears)}</section>` : ""}
      ${handling}`;
    this.#bindRounds(() => this.#stats());
  }

  #handling(round: number): string {
    const h = this.#players.map((p) => this.#host.replay.rounds[round].players.find((q) => q.userId === p.id)?.options?.handling);
    if (!h.some(Boolean)) return "";
    const f = (x: any, k: string) => (x?.[k] == null ? null : Number(x[k]));
    const cell = (x: any, k: string) => {
      const n = f(x, k);
      if (n == null) return "—";
      if (k === "sdf") return n >= 41 ? "∞" : `${n}X`;
      return `${n}F <small>${((n * 1000) / 60).toFixed(0)}ms</small>`;
    };
    const rows = [["arr", "ARR"], ["das", "DAS"], ["dcd", "DCD"], ["sdf", "SDF"]];
    return `<div class="section-label">조작 설정</div><section>${rows
      .map(([k, label]) =>
        h.length > 1
          ? `<div class="duel plain"><b class="num">${cell(h[0], k)}</b><span class="duel-label">${label}</span><b class="num">${cell(h[1], k)}</b></div>`
          : `<div class="duel solo"><span class="duel-label">${label}</span><b class="num">${cell(h[0], k)}</b></div>`
      )
      .join("")}</section>`;
  }

  // ---------------------------------------------------------------- moments

  async #moments() {
    const job = ++this.#job;
    const { replay } = this.#host;
    const found: Highlight[] = [];
    for (let i = 0; i < replay.rounds.length; i++) {
      if (job !== this.#job) return;
      this.#body.innerHTML = `<div class="hint">명장면 찾는 중… ${i + 1}/${replay.rounds.length}</div>`;
      try {
        found.push(...(await analyzeRound(replay, i)).highlights);
      } catch {
        // leave this round out
      }
    }
    if (job === this.#job) this.#momentList(found);
  }

  #momentList(found: Highlight[]) {
    if (!found.length) {
      this.#body.innerHTML = `<div class="hint">큰 장면이 없는 경기예요.</div>`;
      return;
    }
    const best = [...found].sort((a, b) => b.score - a.score).slice(0, 40);
    if (this.#byTime) best.sort((a, b) => a.round - b.round || a.f - b.f);
    const rounds = this.#host.replay.rounds;
    this.#body.innerHTML = `<div class="filter-row"><div class="filter-pills">
        <button class="filter-pill ${this.#byTime ? "" : "active"}" data-o="0">센 순서</button>
        <button class="filter-pill ${this.#byTime ? "active" : ""}" data-o="1">시간 순서</button>
      </div><button class="btn primary reel">TOP 10 이어 보기 ▶</button></div>
      <div class="player-list">${best
        .map((h, i) => {
          const p = rounds[h.round].players[h.p];
          const slot = this.#players.findIndex((q) => q.id === p.userId);
          return `<button class="match-row" data-h="${i}"><div class="match-info"><div class="match-opp">${esc(h.label)}</div>
            <div class="match-meta">${slot >= 0 && this.#players.length > 1 ? dot(slot) : ""}${esc(p.username)}</div></div>
            <div class="match-score num">${rounds.length > 1 ? `R${h.round + 1} · ` : ""}${clock(h.f)} <span class="play-chevron">▶</span></div></button>`;
        })
        .join("")}</div>`;
    this.#body.querySelectorAll<HTMLButtonElement>("[data-h]").forEach((b) =>
      b.addEventListener("click", () => {
        const h = best[Number(b.dataset.h)];
        this.#host.jump(h.round, h.f - 90);
      })
    );
    this.#body.querySelectorAll<HTMLButtonElement>("[data-o]").forEach((b) =>
      b.addEventListener("click", () => {
        this.#byTime = b.dataset.o === "1";
        this.#momentList(found);
      })
    );
    this.#body.querySelector(".reel")!.addEventListener("click", () => this.#host.playAll([...found].sort((a, b) => b.score - a.score).slice(0, 10)));
  }

  // ---------------------------------------------------------------- rounds

  #rounds() {
    const { replay } = this.#host;
    const ps = this.#players;
    const line = (x: { apm: number; pps: number; vs: number } | null | undefined) =>
      x ? (replay.isMultiplayer ? `${x.apm.toFixed(0)}/${x.pps.toFixed(2)}/${x.vs.toFixed(0)}` : x.pps.toFixed(2)) : "-";
    this.#body.innerHTML = `<div style="overflow-x:auto"><table class="summary-table rounds">
      <thead><tr><th>R</th><th>승자</th><th>시간</th>${ps.map((p, i) => `<th>${ps.length > 1 ? dot(i) : ""}${esc(p.username.slice(0, 9))}</th>`).join("")}</tr></thead>
      <tbody>${replay.rounds
        .map((rd, i) => {
          const w = replay.players.find((p) => p.id === rd.winnerUserId);
          const slot = ps.findIndex((p) => p.id === w?.id);
          return `<tr class="${i === this.#host.round ? "active-row" : ""}" data-round="${i}"><td class="num">R${i + 1}</td>
            <td>${replay.isMultiplayer ? `${slot >= 0 ? dot(slot) : ""}<span class="who">${esc(w?.username ?? "?")}</span>` : "—"}</td><td class="num">${clock(rd.maxFrame)}</td>
            ${ps.map((p) => `<td class="num">${line(rd.players.find((q) => q.userId === p.id)?.summary)}</td>`).join("")}</tr>`;
        })
        .join("")}
        ${replay.rounds.length > 1 ? `<tr class="total"><td>전체</td><td>${ps.map((p) => p.wins).join(" - ")}</td><td></td>${ps.map((p) => `<td class="num">${line(numbersFor(replay.rounds, p.id))}</td>`).join("")}</tr>` : ""}
      </tbody></table></div>
      <div class="hint">칸은 ${replay.isMultiplayer ? "APM / PPS / VS" : "PPS"} 순서. 줄을 누르면 그 라운드로 가요.</div>
      <button class="btn csv">표로 저장 (CSV)</button>`;
    this.#body.querySelectorAll<HTMLElement>("tr[data-round]").forEach((tr) => tr.addEventListener("click", () => this.#host.jump(Number(tr.dataset.round), 0)));
    this.#body.querySelector(".csv")!.addEventListener("click", () => this.#host.save(`${replay.id}.csv`, new Blob(["\ufeff" + this.#csv()], { type: "text/csv" })));
  }

  #csv(): string {
    const head = ["round", "player", "won", "seconds", "apm", "pps", "vs", "app", "dss", "dsp", "attack", "sent", "received", "cleared_garbage", "pieces", "inputs", "holds", "perfect_finesse", "finesse_faults", "max_spike", "max_combo", "max_b2b", ...CLEARS.map(([k]) => k)];
    const rows = this.#host.replay.rounds.flatMap((rd, i) =>
      rd.players.map((p) => {
        const n = numbersFor([rd], p.userId)!;
        const d = derived(n);
        const r = (x: number, k = 3) => Number(x.toFixed(k));
        return [i + 1, p.username, p.userId === rd.winnerUserId ? 1 : 0, r(n.sec), r(n.apm), r(n.pps), r(n.vs), r(d.app), r(d.dss), r(d.dsp), n.attack, n.sent, n.received, n.dug, n.pieces, n.inputs, n.holds, n.perfect, n.faults, n.spike, n.combo, n.b2b, ...CLEARS.map(([k]) => n.clears[k] || 0)];
      })
    );
    return [head, ...rows].map((r) => r.join(",")).join("\r\n");
  }
}

function niceMax(v: number): number {
  const p = 10 ** Math.floor(Math.log10(Math.max(v, 1e-6)));
  return [1, 2, 3, 4, 6, 8, 10].map((m) => m * p).find((m) => m >= v) ?? v;
}

function chartSvg(data: number[][], W: number, H: number, L: number, x: (f: number) => number, frames: number, timeAxis: boolean): string {
  const max = niceMax(Math.max(1, ...data.flat()));
  const B = timeAxis ? 16 : 4;
  const y = (v: number) => H - B - (v / max) * (H - B - 8);
  const grid = [0, max / 2, max].map((v) => `<line class="grid" x1="${L}" x2="${W - 6}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 5}" y="${y(v) + 3.5}" text-anchor="end">${Number(v.toFixed(2))}</text>`).join("");
  const lines = data
    .map((d, i) => `<path d="${d.map((v, k) => `${k ? "L" : "M"}${x(Math.min(k * SAMPLE, frames)).toFixed(1)} ${y(v).toFixed(1)}`).join("")}" style="stroke:${COLORS[i]}"/>`)
    .join("");
  const sec = frames / 60;
  const every = [5, 10, 15, 30, 60, 120, 300].find((s) => sec / s <= 6) ?? 600;
  let ticks = "";
  if (timeAxis) for (let s = 0; s <= sec; s += every) ticks += `<text x="${x(s * 60)}" y="${H - 2}" text-anchor="middle">${clock(s * 60)}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${grid}${ticks}<line class="cur" y1="4" y2="${H - B}"/>${lines}</svg>`;
}

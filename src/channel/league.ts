import { getRankStyle } from "../directory";
import { columns } from "./chart";
import { loadHome, loadLadder, showable } from "./data";
import { countryName, esc, flag, num, rankBadge, skeleton } from "./format";
import { choice, two, type Page } from "./page";

const enc = encodeURIComponent;

/** Cutoffs, the spread of TR, and where the ranked players come from. */
export async function leaguePage(el: HTMLElement, page: Page) {
  el.innerHTML = `${skeleton(6)}`;
  const [h, l] = await Promise.all([loadHome(), loadLadder()]);
  if (!page.alive()) return;
  const ranks = Object.entries(h.ranks).filter(([k, v]) => k !== "total" && v.count).sort((a, b) => b[1].tr - a[1].tr);
  const total = h.stats.rankedcount;
  const step = 500;
  // Each column in the colour of the rank most of it belongs to
  const rankAt = (tr: number) => (ranks.find(([, v]) => v.tr <= tr) || ranks[ranks.length - 1])[0];
  const bins = Array.from({ length: 50 }, (_, i) => {
    const r = rankAt((i + 0.5) * step);
    return { label: `${r.toUpperCase()} · ${num(i * step)}~${num((i + 1) * step)} TR`, v: 0, text: "", color: getRankStyle(r).fg };
  });
  for (const t of l.tr) bins[Math.min(49, Math.floor(t / step))].v++;
  for (const b of bins) b.text = `${num(b.v)}명`;
  const by = new Map<string, { n: number; top: number; tr: number }>();
  l.c.forEach((c, i) => {
    if (!c) return;
    const x = by.get(c) || { n: 0, top: 0, tr: 0 };
    x.n++;
    x.tr += l.tr[i];
    if (i < 1000) x.top++;
    by.set(c, x);
  });
  const best = choice(page, "best1000", false);
  const countries = (box: HTMLElement) => {
    const val = (x: { n: number; top: number }) => (best.v ? x.top : x.n);
    const rows = [...by].sort((a, b) => val(b[1]) - val(a[1])).slice(0, 10);
    box.innerHTML = `<h2>나라별 랭커</h2><div class="seg small">${["전체", "상위 1000위"].map((t, i) => `<button data-b="${i}" class="${best.v === !!i ? "on" : ""}" aria-pressed="${best.v === !!i}">${t}</button>`).join("")}</div>
      <ul class="hbars">${rows.map(([c, x]) => `<li><a href="#/lb/league?c=${c}"><span>${flag(c)}${esc(countryName(c))}</span><i><u class="${c === "KR" ? "kr" : ""}" style="width:${((val(x) / val(rows[0][1])) * 100).toFixed(1)}%"></u></i><b>${num(val(x))}</b></a></li>`).join("")}</ul>`;
    box.querySelectorAll<HTMLElement>("[data-b]").forEach((b) => b.addEventListener("click", () => ((best.v = b.dataset.b === "1"), countries(box))));
  };
  el.innerHTML = `<h1 class="page">테트라 리그 한눈에</h1>
    ${two(`<section class="card"><h2>랭크별 커트라인과 평균</h2><div class="table"><table><thead><tr><th>랭크</th><th>커트라인</th><th>상위</th><th>APM</th><th>PPS</th><th>VS</th><th>인원</th></tr></thead>
      <tbody>${ranks.map(([r, v]) => `<tr><th><a href="#/lb/league?rank=${enc(r)}">${rankBadge(r)}</a></th><td><b>${num(v.tr)}</b></td><td>${(v.percentile * 100).toFixed(1).replace(/\.0$/, "")}%</td><td>${num(v.apm, 1)}</td><td>${v.pps.toFixed(2)}</td><td>${num(v.vs, 1)}</td><td>${num(v.count)}</td></tr>`).join("")}</tbody></table></div>
      <p class="note">커트라인은 지금 그 랭크 맨 아래 TR이라 계속 움직여요. 랭크를 누르면 그 랭크 유저만 보여요.</p></section>`, `<section class="card dist"></section>
    <section class="card nations"></section>`)}
    <p class="note end-note">랭크 있는 유저 ${num(total)}명 · ${esc(showable(l.at))} 기준</p>`;
  columns(el.querySelector(".dist")!, "TR 분포", "색은 랭크, 눌러서 보기", bins, ["0", "5,000", "10,000", "15,000", "20,000", "25,000"]);
  countries(el.querySelector(".nations")!);
  // A rank under the mouse shows where it sits in the spread
  const cols = [...el.querySelectorAll<HTMLElement>(".cols button")];
  const point = (r?: string) => cols.forEach((b, i) => b.classList.toggle("dim", !!r && rankAt((i + 0.5) * step) !== r));
  const table = el.querySelector("tbody")!;
  table.addEventListener("pointerover", (e) => e.pointerType === "mouse" && point(ranks[[...table.rows].indexOf((e.target as Element).closest("tr")!)]?.[0]));
  table.addEventListener("pointerleave", () => point());
}

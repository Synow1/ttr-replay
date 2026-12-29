import { loadAch, loadAchTop, loadProfile, showable, type AchMeta } from "./data";
import { achText } from "./achtext";
import { achValue, CATEGORIES, day, duration, esc, firstText, MEDALS, num, placeMark, short, skeleton } from "./format";
import { row } from "./lists";
import { choice, failure, two, type Page } from "./page";

export async function achPage(el: HTMLElement, page: Page) {
  el.innerHTML = `${skeleton(6)}`;
  const { list, at } = await loadAch();
  if (!page.alive()) return;
  const only = choice(page, "ach", "");
  const draw = () => {
    el.innerHTML = `<h1 class="page">업적 <small>${list.length}개</small></h1>
      <div class="chips scroll stick">${[["", "전체"], ...CATEGORIES].map(([c, title]) => `<button data-c="${c}" class="${only.v === c ? "on" : ""}" aria-pressed="${only.v === c}">${title}</button>`).join("")}</div>${CATEGORIES.map(([c, title]) => {
        const rows = only.v && only.v !== c ? [] : list.filter((m) => m.category === c).sort((a, b) => a.o - b.o);
        return rows.length
          ? `${only.v ? "" : `<h2 class="head">${title}</h2>`}<div class="ach-list">${rows.map((m) => `<a class="ach" href="#/ach/${m.k}"><span><b>${esc(m.name)}${m.event_past ? ` <small>종료</small>` : ""}</b><small>${esc(achText(m))}</small></span><span class="val">${m.first?.[0] ? `<b>${achValue(m, m.first[0][1], m.first[0][2])}</b><small>${(m.tie ?? 1) > 1 ? `공동 1위 ${num(m.tie!)}${m.tie! >= 100 ? "+" : ""}명` : `1위 ${esc(m.first[0][0])}`}</small>` : `<small>${num(m.total)}명</small>`}</span></a>`).join("")}</div>`
          : "";
      }).join("")}<p class="note end-note">${esc(showable(at))} 기준</p>`;
    const chips = el.querySelector<HTMLElement>(".chips")!;
    const on = chips.querySelector<HTMLElement>(".on")!;
    chips.scrollLeft = on.offsetLeft - 60;
    chips.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-c]");
      if (!b) return;
      only.v = b.dataset.c!;
      scrollTo(0, Math.min(scrollY, chips.offsetTop));
      draw();
    });
  };
  draw();
}

const LEVELS: [string, number][] = [["diamond", 5], ["platinum", 4], ["gold", 3], ["silver", 2], ["bronze", 1]];
/** What each medal takes; `have` is the one someone already has. */
function cutoffs(m: AchMeta, have = 0): string {
  const c = m.cut;
  if (!c || m.rt === 2 || !LEVELS.some(([k]) => k in c)) return "";
  // Quick play medals go by height
  const goal = (v: number | null) => (v == null ? "기록만 있으면" : m.rt === 3 ? `${num(v)}m` : achValue(m, v, null));
  return `<section class="card"><h2>메달 기준</h2><ul class="cuts">${LEVELS.map(([k, r]) => (k in c ? `<li class="${r === have ? "have" : ""}"><i class="medal ${k}"></i><span>${MEDALS[r][1]}</span><b>${goal(c[k])}</b><small>${c[`${k}_count`] ? `${num(c[`${k}_count`])}명` : ""}</small></li>` : "")).join("")}</ul></section>`;
}

/** How far it is to the next medal, or "". */
function toNext(m: AchMeta, v: number, rank: number): string {
  if (rank === 5) return "제일 높은 메달까지 땄어요";
  const next = LEVELS.find(([, r]) => r === rank + 1);
  const goal = next && m.rt !== 2 && m.cut ? m.cut[next[0]] : null;
  if (goal == null || [0, 5].includes(m.vt)) return "";
  const gap = goal - v;
  if (!(gap > 0)) return "";
  return `${MEDALS[rank + 1][1]}까지 ${m.vt === 2 || m.vt === 3 ? `${duration(gap)}초 단축` : m.vt === 4 ? `${num(gap, 1)}m` : num(gap, m.deci || 0)}`;
}

/** One achievement; `who` came here from their profile and sees how they did. */
export async function achOnePage(el: HTMLElement, k: number, who: string, page: Page) {
  el.innerHTML = `${skeleton(6)}`;
  const m = (await loadAch()).list.find((x) => x.k === k);
  if (!m) {
    if (page.alive()) el.innerHTML = `<div class="empty"><p>이런 업적이 없어요.</p><a class="btn" href="#/ach">업적 목록</a></div>`;
    return;
  }
  let lost = false;
  const top = m.nolb ? null : await loadAchTop(k).catch(() => ((lost = true), null));
  if (!page.alive()) return;
  const text = achText(m);
  const more = [m.object, m.desc].filter((t) => t && t !== text);
  const about = `<section class="card"><p>${esc(text)}</p>${more.map((t) => `<p class="note">${esc(t)}</p>`).join("")}<p class="note">가진 사람 ${num(m.total)}명${m.event_past ? " · 끝난 이벤트" : ""}</p></section>
    <div class="whose"></div><div class="medal-cuts">${cutoffs(m)}</div>`;
  el.innerHTML = `<h1 class="page">${esc(m.name)}</h1>${two(about, `${top?.top.length ? `<h2 class="head">순위 ${top.top.length}위까지</h2><ol class="rows">${top.top.map((p, i) => row({ place: `${i + 1}`, cls: p.u === who ? "me" : "", pic: p, c: p.c, sub: day(p.t), value: achValue(m, p.v, p.a) })).join("")}</ol><p class="note end-note">${esc(showable(top.at))} 기준</p>` : lost ? `<div class="rest"></div>` : `<p class="note pad">순위가 없는 업적이에요.</p>`}`)}`;
  if (lost) failure(el.querySelector(".rest")!, page.redraw, "순위를 불러오지 못했어요");
  if (!who) return;
  const x = await loadProfile(who, page.alive, false).catch(() => null);
  const mine = x?.p.ach.find((a) => a[0] === k);
  if (!mine || !page.alive()) return;
  const [, v, a, pos, total, rank] = mine;
  el.querySelector(".whose")!.innerHTML = `<section class="card whose"><i class="medal ${(MEDALS[rank] || MEDALS[0])[0]}"></i><span><b>${esc(who)}${pos === 0 ? placeMark(m, 0) : ""}</b><small>${[pos >= 0 && total ? `${pos ? `${num(pos + 1)}위` : firstText(m)} / ${short(total)}명` : "", toNext(m, v, rank)].filter(Boolean).join(" · ")}</small></span><b class="big">${achValue(m, v, a)}</b></section>`;
  el.querySelector(".medal-cuts")!.innerHTML = cutoffs(m, rank);
}

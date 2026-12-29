import { duelRows, esc, type DuelRow } from "../duel";
import { me } from "../me";
import type { Profile } from "../shape.mjs";
import { addRecent, loadProfile, nameNow, recents, rowNumbers, rowOf, digits, stars, stat, STATS, type Field, type Found, type Ladder, type Numbers, type Stat } from "./data";
import { cleanName, everyone, find } from "./find";
import { avatar, flag, MODE_NAME, num, outcome, rankBadge, skeleton } from "./format";
import { failure, two, type Page } from "./page";

// Two players side by side.

interface Side {
  name: string;
  c: string;
  rank: string;
  me: Numbers;
  tr: boolean; // false in the placement games: no TR, no rating
  gl: number;
  rd: number;
  p: Profile | null;
  i: string;
}
/** With what is known of them so far: the profile, or only their row on the ladder. */
function side(name: string, l: Ladder, x: Found | null): Side | null {
  const at = rowOf(l as Field, x?.p.id, name);
  const i = at < 0 ? undefined : at;
  const p = x && !x.missing.has("sum") && !x.failed.has("sum") ? x.p : null;
  const g = p?.league;
  if (p && (i === undefined || (g!.gp && g!.tr > 0)))
    return { name, c: p.c, rank: g!.r, tr: g!.tr > 0, me: { tr: g!.tr, a: g!.a || 0, p: g!.p || 0, vs: g!.vs || 0, gx: g!.gx, gp: g!.gp, gw: g!.gw, lv: p.lv, ar: p.ar }, gl: g!.gl, rd: g!.rd, p, i: p.id };
  return i === undefined ? null : { name, c: l.c[i], rank: l.r[i], tr: true, me: rowNumbers(l, i), gl: l.gl[i], rd: l.rd[i], p, i: l.id(i) };
}
const value = (s: Side, k: Stat): number | null => ((k === "tr" || k === "gx") && !s.tr) || (!s.me.gp && k !== "lv" && k !== "ar") ? null : stat(s.me, k);

const TURNED = { win: "loss", loss: "win", none: "none" } as const;

/** Expected score between two Glicko ratings, each with its own uncertainty. */
export function winChance(a: { gl: number; rd: number }, b: { gl: number; rd: number }): number {
  const q = Math.LN10 / 400;
  const g = 1 / Math.sqrt(1 + (3 * q * q * (a.rd ** 2 + b.rd ** 2)) / Math.PI ** 2);
  return 1 / (1 + 10 ** ((-g * (a.gl - b.gl)) / 400));
}
/** Never as a certainty. */
const share = (w: number) => (w < 0.01 ? "1% 미만" : w > 0.99 ? "99% 이상" : `${Math.round(w * 100)}%`);

export async function vsPage(el: HTMLElement, a: string, b: string, page: Page) {
  const names = [cleanName(a), cleanName(b)];
  if (!names[0] && !names[1]) names[0] = me();
  const both = !!names[0] && !!names[1];
  el.innerHTML = `<h1 class="page">두 명 비교</h1><form class="pick ${both ? "done" : ""}">${names.map((n, i) => `<label><i class="key-dot" style="background:var(--p${i + 1})"></i><input list="vs-names" value="${esc(n)}" placeholder="닉네임" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go" aria-label="${i + 1}번째 닉네임" /></label>`).join("<b>vs</b>")}<button class="btn primary">비교</button><datalist id="vs-names"></datalist></form><div class="versus"></div>`;
  const form = el.querySelector(".pick")!;
  const inputs = [...el.querySelectorAll<HTMLInputElement>(".pick input")];
  const compare = () => {
    const [x, y] = inputs.map((i) => cleanName(i.value));
    location.hash = `#/vs/${encodeURIComponent(x)}/${encodeURIComponent(y)}`;
  };
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    compare();
  });
  const [l, others] = await everyone();
  if (!page.alive()) return;
  const options = el.querySelector("datalist")!;
  for (const x of inputs)
    x.addEventListener("input", () => {
      form.classList.remove("done");
      const q = cleanName(x.value);
      options.innerHTML = q ? find(l, others, q, 12).map((u) => `<option value="${esc(u)}"></option>`).join("") : "";
    });
  const out = el.querySelector<HTMLElement>(".versus")!;
  if (!both) {
    const pool = [...new Set([me(), ...stars(), ...recents()])].filter((u) => u && !names.includes(u)).slice(0, 12);
    const one = names[0] || names[1];
    out.innerHTML = `<p class="note pad">${one ? `${esc(one)}, 누구랑 비교할까요?` : "비교할 두 명을 적어 주세요."}</p>${pool.length ? `<div class="chips">${pool.map((u) => `<button data-u="${esc(u)}">${esc(u)}</button>`).join("")}</div>` : ""}`;
    out.querySelectorAll<HTMLElement>("[data-u]").forEach((x) =>
      x.addEventListener("click", () => {
        (inputs.find((i) => !i.value) || inputs[1]).value = x.dataset.u!;
        out.querySelectorAll<HTMLElement>("[data-u]").forEach((c) => c.classList.toggle("on", inputs.some((i) => i.value === c.dataset.u)));
        if (inputs.every((i) => i.value)) compare();
      })
    );
    return;
  }
  // What the ladder knows at once, the rest as it comes
  const got: (Found | null)[] = [null, null];
  const busy = [true, true];
  const lost = [false, false];
  let drawn = "";
  const draw = () => {
    if (!page.alive()) return;
    got.forEach((x, i) => x && (names[i] = nameNow(x.p.id, x.p.u)));
    if (form.classList.contains("done")) inputs.forEach((x, i) => (x.value = names[i]));
    page.moved(`#/vs/${names.map(encodeURIComponent).join("/")}`);
    const sides = names.map((n, i) => side(n, l, got[i]));
    const stuck = names.filter((_, i) => !sides[i] && !busy[i] && lost[i]);
    const gone = names.filter((_, i) => !sides[i] && !busy[i] && !lost[i]);
    if (stuck.length) return failure(out, page.redraw, `${stuck.map(esc).join(", ")}: 지금은 불러오지 못했어요`);
    if (gone.length) form.classList.remove("done");
    const now = gone.length ? `<p class="note pad">${gone.map(esc).join(", ")}: 이런 유저를 못 찾았어요. 닉네임을 확인해 주세요.</p>` : table(names, sides, got);
    if (now !== drawn) out.innerHTML = drawn = now;
  };
  draw();
  await Promise.all(names.map(async (n, i) => {
    try {
      const x = await loadProfile(n, (now) => ((got[i] = now), draw(), page.alive()), false);
      if (x) got[i] = x;
      lost[i] = !!x?.failed.has("sum");
    } catch {
      lost[i] = true;
    }
    busy[i] = false;
    draw();
  }));
  if (page.alive() && names.every((n, i) => side(n, l, got[i]))) names.forEach(addRecent);
}

function table(names: string[], sides: (Side | null)[], got: (Found | null)[]): string {
  const [x, y] = sides;
  const heads = `<div class="heads">${sides.map((s, i) => {
    const p = got[i]?.p;
    const state = !s ? `<small>기록 받는 중…</small>` : s.tr ? rankBadge(s.rank) : `<small>${s.me.gp ? `배치 ${Math.min(10, s.me.gp)}/10` : "리그 기록 없음"}</small>`;
    return `<a href="#/u/${encodeURIComponent(names[i])}">${avatar({ i: s?.i || p?.id, av: p?.av }, "lg")}<b><i class="key-dot" style="background:var(--p${i + 1})"></i>${flag(s?.c || p?.c || "")}${esc(names[i])}</b>${state}</a>`;
  }).join("")}</div>`;
  if (!x || !y) return `<section class="card">${heads}</section>${skeleton(5)}`;
  const w = x.tr && y.tr ? winChance(x, y) : null;
  const keys: Stat[] = ["tr", "a", "p", "vs", "app", "dss", "gx", "win", "gp", "lv", "ar"];
  const rows: DuelRow[] = keys.map((k) => ({ label: STATS[k].label, hint: STATS[k].hint, d: digits(k, Math.max(value(x, k) ?? 0, value(y, k) ?? 0)), unit: STATS[k].unit, flat: k === "gp", v: [value(x, k), value(y, k)] }));
  const solo: DuelRow[] = x.p && y.p
    ? (["40l", "blitz"] as const).map((m) => {
        const v = [x, y].map((s) => s.p!.modes[m]?.cur?.v ?? null);
        return m === "40l" ? { label: MODE_NAME[m], hint: "최고 기록", low: true, d: 3, unit: "초", v: v.map((z) => (z == null ? null : z / 1000)) } : { label: MODE_NAME[m], hint: "최고 기록", v };
      })
    : [];
  const met = (x.p?.recent || []).filter((m) => nameNow(m.oi, m.o) === y.name).map(outcome).concat(x.p ? [] : (y.p?.recent || []).filter((m) => nameNow(m.oi, m.o) === x.name).map((m) => TURNED[outcome(m)]));
  const chance = w == null
    ? `<p class="note">${[x, y].some((s) => !s.tr && s.me.gp) ? "배치 중이라 예상 승률은 아직 없어요. 10판을 다 하면 나와요." : "리그 기록이 없어서 예상 승률은 없어요."}</p>`
    : `<div class="chance"><b>${share(w)}</b><span>예상 승률</span><b>${share(1 - w)}</b></div>
      <div class="split"><i style="width:${(w * 100).toFixed(1)}%;background:var(--p1)"></i><i style="flex:1;background:var(--p2)"></i></div>
      <p class="note">Glicko 레이팅(${num(x.gl)}±${Math.round(x.rd)}, ${num(y.gl)}±${Math.round(y.rd)})으로 어림잡은 값이에요. 공식 수치가 아니에요.</p>`;
  return two(`<section class="card">${heads}${chance}
      ${met.length ? `<p class="note">최근 맞대결: ${esc(x.name)} ${met.filter((m) => m === "win").length}승 ${met.filter((m) => m === "loss").length}패</p>` : ""}</section>`,
    `<section class="card">${duelRows([...rows, ...solo].filter((r) => r.v.some((v) => v != null)))}</section>`);
}

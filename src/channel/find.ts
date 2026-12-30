import { loadField, loadKnown, newerThan, placeText, type Field, type Known } from "./data";
import { num, rankBadge } from "./format";
import { row } from "./lists";

// Players by name: finding them, and their line in a list whether or not they are on the ladder.

export async function everyone(): Promise<[Field, string[], Map<string, Known>]> {
  const [l, known] = await Promise.all([loadField(), loadKnown()]);
  return [l, [...known.keys()].filter((u) => !l.row.has(u)), known];
}

/** A typed or pasted name: also out of a link to a profile, here or on TETRA CHANNEL. */
export function cleanName(s: string): string {
  const link = /(?:tetr\.io|ttr-replay)\/(?:#\/)?u\/([\w-]+)/i.exec(s);
  return (link ? link[1] : s).trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
}

/** The name itself, then names that start with the text, then names that contain it; both in ladder order. */
export function find(l: Field, others: string[], q: string, max: number): string[] {
  const starts: string[] = l.row.has(q) || others.includes(q) ? [q] : [];
  const inside: string[] = [];
  for (const names of [l.u, others])
    for (const u of names) {
      if (u.startsWith(q)) starts.push(u);
      else if (inside.length < max && u.includes(q)) inside.push(u);
      if (starts.length > max) break;
    }
  return [...new Set([...starts, ...inside])].slice(0, max);
}

/** How many slips of the finger lie between two names (a wrong, missing, extra or swapped letter); above `most` it stops counting. */
export function slips(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let two: number[] = [];
  let one = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const now = [i];
    let least = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(one[j] + 1, now[j - 1] + 1, one[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, two[j - 2] + 1);
      now.push(v);
      if (v < least) least = v;
    }
    if (least > most) return most + 1;
    [two, one] = [one, now];
  }
  return one[b.length];
}
/** Names someone may have meant, the likeliest first. */
export function near(l: Field, others: string[], q: string): string[] {
  if (q.length < 4) return [];
  const most = q.length < 7 ? 1 : 2;
  const by: string[][] = [[], []];
  for (const names of [l.u, others])
    for (const u of names) {
      const n = slips(q, u, most);
      if (n && n <= most) by[n - 1].push(u);
    }
  return by.flat().slice(0, 6);
}

export function ladderRow(l: Field, known: Map<string, Known>, u: string): string {
  const i = l.row.get(u);
  const k = known.get(u);
  const ap = (a: number, p: number, vs?: number) => `${num(a)} APM · ${p.toFixed(2)} PPS${vs ? ` · ${num(vs)} VS` : ""}`;
  if (k && (newerThan(l, k) || (i === undefined && k.tr > 0))) {
    const guess = !k.s && i !== undefined && k.r === "z" && l.r[i] === "z";
    return row({ place: k.s ? num(k.s) : guess ? placeText(l, i) : "–", cls: guess ? "est" : "", pic: k, c: k.c, badge: rankBadge(k.r), sub: ap(k.a, k.p, k.vs), value: num(k.tr), unit: "TR" });
  }
  if (i === undefined) return row({ place: "–", pic: k || { u }, c: k?.c || "", sub: k?.gp && k.gp < 10 ? `배치 ${k.gp}/10 · ${ap(k.a, k.p, k.vs)}` : k?.at === 0 ? "" : "리그 순위 없음", value: "" });
  return row({ place: placeText(l, i), cls: l.r[i] === "z" ? "est" : "", pic: k || { i: l.id(i), u }, c: k?.c || l.c[i], badge: rankBadge(l.r[i]), sub: ap(l.a[i], l.p[i], l.vs[i]), value: num(l.tr[i]), unit: "TR" });
}
/** Someone just looked up gets their picture where they already stand. */
export function redraw(box: HTMLElement, l: Field, known: Map<string, Known>, u: string) {
  box.querySelectorAll(`a[href="#/u/${encodeURIComponent(u)}"]`).forEach((a) => {
    const li = a.closest("li.row");
    if (li) li.outerHTML = ladderRow(l, known, u);
  });
}

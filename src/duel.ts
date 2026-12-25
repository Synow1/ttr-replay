// Two players side by side, bars growing from the middle.

export const esc = (s: unknown) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const COLORS = ["var(--p1)", "var(--p2)"];
export const dot = (i: number) => `<i class="key-dot" style="background:${COLORS[i]}"></i>`;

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
      // Where less is better the longer bar still belongs to the better one
      const least = r.low && r.v.every((x) => x != null && x > 0) ? Math.min(...(r.v as number[])) : 0;
      const bar = (x: number | null, i: number) => `<span><i class="${!tie && aWins === !!i ? "less" : ""}" style="width:${((least ? least / x! : Math.abs(x ?? 0) / max) * 100).toFixed(1)}%;background:${COLORS[i]}"></i></span>`;
      return `<div class="duel">
        <b class="num ${!tie && !aWins ? "less" : ""}">${txt(a)}</b>${name}<b class="num ${aWins ? "less" : ""}">${txt(b)}</b>
        <div class="duel-bars">${bar(a, 0)}${bar(b, 1)}</div>
      </div>`;
    })
    .join("");
}

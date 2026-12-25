import type { Pace } from "./analysis";

// Where a solo run was slow and which pieces cost extra keys: for the overview and the report.

export const paceHtml = (p: Pace): string => {
  const count = new Map<string, number>();
  for (const { mino, extra } of p.faults) count.set(mino, (count.get(mino) ?? 0) + extra);
  const worst = [...count].sort((a, b) => b[1] - a[1]);
  return `<div class="section-label">구간 <small>블록을 넷으로 나눴어요 · 누르면 거기부터 봐요</small></div>
    <div class="ov-cells pace">${p.parts
      .map(
        ({ from, to, f, sec }, i) => `<button class="${i === p.slowest ? "slow" : ""}" data-at="${f}">
          <small>${from}~${to}번째</small><b class="num">${sec.toFixed(2)}초</b><small class="num">${((to - from + 1) / sec).toFixed(2)} PPS</small></button>`
      )
      .join("")}</div>
    <button class="pace-line" data-at="${p.stop.f}"><span>제일 길게 멈춘 곳</span><b class="num">${p.stop.sec.toFixed(2)}초 · ${p.stop.piece}번째 블록</b></button>
    ${worst.length ? `<div class="pace-line"><span>실수가 난 블록</span><b class="num">${worst.map(([mino, n]) => `${mino.toUpperCase()} ${n}`).join(" · ")}</b></div>` : ""}`;
};

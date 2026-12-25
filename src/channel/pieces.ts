// A little of the game itself on the home page. Drawn here, nothing of TETR.IO's own.

type Cell = [x: number, y: number];
const SHAPES: [color: string, cells: Cell[]][] = [
  ["#93399f", [[1, 0], [0, 1], [1, 1], [2, 1]]],
  ["#49bfe0", [[0, 0], [0, 1], [0, 2], [0, 3]]],
  ["#f7892d", [[0, 0], [0, 1], [0, 2], [1, 2]]],
  ["#4fbb4a", [[1, 0], [2, 0], [0, 1], [1, 1]]],
  ["#ea5264", [[1, 0], [0, 1], [1, 1], [0, 2]]]
];
const block = ([x, y]: Cell, i = 0) => `<rect x="${x + 0.05}" y="${y + 0.05}" width=".9" height=".9" rx=".14"${i ? ` style="--i:${i}"` : ""}/>`;

/** Pieces that fall behind the map of players, one cell at a time as in the game. */
export const falling = (): string =>
  `<div class="drops" aria-hidden="true">${SHAPES.map(([c, cells]) => `<svg viewBox="0 0 4 4" fill="${c}">${cells.map((p) => block(p)).join("")}</svg>`).join("")}</div>`;

/** On the play button: a T drops into its gap once and completes two lines. */
export function slot(): string {
  const T: Cell[] = [[1, 2], [2, 2], [3, 2], [2, 3]];
  const rest: Cell[] = [];
  for (const y of [2, 3]) for (let x = 0; x < 6; x++) if (!T.some(([a, b]) => a === x && b === y)) rest.push([x, y]);
  return `<svg class="slot" viewBox="0 2 6 2" aria-hidden="true"><g>${rest.map((p) => block(p)).join("")}</g><g class="t">${T.map((p) => block(p)).join("")}</g></svg>`;
}

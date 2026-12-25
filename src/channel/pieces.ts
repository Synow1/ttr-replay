// A little of the game itself on the home page. Drawn here, nothing of TETR.IO's own.

type Cell = [x: number, y: number];
const SHAPES: [color: string, cells: Cell[]][] = [
  ["#a63da0", [[1, 0], [0, 1], [1, 1], [2, 1]]],
  ["#46c58a", [[0, 0], [0, 1], [0, 2], [0, 3]]],
  ["#b5653a", [[0, 0], [0, 1], [0, 2], [1, 2]]],
  ["#8bc43b", [[1, 0], [2, 0], [0, 1], [1, 1]]],
  ["#b42d41", [[1, 0], [0, 1], [1, 1], [0, 2]]]
];
/** One cell as the viewer draws it (renderer.ts, #sprite), in the colour around it. */
const block = ([x, y]: Cell) => `<path d="M${x} ${y}h1v1h-1z"/><path fill="#fff" fill-opacity=".2" d="M${x} ${y}h1v.06h-.94v.94h-.06z"/><path fill="#000" fill-opacity=".26" d="M${x + 1} ${y + 1}h-1v-.06h.94v-.94h.06z"/><path fill="#000" fill-opacity=".13" d="M${x + 0.25} ${y + 0.25}h.5v.5h-.5z"/><path fill="#fff" fill-opacity=".16" d="M${x + 0.31} ${y + 0.31}h.44v.44h-.44z"/><path d="M${x + 0.31} ${y + 0.31}h.38v.38h-.38z"/>`;
const plain = ([x, y]: Cell) => `<rect x="${x + 0.05}" y="${y + 0.05}" width=".9" height=".9" rx=".14"/>`;

/** Pieces that fall behind the map of players, one cell at a time as in the game. */
export const falling = (): string =>
  `<div class="drops" aria-hidden="true">${SHAPES.map(([c, cells]) => `<svg viewBox="0 0 4 4" fill="${c}">${cells.map(block).join("")}</svg>`).join("")}</div>`;

/** On the play button: a T drops into its gap once and completes two lines. */
export function slot(): string {
  const T: Cell[] = [[1, 2], [2, 2], [3, 2], [2, 3]];
  const rest: Cell[] = [];
  for (const y of [2, 3]) for (let x = 0; x < 6; x++) if (!T.some(([a, b]) => a === x && b === y)) rest.push([x, y]);
  return `<svg class="slot" viewBox="0 2 6 2" aria-hidden="true"><g>${rest.map(plain).join("")}</g><g class="t">${T.map(plain).join("")}</g></svg>`;
}

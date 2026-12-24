// The picture TETR.IO shows for a player who never set one: a pattern made from the user id, so it is always the same.
// Same settings as ch.tetr.io, which draws it with identicon.js (Stewart Lord, BSD); this makes only that one kind.

/** For plain ASCII of up to 55 characters, which ids are. */
export function md5(text: string): string {
  const w = new Uint32Array(16);
  const at = (i: number) => (i < text.length ? text.charCodeAt(i) : 128);
  for (let i = 0; i <= text.length; i++) w[i >> 2] |= at(i) << ((i % 4) * 8);
  w[14] = text.length * 8;
  const turn = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const start = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  let [a, b, c, d] = start;
  for (let i = 0; i < 64; i++) {
    const k = i >> 4;
    const f = k === 0 ? (b & c) | (~b & d) : k === 1 ? (d & b) | (~d & c) : k === 2 ? b ^ c ^ d : c ^ (b | ~d);
    const g = [i, 5 * i + 1, 3 * i + 5, 7 * i][k] % 16;
    const x = (a + f + Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) + w[g]) | 0;
    const s = turn[k * 4 + (i % 4)];
    [a, d, c, b] = [d, c, b, (b + ((x << s) | (x >>> (32 - s)))) | 0];
  }
  return [a, b, c, d]
    .map((v, i) => (v + start[i]) >>> 0)
    .map((v) => [0, 8, 16, 24].map((s) => ((v >>> s) & 255).toString(16).padStart(2, "0")).join(""))
    .join("");
}

const made = new Map<string, string>();

export function identicon(id: string): string {
  let url = made.get(id);
  if (url) return url;
  const hash = md5(id);
  const hue = Math.round((parseInt(hash.slice(-7), 16) / 0xfffffff) * 3600) / 10;
  // Fifteen cells fill the middle column and the two left of it; those two are mirrored
  let d = "";
  for (let i = 0; i < 15; i++) {
    if (parseInt(hash[i], 16) % 2) continue;
    const col = 2 - Math.floor(i / 5);
    for (const x of new Set([col, 4 - col])) d += `M${45 + x * 42} ${45 + (i % 5) * 42}h42v42h-42z`;
  }
  url = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><path fill="#080a06" d="M0 0h300v300H0z"/><path fill="hsl(${hue},65%,48%)" d="${d}" shape-rendering="crispEdges"/></svg>`)}`;
  made.set(id, url);
  return url;
}

/** A picture that is not there after all: use the pattern when the image says whose it is. False if it cannot. */
export function noPicture(img: HTMLImageElement): boolean {
  const id = img.dataset.who;
  if (!id) return false;
  delete img.dataset.who;
  img.src = identicon(id);
  return true;
}

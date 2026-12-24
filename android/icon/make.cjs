// Draws the app icon and the site's: node android/icon/make.cjs (needs Playwright's Chromium and Pillow)
const { chromium } = require("playwright"), fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const root = path.resolve(__dirname, "../.."), tmp = process.argv[2] || fs.mkdtempSync("/tmp/icon-");

// A 108 x 108 field as Android wants it; what is outside the middle 72 may be cut off. The T falls through its own light.
const B = 19; // one block
const X = 54 - 1.5 * B, Y = 38.5;
const block = (x, y, i) => {
  const e = 2.6, r = 1.6, s = B - 0.7;
  const p = (...a) => "M" + a.map(([u, v]) => `${x + u} ${y + v}`).join("L") + "Z";
  return `<clipPath id="c${i}"><rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${r}"/></clipPath><g clip-path="url(#c${i})">
    <rect x="${x}" y="${y}" width="${s}" height="${s}" fill="url(#face)"/>
    <path d="${p([0, 0], [s, 0], [s - e, e], [e, e])}" fill="#fff3cf"/>
    <path d="${p([0, 0], [e, e], [e, s - e], [0, s])}" fill="#ffd785"/>
    <path d="${p([s, 0], [s, s], [s - e, s - e], [s - e, e])}" fill="#e05a00"/>
    <path d="${p([0, s], [e, s - e], [s - e, s - e], [s, s])}" fill="#b63c00"/>
    <path d="${p([e, e], [s - e, e], [e, s - e])}" fill="#fff" opacity=".17"/></g>`;
};
const cells = [[1, 0], [0, 1], [1, 1], [2, 1]];
const beam = (col, top, a) => `<rect x="${X + col * B + 0.2}" y="-40" width="${B - 1.1}" height="${top + 43}" fill="url(#beam)" opacity="${a}"/>`;
const defs = `<defs>
  <radialGradient id="bg" cx="54" cy="66" r="66" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#e0422f"/><stop offset=".38" stop-color="#8a1f55"/><stop offset=".72" stop-color="#3a1257"/><stop offset="1" stop-color="#160a33"/></radialGradient>
  <linearGradient id="face" x1="0" y1="${Y}" x2="0" y2="${Y + 2 * B}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ffc53d"/><stop offset="1" stop-color="#ff7a0f"/></linearGradient>
  <linearGradient id="beam" x1="0" y1="8" x2="0" y2="${Y + B}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ffb84d" stop-opacity="0"/><stop offset="1" stop-color="#ffd27a" stop-opacity=".85"/></linearGradient>
  <filter id="glow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="5.5"/></filter>
  <filter id="soft" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="1.6"/></filter></defs>`;
const grid = Array.from({ length: 9 }, (_, i) => `<path d="M${X - 3 * B + i * B - 0.35} -30V140M-30 ${Y - 3 * B + i * B - 0.35}H138" stroke="#fff" stroke-opacity=".07" stroke-width=".6"/>`).join("");
const tilt = (inside) => `<g transform="rotate(-9 54 57)">${inside}</g>`;
const back = `<rect width="108" height="108" fill="url(#bg)"/>${tilt(grid)}`;
const shape = cells.map(([c, r]) => `<rect x="${X + c * B}" y="${Y + r * B}" width="${B - 0.7}" height="${B - 0.7}"/>`).join("");
const cx = X + 1.5 * B - 0.35, cy = Y + 1.5 * B - 0.35;
const front = tilt(`${beam(0, Y + B, 0.5)}${beam(1, Y, 1)}${beam(2, Y + B, 0.5)}
  <g fill="#ff9a3c" filter="url(#glow)" opacity=".85">${shape}</g>
  ${cells.map(([c, r], i) => block(X + c * B, Y + r * B, i)).join("")}
  <path d="M${cx - 3.3} ${cy - 5.2}L${cx + 5.7} ${cy}L${cx - 3.3} ${cy + 5.2}Z" fill="#7a2400" opacity=".7" filter="url(#soft)"/>
  <path d="M${cx - 3.3} ${cy - 5.2}L${cx + 5.7} ${cy}L${cx - 3.3} ${cy + 5.2}Z" fill="#fff" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/>`);
const svg = (box, inside) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="100%" height="100%">${defs}${inside}</svg>`;
const whole = svg("18 18 72 72", back + front);

(async () => {
  const b = await chromium.launch();
  const draw = async (name, html, px, round = 0) => {
    const p = await b.newPage({ viewport: { width: px, height: px } });
    await p.setContent(`<style>*{margin:0}div{width:${px}px;height:${px}px;overflow:hidden;border-radius:${round * px}px}svg{display:block}</style><div>${html}</div>`);
    await p.screenshot({ path: path.join(tmp, name + ".png"), omitBackground: true });
    await p.close();
  };
  await draw("ic_back", svg("0 0 108 108", back), 432);
  await draw("ic_front", svg("0 0 108 108", front), 432);
  await draw("icon-192", whole, 192);
  await draw("icon-64", whole, 64, 0.22);
  await draw("preview", whole, 512, 0.28);
  await b.close();
  const res = path.join(root, "android/app/src/main/res/mipmap-xxxhdpi");
  fs.mkdirSync(res, { recursive: true });
  fs.mkdirSync(path.join(root, "assets"), { recursive: true });
  execFileSync("python3", ["-c", `
import sys
from PIL import Image
t, res, site = sys.argv[1:]
for n in ("ic_back", "ic_front"): Image.open(f"{t}/{n}.png").save(f"{res}/{n}.webp", quality=90, method=6)
for n in ("icon-64", "icon-192"): Image.open(f"{t}/{n}.png").save(f"{site}/{n}.png", optimize=True)
`, tmp, res, path.join(root, "assets")]);
  console.log(tmp);
})();

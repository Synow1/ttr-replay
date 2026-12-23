// Downloads replays from the built-in ranking so the viewer can run where outside requests are blocked
// (e.g. a claude.ai artifact). Usage: node scripts/fetch_bundle.mjs [outDir]; files already there are kept.
import fs from "fs";
import path from "path";
import zlib from "zlib";

const root = path.resolve(import.meta.dirname, "..");
const out = path.resolve(process.argv[2] || path.join(root, ".bundle"), "r");
const PER_PLAYER = 2;
const PER_KR_PLAYER = 4;

const src = fs.readFileSync(path.join(root, "src/directory_data.ts"), "utf8");
const dir = JSON.parse(zlib.gunzipSync(Buffer.from(src.match(/"([A-Za-z0-9+/=]{200,})"/)[1], "base64")));
const featured = fs.readFileSync(path.join(root, "src/presets.ts"), "utf8").match(/id: "[0-9a-f]{12}"/g).map((s) => s.slice(5, -1));

const ids = new Set(featured);
for (const p of dir.players) {
  if (p.s40) ids.add(p.s40[0]);
  p.tl.slice(0, p.c === "KR" ? PER_KR_PLAYER : PER_PLAYER).forEach((m) => ids.add(m[0]));
}

fs.mkdirSync(out, { recursive: true });
let total = 0;
const failed = [];
for (const id of ids) {
  const file = path.join(out, `${id}.json`);
  if (!fs.existsSync(file)) {
    const r = await fetch(`https://inoue.szy.lol/api/replay/${id}`).catch(() => null);
    const text = r?.ok ? await r.text() : "";
    try {
      JSON.parse(text);
      fs.writeFileSync(file, JSON.stringify({ gz: zlib.gzipSync(text, { level: 9 }).toString("base64") }));
    } catch {
      failed.push(`${id}:${r?.status ?? "network"}`);
      if (r?.status === 429) await new Promise((ok) => setTimeout(ok, 15000));
    }
    await new Promise((ok) => setTimeout(ok, 350)); // small community server: one at a time
  }
  if (fs.existsSync(file)) total += fs.statSync(file).size;
}
console.log(`${ids.size} wanted, ${fs.readdirSync(out).length} saved, ${(total / 1048576).toFixed(1)} MB; failed: ${failed.join(" ") || "none"}`);

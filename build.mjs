import fs from "fs";
import path from "path";
import { createHash } from "crypto";
import * as esbuild from "esbuild";

const root = path.resolve(import.meta.dirname);

// Stub chalk (only used by Engine.colorMap ASCII terminal helper) so browser bundle stays lean & dependency-free
const stubChalkPlugin = {
  name: "stub-chalk",
  setup(build) {
    build.onResolve({ filter: /^chalk$/ }, () => ({
      path: "chalk-stub",
      namespace: "stub"
    }));
    build.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
      contents: `const id = (s) => String(s); const proxy = new Proxy(id, { get: () => proxy }); export default proxy;`,
      loader: "js"
    }));
  }
};

const browser = { bundle: true, minify: true, platform: "browser", target: ["es2020", "chrome85", "safari14"], plugins: [stubChalkPlugin] };

/** One self-contained page: template with its script and styles inlined. */
async function page(template, script, styles) {
  const js = await esbuild.build({
    entryPoints: [path.join(root, script)],
    ...browser,
    format: "iife",
    external: ["./pace.js"],
    write: false
  });
  const css = await esbuild.build({
    entryPoints: [path.join(root, styles)],
    bundle: true,
    minify: true,
    write: false,
    loader: { ".woff2": "dataurl" }
  });
  return fs
    .readFileSync(path.join(root, template), "utf8")
    .replace("__ICON__", () => `data:image/svg+xml;base64,${fs.readFileSync(path.join(root, "assets/icon.svg")).toString("base64")}`)
    .replace("<!--__INLINE_CSS__-->", () => `<style>${css.outputFiles[0].text}</style>`)
    .replace("<!--__INLINE_JS__-->", () => `<script>${js.outputFiles[0].text}</script>`);
}

const outHtml = await page("index.html", "src/main.ts", "src/styles.css"); // the replay viewer

const archive = path.join(root, "archive");
fs.rmSync(path.join(root, "dist/archive"), { recursive: true, force: true });
if (fs.existsSync(archive)) fs.cpSync(archive, path.join(root, "dist/archive"), { recursive: true });

// --bundle <dir>: writes <dir>/site, a copy that plays the replays in <dir>/r (scripts/fetch_bundle.mjs)
// from files beside the page. Matches go two to a file and the tiny 40L runs all into one.
const b = process.argv.indexOf("--bundle");
if (b > 0) {
  const dir = path.resolve(process.argv[b + 1]);
  const site = path.join(dir, "site");
  fs.rmSync(site, { recursive: true, force: true });
  fs.mkdirSync(path.join(site, "p"), { recursive: true });
  const all = fs.readdirSync(path.join(dir, "r")).map((f) => {
    const { gz } = JSON.parse(fs.readFileSync(path.join(dir, "r", f), "utf8"));
    return [f.replace(".json", ""), gz];
  });
  const big = all.filter(([, gz]) => gz.length > 30000);
  const groups = [all.filter(([, gz]) => gz.length <= 30000)];
  for (let i = 0; i < big.length; i += 2) groups.push(big.slice(i, i + 2));
  const packOf = {};
  groups.forEach((g, n) => {
    fs.writeFileSync(path.join(site, "p", `${n}.json`), JSON.stringify(Object.fromEntries(g)));
    for (const [id] of g) packOf[id] = n;
  });
  // Optional <dir>/sounds: default sound files for a private copy (never part of the public site)
  const sounds = path.join(dir, "sounds");
  const hasSounds = fs.existsSync(sounds);
  if (hasSounds) {
    const pack = fs.readdirSync(sounds).map((f) => [f.replace(/\.\w+$/, ""), fs.readFileSync(path.join(sounds, f)).toString("base64")]);
    fs.writeFileSync(path.join(site, "s.json"), JSON.stringify(Object.fromEntries(pack)));
  }
  const search =
    "테트리오(TETR.IO) 리플레이를 보는 비공식 뷰어. 랭킹에서 선수를 골라 테트라 리그 경기와 40라인 기록을 재생하고, 배속·프레임 이동·라운드 점수를 본다. 어두운 야경 배경에 주황색 REPLAY 바가 있는 테트리스 대전 화면. 리플레이 파일(.ttrm, .ttr)도 연다.";
  const bundled = outHtml
    .replace(/<link rel="stylesheet" href="font\/pretendard\.css".*?>/, "") // the font files stay with the site
    .replace(/<title>.*?<\/title>/, () => `<title>테트리오 리플레이 뷰어</title>\n  <meta name="claude:search" content="${search}" />`)
    .replace("<body>", () => `<body>\n<script>window.__TTR_BUNDLE__ = ${JSON.stringify(packOf)};${hasSounds ? "window.__TTR_SOUNDS__ = true;" : ""}</script>`);
  fs.writeFileSync(path.join(site, "index.html"), bundled);
  console.log(`Bundled ${all.length} replays in ${groups.length} files -> ${site}`);
  process.exit(0);
}

const dist = path.join(root, "dist");
fs.mkdirSync(dist, { recursive: true });
const ranking = path.join(root, "directory.json"); // lets the next deploy reuse a fresh ranking
if (fs.existsSync(ranking)) fs.copyFileSync(ranking, path.join(dist, "directory.json"));
// What scripts/sync_channel.mjs collected for the channel pages
fs.rmSync(path.join(dist, "data"), { recursive: true, force: true });
if (fs.existsSync(path.join(root, "data"))) fs.cpSync(path.join(root, "data"), path.join(dist, "data"), { recursive: true, filter: (f) => !/(scan|state)\.json$/.test(f) });

// Pretendard (SIL OFL 1.1): split by character range, so a visit loads only the parts it shows
const font = path.join(root, "node_modules/pretendard/dist/web/variable");
fs.mkdirSync(path.join(dist, "font"), { recursive: true });
fs.cpSync(path.join(font, "woff2-dynamic-subset"), path.join(dist, "font/woff2-dynamic-subset"), { recursive: true });
fs.copyFileSync(path.join(font, "pretendardvariable-dynamic-subset.css"), path.join(dist, "font/pretendard.css"));
fs.copyFileSync(path.join(root, "node_modules/country-flag-emoji-polyfill/dist/TwemojiCountryFlags.woff2"), path.join(dist, "font/flags.woff2"));

fs.copyFileSync(path.join(root, "assets/icon-192.png"), path.join(dist, "icon-192.png"));

// The newest Android app, for its update button
fs.rmSync(path.join(dist, "app"), { recursive: true, force: true });
fs.cpSync(path.join(root, "app"), path.join(dist, "app"), { recursive: true });

const channel = await page("channel.html", "src/channel/main.ts", "src/channel/channel.css");
// By this the page notices that the site has a newer one (src/channel/fresh.ts)
const id = createHash("sha256").update(channel).update(outHtml).digest("hex").slice(0, 12);
fs.writeFileSync(path.join(dist, "build.json"), JSON.stringify({ id }));
fs.writeFileSync(path.join(dist, "index.html"), channel.replace("<head>", () => `<head>\n  <meta name="build" content="${id}" />`));
fs.writeFileSync(path.join(dist, "watch.html"), outHtml);
// The engine for the match page, fetched only for 40 LINES runs
await esbuild.build({ ...browser, entryPoints: [path.join(root, "src/pace_run.ts")], format: "esm", outfile: path.join(dist, "pace.js") });
console.log(`Built dist/index.html (${(channel.length / 1024).toFixed(1)} KB) and dist/watch.html (${(outHtml.length / 1024).toFixed(1)} KB)`);

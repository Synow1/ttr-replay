import fs from "fs";
import path from "path";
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

const jsResult = await esbuild.build({
  entryPoints: [path.join(root, "src/main.ts")],
  bundle: true,
  minify: true,
  format: "iife",
  platform: "browser",
  target: ["es2020", "chrome85", "safari14"],
  write: false,
  plugins: [stubChalkPlugin]
});

const cssResult = await esbuild.build({
  entryPoints: [path.join(root, "src/styles.css")],
  bundle: true,
  minify: true,
  write: false,
  loader: { ".woff2": "dataurl" }
});

const jsCode = jsResult.outputFiles[0].text;
const cssCode = cssResult.outputFiles[0].text;

const template = fs.readFileSync(path.join(root, "index.html"), "utf8");
const outHtml = template
  .replace("<!--__INLINE_CSS__-->", `<style>${cssCode}</style>`)
  .replace("<!--__INLINE_JS__-->", `<script>${jsCode}</script>`);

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
  const page = outHtml
    .replace(/<title>.*?<\/title>/, () => `<title>테트리오 리플레이 뷰어</title>\n  <meta name="claude:search" content="${search}" />`)
    .replace("<body>", () => `<body>\n<script>window.__TTR_BUNDLE__ = ${JSON.stringify(packOf)};${hasSounds ? "window.__TTR_SOUNDS__ = true;" : ""}</script>`);
  fs.writeFileSync(path.join(site, "index.html"), page);
  console.log(`Bundled ${all.length} replays in ${groups.length} files -> ${site}`);
  process.exit(0);
}

fs.mkdirSync(path.join(root, "dist"), { recursive: true });
const ranking = path.join(root, "directory.json"); // lets the next deploy reuse a fresh ranking
if (fs.existsSync(ranking)) fs.copyFileSync(ranking, path.join(root, "dist/directory.json"));
const outPath = path.join(root, "dist/index.html");
fs.writeFileSync(outPath, outHtml, "utf8");

console.log(
  `Built ${outPath}\n` +
    `  JS bundle : ${(jsCode.length / 1024).toFixed(1)} KB\n` +
    `  CSS bundle: ${(cssCode.length / 1024).toFixed(1)} KB\n` +
    `  Total HTML: ${(outHtml.length / 1024).toFixed(1)} KB`
);

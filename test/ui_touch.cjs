// The fingers under a replay (watch.html): from a file, in either order, and from the app itself. About 15 seconds.
//   node test/ui_touch.cjs [screenshot folder]
const { chromium } = require("playwright");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");
const esbuild = require("esbuild");
const PHONE = "Mozilla/5.0 (Linux; Android 16; SM-S926N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Mobile Safari/537.36";
const root = path.join(__dirname, "..");
const dist = path.join(root, "dist");
const shots = process.argv[2] || path.join(os.tmpdir(), "ttr-touch");

(async () => {
  fs.mkdirSync(shots, { recursive: true });
  const kept = JSON.parse(fs.readFileSync(path.join(root, "archive/index.json"))).replays.filter((r) => r.m === "league");
  const read = (id) => zlib.gunzipSync(fs.readFileSync(path.join(root, `archive/${id}.json.gz`))).toString();
  const out = esbuild.buildSync({ entryPoints: [path.join(root, "src/replay.ts")], bundle: true, format: "cjs", write: false }).outputFiles[0].text;
  const mod = { exports: {} };
  new Function("module", "exports", out)(mod, mod.exports);
  const { touchFile } = await import("./touches.mjs");
  const many = kept.map((r) => r.id).filter((id) => JSON.parse(read(id)).replay.rounds.length > 4);
  const [one, other] = many;
  const parsed = mod.exports.parseReplayJSON(JSON.parse(read(one)));
  const text = touchFile(parsed, 1).text;
  const replay = (id) => ({ name: `${id}.ttrm`, mimeType: "application/octet-stream", buffer: Buffer.from(read(id)) });
  const touches = { name: "touches.txt", mimeType: "text/plain", buffer: Buffer.from(text) };

  const types = { ".js": "text/javascript", ".html": "text/html", ".json": "application/json" };
  const server = http.createServer((q, r) => {
    const f = path.join(dist, decodeURIComponent(q.url.split("?")[0]));
    if (!f.startsWith(dist) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.writeHead(404).end();
    r.writeHead(200, { "Content-Type": types[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(r);
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const page = `http://127.0.0.1:${server.address().port}/watch.html`;
  const browser = await chromium.launch();
  const bad = [];

  const use = async ([n, width, height, touch, app]) => {
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, ...(touch ? { userAgent: PHONE } : {}) });
    const p = await c.newPage();
    p.setDefaultTimeout(10000);
    const check = (ok, what) => ok || bad.push(`${n}: ${what}`);
    p.on("pageerror", (e) => bad.push(`${n}: ${e.message}`));
    if (app) await p.addInitScript((t) => (window.TTRApp = { version: () => 25, play() {}, saveStart: () => false, touches: (a, b) => ((window.asked = [a, b]), t) }), text);
    await p.goto(page);
    await p.waitForSelector("#recentSection", { state: "attached" });
    const open = async (files, found) => {
      await p.setInputFiles("#fileInput", files);
      await p.waitForFunction((f) => /터치랑 보기/.test(document.querySelector("#modalOverview .ov-go").innerText) === f && !document.getElementById("btnOverviewPlay").disabled, found);
      if (!found) await p.waitForTimeout(500);
      const over = await p.evaluate(() => document.querySelector("#modalOverview .ov-go").scrollWidth - document.querySelector("#modalOverview .ov-go").clientWidth);
      check(over <= 0, "the buttons under the overview do not fit");
      await p.click("#btnOverviewPlay");
      await p.click("#intro.on");
      await p.waitForTimeout(3500);
    };
    const pad = p.locator("#touchPad");
    /** Orange on the small screen: a button that is held. */
    const lit = () =>
      p.evaluate(() => {
        const c = document.querySelector("#touchPad canvas");
        const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) n += d[i] > 230 && d[i + 1] > 90 && d[i + 1] < 130 && d[i + 2] < 30;
        return n;
      });
    if (app) await open(replay(one), true);
    else if (touch) {
      await p.setInputFiles("#fileInput", touches); // first the fingers, then the match
      await p.waitForFunction(() => /저장했어요/.test(document.getElementById("loadNote").textContent));
      await open(replay(one), true);
    } else await open([replay(one), touches], true);
    check(await pad.isVisible(), "no fingers");
    let most = 0;
    for (let i = 0; i < 20; i++) {
      most = Math.max(most, await lit());
      await p.waitForTimeout(40);
    }
    check(most > 100, "no button lights up");
    await p.screenshot({ path: `${shots}/${n}.png` });
    // It covers neither the controls nor the board
    const box = (s) => p.locator(s).boundingBox();
    const [a, d, s] = [await box("#touchPad"), await box("#dock"), await box("#stage")];
    check(a.y + a.height <= d.y + 1, "it lies over the controls");
    if (width > height && height <= 500) check(a.x >= s.x + s.width, "it lies over the board");
    check(a.x >= 0 && a.x + a.width <= width, "it sticks out");
    // Off and on again
    await p.click("#btnTouchOff");
    check(!(await pad.isVisible()), "it cannot be turned off");
    await p.click("#btnTools");
    check((await p.innerText("#touchTitle")) === "내 터치 보기", "the tools do not offer it");
    await p.click('[data-tool="touch"]');
    check(await pad.isVisible(), "it does not come back");
    if (app) check((await p.evaluate(() => window.asked[1] - window.asked[0])) < 4 * 3600e3, "the app is asked for more than is needed");
    // Another match has none of them
    await p.click("#btnLoad");
    await open(replay(other), false);
    check(!(await pad.isVisible()), "the fingers lie over a match they did not play");
    await c.close();
  };
  try {
    await Promise.all([["tall", 384, 832, true, false], ["wide", 832, 384, true, true], ["pc", 1600, 900, false, false]].map(use));
  } catch (e) {
    bad.push(String(e.stack || e));
  }
  await browser.close();
  server.close();
  console.log(bad.length ? `FAIL\n${bad.join("\n")}` : `PASS fingers (pictures in ${shots})`);
  process.exit(bad.length ? 1 : 0);
})();

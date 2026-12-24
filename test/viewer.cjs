// Uses every viewer tool (watch.html) in a real browser, on a phone and a PC at once. About 20 seconds.
//   node test/viewer.cjs [url of watch.html] [screenshot folder]     default: the local build
const { chromium } = require("playwright");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const dist = path.join(__dirname, "../dist");
const [, , url, shots = path.join(os.tmpdir(), "ttr-viewer")] = process.argv;

(async () => {
  fs.mkdirSync(shots, { recursive: true });
  const types = { ".html": "text/html", ".json": "application/json" };
  const server = http.createServer((q, r) => {
    const f = path.join(dist, decodeURIComponent(q.url.split("?")[0]));
    if (!f.startsWith(dist) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.writeHead(404).end();
    r.writeHead(200, { "Content-Type": types[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(r);
  });
  if (!url) await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const page = url || `http://127.0.0.1:${server.address().port}/watch.html`;
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "127.0.0.1" } : undefined;
  const browser = await chromium.launch({ proxy, args: ["--autoplay-policy=no-user-gesture-required"] });
  const bad = [];

  const use = async ([n, width, height, touch]) => {
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, permissions: ["clipboard-read", "clipboard-write"], acceptDownloads: true });
    const p = await c.newPage();
    p.setDefaultTimeout(20000);
    const check = (ok, what) => ok || bad.push(`${n}: ${what}`);
    p.on("pageerror", (e) => bad.push(`${n}: ${e.message}`));
    p.on("console", (m) => m.type() === "error" && !/Failed to load/.test(m.text()) && bad.push(`${n}: ${m.text()}`));
    const shot = (k) => p.screenshot({ path: `${shots}/${n}_${k}.png` });
    const rows = () => p.locator("#rankingList .player-row").allInnerTexts();
    const saved = async (click) => {
      const [d] = await Promise.all([p.waitForEvent("download"), click()]);
      return [d.suggestedFilename(), fs.readFileSync(await d.path())];
    };
    await p.goto(page);
    await p.waitForTimeout(2500);
    await shot("main");
    // Ranking and a player
    await p.click("#btnLoad");
    await p.waitForTimeout(300);
    check((await rows()).length >= 100, "the ranking is short");
    await p.click("[data-filter=hidden]");
    check((await rows()).some((t) => t.includes("≈")), "no hidden ranks in the ranking");
    await p.click("[data-filter=top]");
    const first = (await rows())[0];
    await p.click("[data-sort=app]");
    check((await rows())[0] !== first, "sorting changes nothing");
    await p.click("[data-sort=tr]");
    await shot("ranking");
    await p.locator(".player-row", { hasText: "5han" }).first().click();
    await p.waitForTimeout(300);
    await p.selectOption("#detailCompare select", { index: 2 });
    await shot("player");
    await p.click("#modalLoad .modal-close");
    // Analysis
    await p.click("#btnSummary");
    await p.waitForTimeout(900);
    const chart = await p.locator(".charts").boundingBox();
    await p.mouse.click(chart.x + chart.width * 0.6, chart.y + 60);
    check(await p.locator(".go-frame").count(), "tapping the graph offers no moment");
    for (const t of ["stats", "rounds"]) {
      await p.click(`[data-report=${t}]`);
      await p.waitForTimeout(300);
      await shot(t);
    }
    const [, csv] = await saved(() => p.click(".csv"));
    check(csv.toString().includes("round,player,won") && csv.toString().split("\r\n").length > 2, "the CSV is empty");
    await p.click("[data-report=moments]");
    await p.waitForTimeout(3000);
    await shot("moments");
    await p.click(".reel");
    await p.click("#chips button");
    // Tools
    await p.click("#btnTools");
    await p.locator("[data-fumen]").nth(1).click();
    await p.waitForTimeout(500);
    check((await p.inputValue("#fumenText")).startsWith("v115@"), "no fumen");
    await p.click("[data-tool=loop]");
    await p.waitForTimeout(1500);
    await p.click("#chips button");
    await p.waitForTimeout(400);
    check((await p.locator("#chips button").allInnerTexts()).join().includes("반복"), "the loop did not start");
    await p.click("#btnTools");
    await p.click("[data-tool=clip]");
    await p.waitForSelector("#modalClip:not(.hidden)");
    await p.waitForTimeout(500);
    check(await p.evaluate(() => document.getElementById("clipVideo").videoWidth > 0), "the clip does not play");
    const [clip, video] = await saved(() => p.click("#btnClipSave"));
    check(/\.(mp4|webm)$/.test(clip) && video.length > 20000, "the clip was not saved");
    await p.click("#modalClip .modal-close");
    for (const k of ["Backslash", "x", "Period"]) await p.keyboard.press(k);
    await p.waitForTimeout(300);
    const [png] = await saved(() => p.keyboard.press("s"));
    check(png.endsWith(".png"), "the screen was not saved");
    await c.close();
  };

  await Promise.all([["phone", 390, 844, true], ["pc", 1360, 800, false]].map((v) => use(v).catch((e) => bad.push(`${v[0]}: ${e.message.split("\n")[0]}`))));
  await browser.close();
  server.close();
  console.log(bad.length ? bad.join("\n") : `viewer: ranking, analysis, CSV, fumen, loop, clip, screenshot OK on phone and PC (${shots})`);
  process.exit(bad.length ? 1 : 0);
})();

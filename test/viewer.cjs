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
    // A match opens as an overview; playing it brings the players in once, and both can be turned off
    const kept = JSON.parse(fs.readFileSync(path.join(__dirname, "../archive/index.json"))).replays;
    const m = kept.find((r) => r.m === "league" && r.w !== r.l);
    const open = async (id) => {
      await p.goto("about:blank");
      await p.goto(`${page}#R:${id}`);
    };
    const intro = () => p.evaluate(() => /\bon\b/.test(document.getElementById("intro").className) && !/off/.test(document.getElementById("intro").className));
    await open(m.id);
    await p.waitForSelector("#btnOverviewPlay:enabled");
    check((await p.locator(".ov-score b").allInnerTexts()).map(Number).sort().join() === [m.w, m.l].sort().join(), "the overview shows another score");
    check((await p.locator(".ov-round").count()) === m.w + m.l, "the overview misses rounds");
    check((await p.locator("#timeReadout").innerText()) === "", "the match started behind its overview");
    await p.waitForFunction(() => document.querySelectorAll(".ov-stand .rank-badge").length === 2).catch(() => check(false, "no rank and TR in the overview"));
    check((await p.locator(".ov-now b").allInnerTexts()).filter((t) => Number(t) > 0).length === 6, "the overview does not say how the two play");
    await shot("overview");
    await p.locator(".ov-round").nth(1).click();
    await p.waitForSelector(".intro.on");
    await p.waitForTimeout(1600);
    await shot("intro");
    check(/\d TR/.test(await p.locator("#intro").innerText()), "no TR as the players come in");
    await p.click("#intro");
    await p.waitForTimeout(700);
    check(/ROUND\s*2/i.test(await p.locator("#topbar, header").first().innerText()), "it did not start at the round picked");
    await p.click("#btnNextRound");
    await p.waitForTimeout(400);
    check(!(await intro()), "the players came in again for the next round");
    await p.click("#btnSettings");
    await p.click("#chkIntro");
    await p.click("#chkOverview");
    await open(kept.find((r) => r.m === "40l").id);
    await p.waitForFunction(() => /^0:0[1-9]/.test(document.querySelector("#timeReadout").textContent)).catch(() => check(false, "with both off it did not just play"));
    check(!(await intro()), "the switch did not stop the entrance");
    await c.close();
  };

  // In the app someone still in placement games has no TR yet; how they play is shown all the same
  const placing = async () => {
    const c = await browser.newContext({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true });
    await c.addInitScript(() => (window.TTRApp = { version: () => 99, play() {}, update() {} }));
    await c.route(/\/data\/|directory\.json/, (r) => r.abort());
    await c.route("**/live/api/users/**", (r) => {
      const u = r.request().url();
      const data = u.endsWith("/summaries/league") ? { gamesplayed: 6, tr: -1, rank: "z", standing: -1, apm: 54.44, pps: 1.66, vs: 110.64 } : u.includes("/records/") ? { entries: [] } : { _id: "x", username: "x" };
      return r.fulfill({ json: { success: true, data } });
    });
    const p = await c.newPage();
    p.on("pageerror", (e) => bad.push(`placing: ${e.message}`));
    const kept = JSON.parse(fs.readFileSync(path.join(__dirname, "../archive/index.json"))).replays;
    await p.goto(`${page}#R:${kept.find((r) => r.m === "league").id}`);
    await p.waitForFunction(() => document.querySelectorAll(".ov-now b").length === 6, null, { timeout: 20000 });
    const said = await p.locator(".ov-vs").innerText();
    if (!/배치 중 6판/.test(said) || !said.includes("54.4") || /-1/.test(said)) bad.push(`placing: ${said}`);
    await p.screenshot({ path: `${shots}/placing.png` });
    await c.close();
  };

  await Promise.all([placing().catch((e) => bad.push(`placing: ${e.message.split("\n")[0]}`)), ...[["phone", 390, 844, true], ["pc", 1360, 800, false]].map((v) => use(v).catch((e) => bad.push(`${v[0]}: ${e.message.split("\n")[0]}`)))]);
  await browser.close();
  server.close();
  console.log(bad.length ? bad.join("\n") : `viewer: ranking, analysis, CSV, fumen, loop, clip, screenshot, overview, entrance OK on phone and PC (${shots})`);
  process.exit(bad.length ? 1 : 0);
})();

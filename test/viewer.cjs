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
  const types = { ".js": "text/javascript", ".html": "text/html", ".json": "application/json" };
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
    const kept = JSON.parse(fs.readFileSync(path.join(__dirname, "../archive/index.json"))).replays;
    const time = () => p.locator("#timeReadout").innerText();
    const back = () => p.evaluate(() => window.ttrBack());
    const play = async () => {
      await p.click("#btnOverviewPlay:enabled");
      await p.click("#intro.on");
      await p.waitForTimeout(1200);
    };
    // Without a match in the address the list opens and nothing plays; back is left to the app there
    await p.goto(page);
    await p.waitForSelector("#sampleList .preset-item");
    await shot("list");
    check((await time()) === "" && !(await back()), "something plays without having been asked for");
    await p.fill("#replayIdInput", "nonsense");
    await p.click("#loadIdForm button");
    check(/아니에요/.test(await p.innerText("#loadNote")), "a wrong link is not called wrong");
    // The row that was clicked is covered now: Enter means "play", not that row once more
    // A match of one round may have no moments to look at: one with several
    const scores = await p.locator("#sampleList .preset-item").allInnerTexts();
    const main = scores.findIndex((t) => /(\d+) - (\d+)/.test(t) && Number(RegExp.$1) + Number(RegExp.$2) >= 5);
    if (main < 0) throw new Error("no match of several rounds in the list");
    await p.locator("#sampleList .preset-item").nth(main).click();
    await p.waitForSelector("#btnOverviewPlay:enabled");
    await p.keyboard.press("Enter");
    await p.click("#intro.on", { timeout: 5000 }).catch(() => check(false, "Enter on the overview does not play"));
    await p.waitForTimeout(1200);
    await shot("main");
    // On a phone every button is big enough for a finger, and the speeds open from one of them
    if (touch) {
      const small = await p.$$eval(".dock-controls button, .round-pill", (all) => all.map((b) => b.getBoundingClientRect()).filter((b) => b.width && (b.width < 25 || b.height < 34)).length);
      check(!small, `${small} buttons are too small for a finger`);
      await p.click("#btnSpeed");
      check((await back()) && (await p.locator("#speedList").isHidden()), "back does not close the speeds");
      await p.click("#btnSpeed");
      await p.locator("#speedList button").nth(3).click();
      check((await p.innerText("#speedState")) === "2x" && (await p.locator("#speedList").isHidden()), "choosing a speed does nothing");
      await p.click("#btnSpeed");
      await p.locator("#speedList button").nth(2).click();
    }
    // The match waits under a sheet, and the phone's back key closes it
    await p.click("#btnSettings");
    const held = await time();
    await p.waitForTimeout(400);
    check((await time()) === held, "the match goes on under a sheet");
    check((await back()) && (await p.locator("#modalSettings").isHidden()), "back does not close the sheet");
    await p.waitForTimeout(400);
    check((await time()) !== held, "the match does not go on after the sheet");
    // Ranking and a player
    await p.click("#btnLoad");
    await p.click("[data-tab=ranking]");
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
    check((await back()) && (await p.locator("#rankingListView").isVisible()), "back on a player's page does not lead to the list");
    check((await back()) && (await p.locator("#modalLoad").isHidden()), "back does not close the list");
    // Only looking at another match: the one on screen goes on afterwards
    const before = await time();
    await p.click("#btnLoad");
    await p.click("[data-tab=direct]");
    await p.locator("#sampleList .preset-item").nth(main ? 0 : 1).click();
    await p.waitForSelector("#btnOverviewPlay:enabled");
    check((await back()) && (await p.locator("#modalLoad").isVisible()), "back from an overview does not lead to the list");
    await back();
    await p.waitForTimeout(500);
    check((await time()) !== before && (await p.locator("#icoPause").isVisible()), "the match stays held after a look at another one");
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
    await p.waitForSelector(".reel");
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
    check((await p.locator("#chips button").allInnerTexts()).join().includes("구간 반복"), "the loop did not start");
    await p.click("#btnTools");
    await p.click("[data-tool=clip]");
    await p.waitForSelector("#modalClip:not(.hidden)");
    await p.waitForTimeout(500);
    // The black strips under the header and the buttons are left out of it
    const cut = await p.evaluate(() => {
      const v = document.getElementById("clipVideo");
      return (v.videoHeight / v.videoWidth) * (innerWidth / innerHeight);
    });
    check(cut > 0.5 && cut < 0.95, `the clip does not play or shows the whole screen (${cut})`);
    const [clip, video] = await saved(() => p.click("#btnClipSave"));
    check(/\.(mp4|webm)$/.test(clip) && video.length > 20000, "the clip was not saved");
    await p.click("#modalClip .modal-close");
    await p.click("#btnTools");
    await p.locator("[data-fumen]").first().click();
    await p.waitForTimeout(900);
    check((await p.locator("#toast.show").count()) && Number(await p.evaluate(() => getComputedStyle(document.getElementById("toast")).opacity)) === 1, "a message over a sheet is gone before it is read");
    await p.click("#modalTools .modal-close");
    for (const k of ["Backslash", "x", "Period"]) await p.keyboard.press(k);
    await p.waitForTimeout(300);
    const [png] = await saved(() => p.keyboard.press("s"));
    check(png.endsWith(".png"), "the screen was not saved");
    await p.click("#btnTools");
    await p.click("[data-tool=link]");
    await p.waitForTimeout(200);
    check((await p.evaluate(() => navigator.clipboard.readText())).includes("#R:"), "the link was not copied");
    // A match opens as an overview; playing it brings the players in once, and both can be turned off
    const m = kept.find((r) => r.m === "league" && r.w !== r.l && r.w + r.l > 2);
    // Out of the list: with a match in the address the site's own page for it opens instead (test/ui_match.cjs)
    const open = async (id) => {
      await p.goto("about:blank");
      await p.goto(page);
      await p.fill("#replayIdInput", id);
      await p.click("#loadIdForm button");
    };
    const intro = () => p.evaluate(() => /\bon\b/.test(document.getElementById("intro").className) && !/off/.test(document.getElementById("intro").className));
    await open(m.id);
    await p.waitForSelector("#btnOverviewPlay:enabled");
    check((await p.locator(".mt-score b").allInnerTexts()).map(Number).sort().join() === [m.w, m.l].sort().join(), "the overview shows another score");
    check((await p.locator(".mt-rounds [data-round]").count()) === m.w + m.l, "the overview misses rounds");
    check((await p.locator("#timeReadout").innerText()) === "", "the match started behind its overview");
    await p.waitForFunction(() => document.querySelectorAll(".mt-stand .mt-rank").length === 2).catch(() => check(false, "no rank and TR in the overview"));
    check((await p.locator("[data-usual]").allInnerTexts()).filter((t) => Number(t) > 0).length === 10, "the overview does not say how the two play");
    await shot("overview");
    await p.locator(".mt-rounds [data-round]").nth(1).click();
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
    // A run ends on the official time, and then offers to start over
    await p.$eval("#scrubber", (s) => ((s.value = s.max - 30), s.dispatchEvent(new Event("input"))));
    await p.waitForSelector("#again:not(.hidden)");
    check((await time()).startsWith(`0:${kept.find((r) => r.m === "40l").sec.toFixed(3)}`), `the run ends on ${await time()}`);
    await p.click("#btnAgain");
    await p.waitForSelector("#again", { state: "hidden" });
    // The engine does not follow BLITZ: only TETR.IO is offered
    await open(kept.find((r) => r.m === "blitz").id);
    await p.waitForSelector("#btnOverviewPlay:enabled");
    check((await p.locator(".ov-go .btn:visible").allInnerTexts()).join() === "웹에서 ↗,▶ 데스크톱에서 보기", "BLITZ can be played here");
    // A 40 LINES run says where it was slow; a tap plays from there, and its report has no empty tabs
    await p.evaluate(() => localStorage.removeItem("ttr_viewer_settings_v1")); // the overview is on again
    const run = kept.find((r) => r.m === "40l");
    await open(run.id);
    await p.waitForSelector(".pace button");
    const parts = (await p.locator(".pace b").allInnerTexts()).map(parseFloat);
    check(parts.length === 4 && Math.abs(parts.reduce((a, b) => a + b) - run.sec) < 0.03, `the parts ${parts} do not add up to ${run.sec}`);
    check(!(await p.locator("[data-usual]").count()), "league numbers stand beside a solo run");
    await p.locator(".ov-cells [data-about=KPP]").click();
    check((await p.innerText("#toast")).startsWith("KPP: "), "KPP does not say what it means");
    await shot("run");
    await p.locator(".pace button").nth(2).click();
    await p.click("#intro.on");
    await p.click("#btnSummary");
    check(parseFloat((await time()).slice(2)) >= parts[0] + parts[1] - 0.1, "it did not start at the part picked");
    check((await p.locator("#reportTabs .tab-btn:visible").allInnerTexts()).join() === "그래프,구간,스탯", "the report of a run has tabs without use");
    await p.click("[data-report=pace]");
    await p.waitForSelector("#reportBody .pace");
    await shot("pace");
    // With every server gone, a match seen before opens from the device, one's own side first; another one offers ways on
    await p.evaluate((name) => {
      localStorage.setItem("ttr_ch_me", name);
    }, m.opp.toLowerCase());
    await c.route(/\/archive\/|inoue\.szy\.lol/, (r) => r.abort());
    await open(m.id);
    await p.waitForSelector("#btnOverviewPlay:enabled").catch(() => check(false, "the match was not kept on the device"));
    check((await p.locator(".mt-player a").first().innerText()).includes(m.opp), "one's own side is not on the left");
    await p.click("#btnOverviewKeep");
    await p.waitForSelector("#btnOverviewKeep.active");
    await open("abcdefabcdef");
    await p.waitForSelector("#btnErrorRetry:visible");
    check((await p.locator("#errorOverlay .btn:visible").allInnerTexts()).join() === "다시 시도,데스크톱에서 ↗,뒤로", "a match that does not load leaves no way on");
    await shot("failed");
    // Picked in the list, it leads back there, also after another try and without overviews; so does a wrong file
    const pick = async () => {
      await p.fill("#replayIdInput", "abcdefabcdef");
      await p.click("#loadIdForm button");
      await p.waitForSelector("#btnErrorRetry:visible");
    };
    await p.goto("about:blank");
    await p.goto(page);
    await pick();
    await p.click("#btnErrorRetry");
    await p.waitForSelector("#modalOverview", { state: "hidden" });
    check((await back()) && (await p.locator("#modalLoad").isVisible()), "after another try there is no way back to the list");
    await p.evaluate(() => localStorage.setItem("ttr_viewer_settings_v1", '{"showOverview":false}'));
    await p.reload();
    await pick();
    check((await back()) && (await p.locator("#modalLoad").isVisible()), "without overviews there is no way back to the list");
    await p.setInputFiles("#fileInput", { name: "x.ttrm", mimeType: "text/plain", buffer: Buffer.from("no") });
    await p.waitForFunction(() => /파일이 아니에요/.test(document.getElementById("loadNote").textContent), null, { timeout: 5000 }).catch(() => check(false, "a wrong file is not explained in the list"));
    check(await p.locator("#modalLoad").isVisible(), "a wrong file closes the list");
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
    // Against someone the list inside the page does not know, or nobody would be asked for
    const listed = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, "../directory.json"))).players.map((q) => q.u));
    await p.goto(page);
    await p.fill("#replayIdInput", kept.find((r) => r.m === "league" && !listed.has(r.opp)).id);
    await p.click("#loadIdForm button");
    await p.waitForFunction(() => [...document.querySelectorAll("[data-usual]")].filter((x) => x.textContent).length === 10, null, { timeout: 20000 });
    const said = await p.locator("#overviewBody").innerText();
    if (!/배치 6\/10/.test(said) || !said.includes("54.4") || /-1/.test(said)) bad.push(`placing: ${said}`);
    await p.screenshot({ path: `${shots}/placing.png` });
    await c.close();
  };

  await Promise.all([placing().catch((e) => bad.push(`placing: ${e.message.split("\n")[0]}`)), ...[["phone", 390, 844, true], ["pc", 1360, 800, false]].map((v) => use(v).catch((e) => bad.push(`${v[0]}: ${e.message.split("\n")[0]}`)))]);
  await browser.close();
  server.close();
  console.log(bad.length ? bad.join("\n") : `viewer: list, back key, ranking, analysis, CSV, fumen, loop, clip, screenshot, link, overview, pace, entrance, end, failures OK on phone and PC (${shots})`);
  process.exit(bad.length ? 1 : 0);
})();

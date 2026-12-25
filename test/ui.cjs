// Opens every page in a real browser at three sizes and uses it like a phone user would.
//   node test/ui.cjs [url] [screenshot folder]     default: the local build, on a server this starts
// Needs Playwright (npm i -g playwright). Pictures from tetr.io are replaced: it refuses automated browsers.
const { chromium } = require("playwright");
const http = require("http");
const fs = require("fs");
const path = require("path");
const dist = path.join(__dirname, "../dist");
const [, , url, shots = path.join(require("os").tmpdir(), "ttr-ui")] = process.argv;
const PAGES = ["", "lb/league", "lb/40l", "lb/zenith", "lb/xp", "lb/s1", "league", "map", "search", "ach", "ach/1", "vs/turtle/firestorm", "u/5han", "u/no_such_user_x"];
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkaPhfDwAEAQH/7yMK/gAAAABJRU5ErkJggg==", "base64");

(async () => {
  fs.mkdirSync(shots, { recursive: true });
  const types = { ".html": "text/html", ".json": "application/json", ".css": "text/css", ".woff2": "font/woff2" };
  const server = http.createServer((q, r) => {
    const f = path.join(dist, decodeURIComponent(q.url.split("?")[0]).replace(/\/$/, "/index.html"));
    if (!f.startsWith(dist) || !fs.existsSync(f)) return r.writeHead(404).end();
    r.writeHead(200, { "Content-Type": types[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(r);
  });
  if (!url) await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const base = url || `http://127.0.0.1:${server.address().port}/`;
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "127.0.0.1" } : undefined;
  const browser = await chromium.launch({ proxy });
  const bad = [];
  const context = async (width, height, more = {}) => {
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: width < 700, isMobile: width < 700, locale: "ko-KR", timezoneId: "Asia/Seoul", ...more });
    await c.route("https://tetr.io/**", (r) => r.fulfill({ body: PIXEL, contentType: "image/png" }));
    return c;
  };
  const open = async (c, name) => {
    const p = await c.newPage();
    p.on("pageerror", (e) => bad.push(`${name}: ${e.message}`));
    p.on("console", (m) => m.type() === "error" && !/Failed to load/.test(m.text()) && bad.push(`${name}: ${m.text()}`));
    return p;
  };

  const look = async ([w, h]) => {
    const c = await context(w, h);
    for (const route of PAGES) {
      const name = `${w} ${route || "home"}`;
      const p = await open(c, name);
      await p.goto(`${base}#/${route}`);
      await p.waitForFunction(() => document.querySelector("#main > *") && !document.querySelector(".skel, .wait"), null, { timeout: 30000 }).catch(() => bad.push(`${name}: never finished loading`));
      await p.waitForTimeout(700);
      const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (over > 0) bad.push(`${name}: ${over}px too wide`);
      await p.screenshot({ path: `${shots}/${w}_${route.replace(/\W/g, "_") || "home"}.png` });
      await p.close();
    }
  };

  const use = async () => {
    const c = await context(390, 844);
    const p = await open(c, "use");
    const check = (ok, what) => ok || bad.push(`use: ${what}`);
    // Far down a filtered list, into a player, and back to the same spot
    await p.goto(`${base}#/lb/league`);
    await p.selectOption("[data-f=country]", "KR");
    for (let i = 0; i < 6; i++) {
      await p.evaluate(() => scrollTo(0, document.body.scrollHeight));
      await p.waitForTimeout(150);
    }
    const y = await p.evaluate(() => scrollY);
    await p.evaluate(() => [...document.querySelectorAll(".row > a")].find((a) => a.getBoundingClientRect().top > 100).click());
    await p.waitForSelector(".hero");
    await p.goBack();
    await p.waitForTimeout(700);
    check(y > 2000 && Math.abs((await p.evaluate(() => scrollY)) - y) < 3, "back did not return to the same place");
    // Search, tabs, a match in the viewer
    await p.tap("[data-tab=search]");
    await p.fill("input[type=search]", "vexs");
    await p.keyboard.press("Enter");
    for (const t of ["games", "records", "ach", "info", "sum", "games"]) await p.tap(`[data-t=${t}]`);
    check(p.url().endsWith("#/u/vexsery"), "search did not open the player");
    const match = await p.$eval(".match a", (a) => a.getAttribute("href"));
    // Map: the axis is clear of a tab bar pushed up by a phone's own bar, and hidden ranks are there
    await p.goto(`${base}#/map?u=5han`);
    await p.waitForSelector(".map-card:not([hidden])");
    check(/≈/.test(await p.textContent(".map-card small")), "a hidden rank is missing from the map");
    check((await p.locator(".map-nums b").allTextContents()).length === 2, "the picked player's two values are missing");
    await p.tap("[data-v='2']");
    check(/DS\/S/.test(await p.textContent(".map-nums")), "the values do not follow the view");
    const clear = await p.evaluate(() => document.querySelector(".tabbar").getBoundingClientRect().top - document.querySelector(".map-card").getBoundingClientRect().bottom);
    check(clear > 20, "the card covers the axis numbers");
    // Map: find, pinch, tap
    await p.goto(`${base}#/map`);
    await p.fill(".map-find input", "turtle");
    await p.keyboard.press("Enter");
    await p.waitForTimeout(1300);
    const cdp = await c.newCDPSession(p);
    const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
    // The found player sits in the middle of the free area; pinching around that spot keeps them there
    const [mx, my] = await p.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      return [(40 + r(".map-side").left - 10) / 2, (r(".map-find").bottom + 26 + r(".tabbar").top - 34) / 2];
    });
    await touch("touchStart", [[mx - 15, my - 15], [mx + 15, my + 15]]);
    for (let i = 1; i < 8; i++) await touch("touchMove", [[mx - 15 - i * 8, my - 15 - i * 8], [mx + 15 + i * 8, my + 15 + i * 8]]);
    await touch("touchEnd", []);
    await p.touchscreen.tap(mx, my);
    await p.waitForTimeout(300);
    check((await p.textContent(".map-card")).includes("turtle"), "tapping the found player did not pick them");
    // An old link goes to the viewer, and a match plays there
    const v = await open(c, "viewer");
    await v.goto(`${base}#R:${match.split(":")[1]}`);
    await v.locator("#btnOverviewPlay:enabled").click({ timeout: 40000 }).catch(() => check(false, "old link showed no match"));
    await v.waitForFunction(() => /watch\.html/.test(location.href) && /VS/i.test(document.querySelector("#matchTitle")?.textContent || ""), null, { timeout: 40000 }).catch(() => check(false, "old link did not play"));
  };

  // Inside the Android app: a stand-in for what the app hands to the page
  const inApp = async () => {
    const c = await context(390, 844, { userAgent: "Mozilla/5.0 (Linux; Android 15) Chrome/140.0.0.0 Mobile Safari/537.36 TTRMobile/1.13" });
    await c.addInitScript(() => {
      const log = (window.log = []);
      window.TTRApp = { version: () => 1, play: () => log.push("play"), update: () => log.push("update"), saveStart: (n, m) => !!log.push(`${n} ${m}`), savePart: (b) => !!log.push(atob(b).length), saveEnd: (g) => (log.push(g), g) };
    });
    const asked = [];
    await c.route("**/live/api/**", (r) => (asked.push(r.request().url()), r.fulfill({ json: { success: false } })));
    const p = await open(c, "app");
    const check = (ok, what) => ok || bad.push(`app: ${what}`);
    await c.route("**/app/version.json", (r) => r.fulfill({ json: { code: 9, name: "9.9", notes: ["test"] } }));
    // The first of each list, each with a picture (data/ may lack them)
    await c.route("https://tetr.io/user-content/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320"><rect width="320" height="320" fill="#c55"/></svg>' }));
    await c.route("**/data/tops.json", (r) => r.fulfill({ json: { list: ["league", "40l", "blitz"].map((m) => ({ m, i: "5e9d4eec530bc13f9fdcd2c0", u: "someone", c: "KR", av: 1, v: 24000 })) } }));
    await p.goto(`${base}#/`);
    await p.waitForSelector(".play-card");
    await p.waitForSelector(".update-card:not([hidden])");
    check((await p.textContent(".update-card")).includes("9.9"), "no word of the newer app");
    await p.waitForTimeout(700);
    await p.screenshot({ path: `${shots}/app_home.png` });
    check((await p.textContent(".app-version")) === "앱 버전 1.13 · 새 버전 9.9 나옴", "does not say which version it is");
    await p.tap(".update-card .btn");
    await p.evaluate(() => onTTRUpdate("40"));
    check((await p.evaluate(() => log.shift())) === "update" && (await p.textContent(".update-card .btn")).includes("40%"), "the update button did nothing");
    await p.tap(".play-card");
    await p.tap(".tabbar button");
    check((await p.evaluate(() => log.join())) === "play,play", "the play buttons did not reach the app");
    await c.route("**/app/version.json", (r) => r.fulfill({ json: { code: 1, name: "1.13", notes: [] } }));
    await p.reload();
    await p.waitForFunction(() => document.querySelector(".app-version")?.textContent === "앱 버전 1.13 · 최신", null, { timeout: 8000 }).catch(() => check(false, "does not say it is the newest"));
    check(!(await p.isVisible(".update-card")), "offers what it already is");
    await p.waitForSelector(".top .glow", { state: "attached" });
    await p.waitForTimeout(500);
    const tops = await p.$$eval(".top", (l) => l.map((x) => x.offsetHeight));
    check(tops.length && Math.max(...tops) < 220, `the cards of the first are ${Math.max(...tops)} high`);
    await p.screenshot({ path: `${shots}/app_home_newest.png` });
    await p.goto(`${base}#/search`);
    await p.waitForSelector(".search");
    check(!(await p.isVisible(".live")), "asks for a relay address it does not need");
    await p.goto(`${base}#/u/no_such_user_y`);
    await p.waitForTimeout(1500);
    check(asked.some((u) => u.endsWith("/live/api/users/no_such_user_y")), "did not look the player up through the app");
  };

  await Promise.all([inApp(), look([320, 568]), look([390, 844]), look([1280, 800]), use()]);
  await browser.close();
  server.close();
  console.log(bad.length ? bad.join("\n") : `ui: ${PAGES.length} pages at 3 sizes, list, search, map and viewer OK (${shots})`);
  process.exit(bad.length ? 1 : 0);
})();

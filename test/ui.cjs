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
  const context = async (width, height) => {
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: width < 700, isMobile: width < 700, locale: "ko-KR", timezoneId: "Asia/Seoul" });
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
    // Map: find, pinch, tap
    await p.goto(`${base}#/map`);
    await p.fill(".map-find input", "turtle");
    await p.keyboard.press("Enter");
    await p.waitForTimeout(1300);
    const cdp = await c.newCDPSession(p);
    const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
    await touch("touchStart", [[180, 400], [210, 430]]);
    for (let i = 1; i < 8; i++) await touch("touchMove", [[180 - i * 8, 400 - i * 8], [210 + i * 8, 430 + i * 8]]);
    await touch("touchEnd", []);
    await p.touchscreen.tap(195, 422);
    await p.waitForTimeout(300);
    check((await p.textContent(".map-card")).includes("turtle"), "tapping the found player did not pick them");
    // An old link goes to the viewer, and a match plays there
    const v = await open(c, "viewer");
    await v.goto(`${base}#R:${match.split(":")[1]}`);
    await v.waitForFunction(() => /watch\.html/.test(location.href) && /VS/i.test(document.querySelector("#matchTitle")?.textContent || ""), null, { timeout: 40000 }).catch(() => check(false, "old link did not play"));
  };

  await Promise.all([look([320, 568]), look([390, 844]), look([1280, 800]), use()]);
  await browser.close();
  server.close();
  console.log(bad.length ? bad.join("\n") : `ui: ${PAGES.length} pages at 3 sizes, list, search, map and viewer OK (${shots})`);
  process.exit(bad.length ? 1 : 0);
})();

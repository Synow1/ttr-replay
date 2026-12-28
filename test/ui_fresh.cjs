// A page kept for ten minutes, as GitHub has it, must not hide a newer one: node test/ui_fresh.cjs   (after npm run build, with dist/data)
// No routes here, for they switch the browser's cache off: nothing but this server can be reached instead.
const { chromium } = require("playwright");
const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const dist = path.join(__dirname, "../dist");
const real = JSON.parse(fs.readFileSync(path.join(dist, "build.json"))).id;
const TYPES = { ".html": "text/html; charset=utf-8", ".json": "application/json", ".js": "text/javascript", ".css": "text/css" };

(async () => {
  let [page, said] = ["build-1", "build-1"]; // what the site has, and what build.json says
  let asked = 0;
  const server = http.createServer((q, r) => {
    const f = path.join(dist, decodeURIComponent(q.url.split("?")[0]).replace(/\/$/, "/index.html"));
    if (!f.startsWith(dist) || !fs.existsSync(f)) return r.writeHead(404).end();
    r.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream", "Cache-Control": "max-age=600" });
    if (f.endsWith("index.html")) return asked++, r.end(fs.readFileSync(f, "utf8").replace(`content="${real}"`, `content="${page}"`));
    if (f.endsWith("build.json")) return r.end(JSON.stringify({ id: said }));
    fs.createReadStream(f).pipe(r);
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
  const bad = [];
  const check = (ok, what) => void (ok || bad.push(what));
  const context = await browser.newContext({ viewport: { width: 384, height: 780 }, hasTouch: true, isMobile: true, locale: "ko-KR" });
  await context.addInitScript(() => (window.TTRApp = { version: () => 24, play() {}, update() {} }));
  const open = async (route) => {
    const p = await context.newPage();
    p.on("pageerror", (e) => bad.push(e.message));
    p.loads = 0;
    p.on("load", () => p.loads++);
    await p.goto(base + route);
    return p;
  };
  const build = (p) => p.evaluate(() => document.querySelector('meta[name="build"]').content).catch(() => "");
  const until = async (f, ms = 6000) => {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 60))) if (await f()) return true;
    return false;
  };
  const pull = async (p, far, up = true) => {
    const cdp = await context.newCDPSession(p);
    const at = (type, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: 190, y }] });
    await at("touchStart", 120);
    for (let i = 1; i <= 12; i++) await at("touchMove", 120 + (far * i) / 12);
    if (up) await at("touchEnd");
    return () => at("touchEnd");
  };

  let p = await open("#/lb/league");
  await p.waitForSelector("ol.rows .row");
  await p.waitForTimeout(500);
  check(p.loads === 1 && (await build(p)) === "build-1", "an unchanged site is loaded once");
  await p.close();

  // The app is opened again right after a change
  page = said = "build-2";
  const before = asked;
  p = await open("#/lb/league");
  check(await until(async () => (await build(p)) === "build-2"), "the newer page is not shown at once");
  await p.waitForSelector("ol.rows .row");
  await p.waitForTimeout(800);
  check(p.loads <= 2 && asked - before === 2, `loaded ${p.loads} times, asked ${asked - before}`);
  check((await p.evaluate(() => location.hash)) === "#/lb/league", "another page after the change");

  // Pulled a little: nothing. Pulled far: looks at once
  await pull(p, 60);
  await p.waitForTimeout(400);
  check(!(await p.$(".pull.busy")), "a short pull renews");
  const go = await pull(p, 260, false);
  await p.waitForTimeout(250);
  await p.screenshot({ path: path.join(os.tmpdir(), "ttr-ui/ui_fresh_pull.png") });
  await go();
  check(await until(() => p.evaluate(() => /최신|받았/.test(document.querySelector(".pull span").textContent))), "a pull says nothing");
  await p.screenshot({ path: path.join(os.tmpdir(), "ttr-ui/ui_fresh_said.png") });
  await p.waitForTimeout(1600);
  check(await p.evaluate(() => getComputedStyle(document.querySelector(".pull")).opacity === "0"), "the mark stays");
  page = said = "build-3";
  await pull(p, 260);
  check(await until(async () => (await build(p)) === "build-3"), "a pull does not bring the newer page");
  await p.waitForSelector("ol.rows .row");

  // Further down a pull only scrolls, and on the map it moves the map
  await p.evaluate(() => scrollTo(0, 900));
  await p.waitForTimeout(200);
  await pull(p, 260);
  check(!(await p.$(".pull.busy")), "a pull further down renews");
  await p.evaluate(() => (location.hash = "#/map"));
  await p.waitForTimeout(1200);
  await pull(p, 260);
  check(!(await p.$(".pull.busy")), "a pull on the map renews");
  await p.close();

  // build.json may be there before the page is: no going round in circles
  said = "build-4";
  p = await open("");
  await p.waitForTimeout(2500);
  check(p.loads === 1, `loads ${p.loads} times while the page is not there yet`);
  await browser.close();
  server.close();
  console.log(bad.length ? bad.map((x) => `ui_fresh: ${x}`).join("\n") : "ui_fresh: a newer site is shown at once, pulling OK");
  process.exit(bad.length ? 1 : 0);
})();

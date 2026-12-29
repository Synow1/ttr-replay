// Opens every page in a real browser at three sizes and uses it like a phone user would.
//   node test/ui.cjs [url]     default: the local build, on a server this starts
// Needs Playwright (npm i -g playwright). What the tests share, and the players they look up, is in lab.cjs.
const PAGES = ["", "lb/league", "lb/40l", "lb/zenith", "lb/xp", "lb/s1", "league", "map", "search", "ach", "ach/1", "vs/turtle/firestorm", "u/5han", "u/no_such_user_x"];

(async () => {
  const lab = await require("./lab.cjs")("ui", process.argv[2]);
  const { base } = lab;

  const look = async (size) => {
    const { page: first, context } = await lab.open(undefined, { size });
    await first.close();
    for (const route of PAGES) {
      const name = `${size[0]} ${route || "home"}`;
      const p = await context.newPage();
      p.on("pageerror", (e) => lab.check(false, `${name}: ${e.message}`));
      p.on("console", (m) => lab.check(m.type() !== "error" || /Failed to load/.test(m.text()), `${name}: ${m.text()}`));
      await p.goto(`${base}#/${route}`);
      await p.waitForFunction(() => document.querySelector("#main > *") && !document.querySelector(".skel, .wait"), null, { timeout: 30000 }).catch(() => lab.check(false, `${name}: never finished loading`));
      await p.waitForTimeout(700);
      const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      lab.check(over <= 0, `${name}: ${over}px too wide`);
      await lab.shot(p, `${size[0]}_${route.replace(/\W/g, "_") || "home"}`);
      await p.close();
    }
  };

  // Part of a name; on the site itself everyone can be looked up, and Enter takes what is typed as it is
  const part = process.argv[2] ? "vexsery" : "vexs";
  const use = async () => {
    const { page: p, context: c } = await lab.open("lb/league", { size: [390, 844] });
    const check = (ok, what) => lab.check(ok, `use: ${what}`);
    // Far down a filtered list, into a player, and back to the same spot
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
    await p.fill("main input[type=search]", part);
    await p.keyboard.press("Enter");
    for (const t of ["games", "records", "ach", "info", "sum", "games"]) await p.tap(`[data-t=${t}]`);
    check(p.url().endsWith("#/u/vexsery"), "search did not open the player");
    const match = await p.locator(".match a").first().getAttribute("href");
    // Map: the axis is clear of a tab bar pushed up by a phone's own bar, and hidden ranks are there
    await p.goto(`${base}#/map?u=5han`);
    await p.waitForSelector(".map-card:not([hidden])");
    check(/≈/.test(await p.textContent(".map-card small")), "a hidden rank is missing from the map");
    check((await p.locator(".map-nums b").allTextContents()).length === 2, "the picked player's two values are missing");
    await p.tap("[data-v='4']");
    check(/DS\/S/.test(await p.textContent(".map-nums")), "the values do not follow the view");
    const clear = await p.evaluate(() => document.querySelector(".tabbar").getBoundingClientRect().top - document.querySelector(".map-card").getBoundingClientRect().bottom);
    check(clear > 20, "the card covers the axis numbers");
    // Map: find, pinch, tap
    await p.goto(`${base}#/map`);
    await p.waitForSelector(".map-card", { state: "hidden" }); // the page before it has gone
    await p.fill(".map-find input", "turtle");
    await p.keyboard.press("Enter");
    await p.waitForFunction(() => document.querySelector(".map-card").textContent.includes("turtle")).catch(() => check(false, "the map did not find turtle"));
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
    const tapped = await p.textContent(".map-card");
    check(tapped.includes("turtle"), `tapping the found player picked "${tapped.slice(0, 40)}"`);
    // An old link leads to the match, and it plays in the viewer
    const v = await c.newPage();
    await v.goto(`${base}#R:${match.match(/match\/([^?]+)/)[1]}`);
    await v.locator(".mt-act .primary").click({ timeout: 40000 }).catch(() => check(false, "old link showed no match"));
    await v.waitForFunction(() => /watch\.html/.test(location.href) && /VS/i.test(document.querySelector("#matchTitle")?.textContent || ""), null, { timeout: 40000 }).catch(() => check(false, "old link did not play"));
  };

  // Inside the Android app
  const inApp = async () => {
    const check = (ok, what) => lab.check(ok, `app: ${what}`);
    const newest = (code, name) => (r) => r.fulfill({ json: { code, name, notes: ["test"] } });
    const { page: p, context: c, app } = await lab.open("", {
      size: [390, 844],
      app: true,
      before: async (c) => {
        await c.route("**/app/version.json", newest(99, "9.9"));
        // The first of each list, each with a picture (data/ may lack them)
        await c.route("**/data/tops.json", (r) => r.fulfill({ json: { list: ["league", "40l", "blitz"].map((m) => ({ m, i: "5e9d4eec530bc13f9fdcd2c0", u: "someone", c: "KR", av: 1, v: 24000 })) } }));
      }
    });
    await p.waitForSelector(".play-card");
    await p.waitForSelector(".update-card:not([hidden])");
    check((await p.textContent(".update-card")).includes("9.9"), "no word of the newer app");
    await p.waitForTimeout(700);
    await lab.shot(p, "app_home");
    check((await p.textContent(".app-version")) === "앱 버전 1.13 · 새 버전 9.9 나옴", "does not say which version it is");
    await p.tap(".update-card .btn");
    await p.evaluate(() => onTTRUpdate("40"));
    check((await app.log()).join() === "update" && (await p.textContent(".update-card .btn")).includes("40%"), "the update button did nothing");
    await p.evaluate(() => onTTRUpdate("bad", "net"));
    check((await p.textContent(".update-card .btn")).startsWith("인터넷이 끊겼어요"), "does not say why the update failed");
    await p.tap(".play-card");
    await p.tap(".tabbar button");
    check((await app.log()).join() === "update,play,play", "the play buttons did not reach the app");
    await c.route("**/app/version.json", newest(14, "1.13"));
    await p.reload();
    // A version that comes out while the app is open is found without starting it again: by hand and on coming back to it
    await p.waitForFunction(() => /최신/.test(document.querySelector(".app-version")?.textContent), null, { timeout: 8000 });
    await c.route("**/app/version.json", newest(98, "9.8"));
    await p.tap(".app-version");
    await p.waitForFunction(() => /9\.8/.test(document.querySelector(".update-card:not([hidden])")?.textContent), null, { timeout: 5000 }).catch(() => check(false, "pressing the version finds nothing"));
    await p.evaluate(() => document.querySelector(".update-card .btn").click());
    await p.evaluate(() => onTTRUpdate("40"));
    await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await p.waitForTimeout(700);
    check((await p.textContent(".update-card .btn")).includes("40%"), "coming back draws over a running update");
    await c.route("**/app/version.json", newest(99, "9.9"));
    await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await p.waitForFunction(() => /9\.9/.test(document.querySelector(".update-card")?.textContent), null, { timeout: 5000 }).catch(() => check(false, "coming back finds nothing"));
    await c.route("**/app/version.json", newest(14, "1.13"));
    await p.reload();
    await p.waitForFunction(() => document.querySelector(".app-version")?.textContent === "앱 버전 1.13 · 최신 · 눌러서 확인", null, { timeout: 8000 }).catch(() => check(false, "does not say it is the newest"));
    check(!(await p.isVisible(".update-card")), "offers what it already is");
    await p.waitForSelector(".top .glow", { state: "attached" });
    await p.waitForTimeout(500);
    const tops = await p.$$eval(".top", (l) => l.map((x) => x.offsetHeight));
    check(tops.length && Math.max(...tops) < 220, `the cards of the first are ${Math.max(...tops)} high`);
    await lab.shot(p, "app_home_newest");
    await p.goto(`${base}#/search`);
    await p.waitForSelector(".search");
    check(!(await p.isVisible(".live")), "asks for a relay address it does not need");
    await p.goto(`${base}#/u/no_such_user_y`);
    await p.waitForFunction(() => /못 찾았어요/.test(document.querySelector("#main").textContent), null, { timeout: 8000 }).catch(() => check(false, "does not say that there is no such player"));
    check(app.calls.includes("users/no_such_user_y"), "did not look the player up through the app");
    // Someone on no list. The app lets one request through every second: what is there is shown before the rest,
    // and all of it at once the next time. The picture then also stands in the lists.
    app.calls.length = 0;
    const page = async (how) => {
      const t0 = Date.now();
      await how();
      const at = {};
      for (const [k, sel] of [["name", ".hero .tags"], ["numbers", ".modes"]]) at[k] = (await p.waitForSelector(sel), Date.now() - t0);
      return at;
    };
    await p.evaluate(() => {
      window.moves = [];
      addEventListener("animationstart", (e) => e.animationName !== "sheen" && e.target.closest?.(".tab-body") && window.moves.push(performance.now()), true);
    });
    const first = await page(() => p.goto(`${base}#/u/newcomer`));
    check(first.name < 2000 && first.numbers < 3200, `a new player took ${JSON.stringify(first)} ms`);
    check(/배치 경기\s*6\/10/.test(await p.textContent(".tab-body")), "placement games are not shown");
    await lab.shot(p, "app_newcomer");
    await p.tap("[data-t=games]");
    check(await p.isVisible(".tab-body .skel"), "says there are no matches while they are on their way");
    await p.waitForSelector(".matches li");
    await p.waitForTimeout(4500); // the rest, so that it is kept
    check(app.calls.length === 6, `asked ${app.calls.length} times for one player`);
    const moves = await p.evaluate(() => window.moves.filter((t, i, l) => !i || t - l[i - 1] > 100).length);
    check(moves > 0 && moves <= 2, `the profile moved ${moves} times: only opening it and choosing a tab should`);
    await p.goto(`${base}#/search`);
    await p.waitForSelector('.found a[href="#/u/newcomer"] img');
    check(/avatars\/5e9d4eec530bc13f9fdcd2c1\.jpg\?rv=7/.test(await p.getAttribute('.found a[href="#/u/newcomer"] img', "src")) && /배치 6\/10/.test(await p.textContent(".found")), "the player looked up has no picture in the list");
    await lab.shot(p, "app_recent");
    // Seen before this was kept: looked up from the list itself
    await p.evaluate(() => localStorage.removeItem("ttr_ch_met"));
    await p.reload();
    await p.waitForSelector('.found a[href="#/u/newcomer"] img', { timeout: 6000 }).catch(() => check(false, "the list does not look up who it does not know"));
    await p.goto("about:blank");
    const again = await page(() => p.goto(`${base}#/u/newcomer`));
    check(again.numbers < 1500, `a player seen before took ${JSON.stringify(again)} ms`);
    // Ten minutes on, with more games played: the old numbers at once, then the new ones
    await c.addInitScript(() => { const now = Date.now; Date.now = () => now() + 600000; });
    Object.assign(app.answers["users/5e9d4eec530bc13f9fdcd2c1/summaries"].league, { gamesplayed: 8 });
    await p.goto("about:blank");
    const later = await page(() => p.goto(`${base}#/u/newcomer`));
    check(later.numbers < 1500 && /배치 경기\s*6\/10/.test(await p.textContent(".tab-body")), `a player seen a while ago took ${JSON.stringify(later)} ms`);
    await p.waitForFunction(() => /배치 경기\s*8\/10/.test(document.querySelector(".tab-body").textContent), null, { timeout: 4000 }).catch(() => check(false, "the old numbers stayed"));
  };

  // On a slow line Enter comes before the list of players: it must not be lost
  const slow = async () => {
    const { page: p } = await lab.open("search", { before: (c) => c.route(/data\/(ladder|index)\.json/, async (r) => (await new Promise((ok) => setTimeout(ok, 2500)), r.continue())) });
    await p.fill("main input[type=search]", part);
    await p.keyboard.press("Enter");
    await p.waitForURL(/#\/u\/vexsery$/, { timeout: 15000 }).catch(() => lab.check(false, `slow: Enter while loading led to ${p.url()}`));
    await p.goto("about:blank");
    await p.goto(`${base}#/map`);
    await p.fill(".map-find input", "turtle");
    await p.keyboard.press("Enter");
    await p.waitForFunction(() => document.querySelector(".map-card")?.textContent.includes("turtle"), null, { timeout: 15000 }).catch(() => lab.check(false, `slow: Enter on the loading map led to ${p.url()}`));
  };

  await Promise.all([inApp(), slow(), look([320, 568]), look([390, 844]), look([1280, 800]), use()]);
  await lab.done(`${PAGES.length} pages at 3 sizes, list, search, map and viewer`);
})();

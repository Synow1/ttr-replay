// Coming back to a page as it was left, renewing what has become old, and saying so when something does not come.
const { PC } = require("./lab.cjs");
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

(async () => {
  const lab = await require("./lab.cjs")("ui_back", process.argv[2]);
  const { base, check } = lab;
  const y = (p) => p.evaluate(() => Math.round(scrollY));
  const until = (p, f, what, arg, timeout = 8000) => p.waitForFunction(f, arg, { timeout }).catch(() => check(false, what));
  const has = (p, text, what, timeout) => until(p, (t) => document.querySelector("#main").textContent.includes(t), what, text, timeout);
  /** The app was behind another one for a while. */
  const away = (p, minutes) =>
    p.evaluate((ms) => {
      const now = Date.now;
      Date.now = () => now() + ms;
      document.dispatchEvent(new Event("visibilitychange"));
    }, minutes * 60000);

  // The viewer is another document. What the page looked like is still there afterwards
  const viewer = async () => {
    const { page: p } = await lab.open("u/turtle");
    await p.tap("[data-t=games]");
    await p.waitForSelector(".matches a");
    await p.evaluate(() => scrollTo(0, 900));
    await wait(200);
    await p.evaluate(() => [...document.querySelectorAll(".matches a")].find((a) => a.getBoundingClientRect().top > 100).click());
    await p.waitForURL(/watch\.html/);
    await p.goBack();
    await until(p, () => Math.abs(scrollY - 900) < 3, "a match and back: another place");
    check((await p.textContent(".tabs .on")) === "경기", "a match and back: another tab");
    // Deep in a filtered list
    await p.goto(`${base}#/lb/40l`);
    await p.tap("[data-k='1']");
    await p.goto(`${base}#/lb/league`);
    await p.selectOption("[data-f=country]", "KR");
    for (let i = 0; i < 12; i++) {
      await p.evaluate(() => scrollTo(0, document.body.scrollHeight - 1000));
      await wait(150);
    }
    const deep = await y(p);
    await p.goto(`${base}watch.html`);
    await p.goBack();
    await until(p, (y) => Math.abs(scrollY - y) < 3, "a list and back: another place", deep);
    check(deep > 8000 && (await p.inputValue("[data-f=country]")) === "KR", "a list and back: the country is gone");
    await p.goBack();
    check((await p.textContent(".seg .on")) === "한국", "two back: the region is gone");
    // An address with a filter wins over what was chosen before
    await p.goto(`${base}#/lb/league?rank=x%2B`);
    await until(p, () => document.querySelector("[data-f=rank]")?.value === "x+" && !document.querySelector("[data-f=country]").value, "the rank in the address was not used");
  };

  const tabs = async () => {
    const { page: p } = await lab.open("");
    await p.waitForSelector(".tiles");
    const length = await p.evaluate(() => history.length);
    const at = () => p.evaluate(() => location.hash);
    await p.tap("[data-tab=lb]");
    await p.waitForSelector(".rows .row");
    await p.evaluate(() => scrollTo(0, 2500));
    await wait(200);
    await p.tap("[data-tab=lb]");
    await until(p, () => scrollY === 0, "the open tab does not go to the top");
    await p.tap("[data-tab=search]");
    await p.waitForSelector(".search input");
    await p.tap("[data-tab=ach]");
    await p.waitForSelector(".ach");
    check((await p.evaluate(() => history.length)) === length + 1, "every tab looked at takes another step back");
    await p.tap("[data-tab=home]");
    await p.waitForSelector(".tiles");
    check((await at()) === "#/" && (await p.evaluate(() => history.state.n)) === 1, "the home tab opens a second home");
    // From a page further in, a tab is a step of its own, and back leads to the exact place, twice as well
    await p.tap("[data-tab=lb]");
    await p.waitForSelector(".rows .row");
    await p.evaluate(() => scrollTo(0, 2500));
    await wait(700);
    await p.evaluate(() => [...document.querySelectorAll(".row > a")].find((a) => a.getBoundingClientRect().top > 100).click());
    await p.waitForSelector(".tabs, .card");
    await wait(700);
    await p.tap("[data-tab=home]");
    await p.waitForSelector(".tiles");
    await p.goBack();
    await p.waitForSelector(".hero");
    await p.goBack();
    await until(p, () => scrollY === 2500, "home and twice back: another place");
    // A tap right after the page has changed counts, with a finger and with a mouse
    for (const ms of [60, 200, 350]) {
      await p.goto(`${base}#/ach`);
      await p.waitForSelector(".ach");
      await wait(700);
      await p.tap("[data-tab=lb]");
      await wait(ms);
      await p.tap("[data-tab=search]");
      await until(p, () => location.hash === "#/search", `a tap ${ms} ms after another was lost`, null, 1500);
    }
    const { page: pc } = await lab.open("ach", { size: PC });
    await pc.waitForSelector(".ach");
    for (const ms of [100, 300]) {
      await pc.click("[data-tab=lb]");
      await wait(ms);
      const box = await pc.locator("[data-tab=ach]").boundingBox();
      await pc.mouse.click(box.x + 20, box.y + 20);
      await until(pc, () => location.hash === "#/ach", `a click ${ms} ms after another was lost`, null, 1500);
      await wait(700);
    }
  };

  // Playing a match in the app and coming back; and an app that stayed open while the site was published anew
  const renew = async () => {
    const { page: p, app } = await lab.open("u/newcomer", { app: true });
    await has(p, "새로 받기", "does not say that a profile can be renewed", 12000);
    check(app.calls.length === 6, `${app.calls.length} requests for a profile`);
    await p.tap(".renew");
    await has(p, "방금 받은 기록이에요", "asks again for what was just fetched");
    app.answers["users/5e9d4eec530bc13f9fdcd2c1/summaries"].league.gamesplayed = 7;
    await away(p, 1);
    await wait(300);
    check(app.calls.length === 6, "asks again within two minutes");
    await away(p, 5);
    await has(p, "새로 받는 중", "does not say that it is renewing");
    check(!(await p.isVisible(".skel")), "takes the old profile away while renewing");
    await has(p, "배치 7/10", "the match just played is not there");
    await has(p, "새로 받기", "the renewing never ended", 12000);
    // Left half loaded, and back
    await p.goto(`${base}#/u/veteran`);
    await until(p, () => document.querySelector("h1")?.textContent === "veteran" && document.querySelector(".modes"), "no numbers");
    await wait(500);
    const modes = () => p.evaluate(() => document.querySelector(".modes").getBoundingClientRect().top + scrollY);
    const before = await modes();
    await p.evaluate(() => (location.hash = "#/ach"));
    await p.waitForSelector(".ach");
    await wait(2500);
    await p.goBack();
    await p.waitForSelector(".modes");
    check(!(await p.isVisible(".flow .chart")), "too fast to be left half loaded");
    await p.waitForSelector(".flow .chart", { timeout: 12000 }).catch(() => check(false, "a profile left half loaded stays so"));
    check(Math.abs((await modes()) - before) < 8, `the graph moves what is below it by ${(await modes()) - before}px`);
    await lab.shot(p, "veteran");
    // A player who was collected: the file at once, then live
    app.calls.length = 0;
    await p.goto(`${base}#/u/turtle`);
    await p.waitForSelector(".modes");
    await until(p, () => /기준/.test(document.querySelector(".end-note").textContent), "no time under the profile");
    await wait(300);
    check(app.calls[0] === "users/turtle", "a collected player is not looked up");
    await has(p, "새로 받기", "a collected player who cannot be looked up stays busy", 12000);
  };

  const published = async () => {
    let at = "2026-12-24T00:00Z";
    const asked = [];
    const { page: p, context } = await lab.open("lb/league", {
      before: async (c) => {
        await c.route(/data\/(home|ladder|tops)\.json/, async (r) => {
          const name = /(\w+)\.json/.exec(r.request().url())[1];
          asked.push(name);
          const json = await (await r.fetch()).json();
          if (name === "home") return r.fulfill({ json: { ...json, at, ladder: at } });
          return r.fulfill({ json: { ...json, at } });
        });
      }
    });
    const date = async (text, what) => until(p, (t) => document.querySelector(".board .bar, .end-note")?.textContent.includes(t), what, text);
    await date("12/24 09:00", "the list has no time");
    const kept = async (at) => {
      for (let i = 0; i < 80; i++, await wait(100))
        if ((await p.evaluate(async () => (await (await (await caches.open("ttr-data-2")).match("data/ladder.json"))?.json())?.at)) === at) return wait(300);
      check(false, `the ladder of ${at} was not kept`);
    };
    await kept(at);
    // The next visit has the list at once, however long the network takes
    await context.route("**/data/ladder.json", async (r) => (await wait(4000), r.fallback()));
    at = "2026-12-25T00:00Z";
    asked.length = 0;
    const t0 = Date.now();
    await p.reload();
    await p.waitForSelector(".rows .row");
    check(Date.now() - t0 < 2500, `the list kept on the device took ${Date.now() - t0} ms`);
    await kept(at);
    await context.unroute("**/data/ladder.json");
    await p.goto(`${base}#/lb/xp`);
    await p.waitForSelector(".rows .row");
    await p.goto(`${base}#/lb/league?c=KR`);
    await date("12/25 09:00", "the newer ladder is not shown on the next page");
    // Half an hour on: only the small file that says whether anything has changed, until something has
    asked.length = 0;
    await away(p, 20);
    await away(p, 20);
    await wait(500);
    check(asked.join() === "home", `back after 40 minutes with nothing new: ${asked}`);
    at = "2026-12-26T00:00Z";
    await p.evaluate(() => (location.hash = "#/"));
    await date("12/25 09:00", "home has no time");
    await away(p, 40);
    await date("12/26 09:00", "home stays as it was when the app was opened");
  };

  // What the pages say without a connection
  const broken = async () => {
    const { page: p, app, context } = await lab.open("u/newcomer", { app: true, quiet: true, before: (c) => c.route("**/data/a/1.json", (r) => r.abort()) });
    app.fail = /recent/;
    await p.waitForSelector(".modes");
    await p.tap("[data-t=games]");
    await p.waitForSelector(".lost .btn", { timeout: 12000 });
    check(!(await p.textContent(".tab-body")).includes("경기가 없어요"), "says there are no matches when they could not be fetched");
    await lab.shot(p, "lost_part");
    await has(p, "새로 받지 못했어요", "does not say that something is missing", 12000);
    app.fail = null;
    await p.tap(".lost .btn");
    await p.waitForSelector(".matches li", { timeout: 9000 }).catch(() => check(false, "trying again did not bring the matches"));
    // Nobody can say whether this one exists
    app.fail = /./;
    await p.goto(`${base}#/u/nobody_knows`);
    await p.waitForSelector(".lost .btn");
    check(!(await p.textContent("#main")).includes("못 찾았어요"), "blames the nickname for a lost connection");
    await lab.shot(p, "lost");
    await p.goto(`${base}#/vs/veteran/turtle`);
    await has(p, "veteran: 지금은 불러오지 못했어요", "the comparison blames the player for a lost connection");
    await p.goBack();
    app.fail = null;
    await away(p, 1);
    await has(p, "이런 유저를 못 찾았어요", "does not try again when the app comes back");
    await p.goto(`${base}#/ach/1`);
    await has(p, "순위를 불러오지 못했어요", "says that an achievement has no ranking when it could not be fetched");
    await context.unroute("**/data/a/1.json");
    await p.evaluate(() => dispatchEvent(new Event("online")));
    await p.waitForSelector(".rows .row", { timeout: 5000 }).catch(() => check(false, "does not try again when the line is back"));
    // Very slow, and no ladder at all
    await context.route("**/data/ach.json", () => {});
    await p.evaluate(() => caches.delete("ttr-data-2"));
    await context.route("**/data/ladder.json", (r) => r.abort());
    await p.goto("about:blank");
    await p.goto(`${base}#/u/veteran`);
    await p.waitForSelector(".modes", { timeout: 6000 }).catch(() => check(false, "a profile waits for the ladder"));
    await p.goto(`${base}#/ach`);
    await has(p, "연결이 느려요", "a slow page says nothing");
  };

  await Promise.all([viewer(), tabs(), renew(), published(), broken()].map((x) => x.catch((e) => check(false, e.message.split("\n").slice(0, 3).join(" ") + (e.stack.match(/ui_back\.cjs:\d+/) || [""])[0]))));
  await lab.done("back to the same place, tabs, renewing, no connection");
})();

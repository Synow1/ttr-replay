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

  /** Back from the viewer, and on to another page before this one is at its place again. */
  const half = async () => {
    const { page: p } = await lab.open("u/veteran", { app: true });
    await p.waitForSelector(".flow .chart", { timeout: 12000 });
    await has(p, "새로 받기", "the profile never ended", 12000);
    await p.evaluate(() => scrollTo(0, 700));
    await wait(200);
    // Nothing of it is on the device any more, so it comes in pieces again
    await p.evaluate(() => new Promise((ok) => (indexedDB.deleteDatabase("ttr_viewer_sounds").onsuccess = ok)));
    await p.goto(`${base}watch.html`);
    await p.evaluate(() => new Promise((ok) => (indexedDB.deleteDatabase("ttr_viewer_sounds").onsuccess = ok)));
    await p.goBack({ waitUntil: "commit" });
    await p.waitForSelector("[data-t=games]");
    await p.tap("[data-tab=ach]");
    await p.waitForSelector(".ach");
    await p.goBack();
    await until(p, () => Math.abs(scrollY - 700) < 3, "left before it was back at its place: another place", null, 14000);
  };

  // The viewer is another document. What the page looked like is still there afterwards
  const viewer = async () => {
    const { page: p } = await lab.open("u/turtle");
    await p.tap("[data-t=games]");
    await p.waitForSelector(".matches a");
    await p.evaluate(() => scrollTo(0, 900));
    await wait(200);
    await p.evaluate(() => [...document.querySelectorAll(".matches a")].find((a) => a.getBoundingClientRect().top > 100).click());
    // The match has a page of its own; its replay is another document
    await p.waitForSelector(".mt-top");
    check(/^#\/match\//.test(await p.evaluate(() => location.hash)), "a match does not open on its page");
    await p.evaluate(() => document.querySelector(".mt-act .primary").click());
    await p.waitForURL(/watch\.html\?play=0/);
    await p.goBack();
    await p.waitForSelector(".mt-top");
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
    await until(p, () => /배치 경기\s*7\/10/.test(document.querySelector("#main").textContent), "the match just played is not there");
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
    const hours = (n) => new Date(Date.now() + n * 3600000).toISOString().slice(0, 16) + "Z";
    /** As the pages write it. */
    const said = (at) => {
      const d = new Date(Date.parse(at.replace("Z", ":00Z")) + 9 * 3600000).toISOString();
      return `${+d.slice(5, 7)}/${+d.slice(8, 10)} ${d.slice(11, 16)}`;
    };
    let at = hours(-30);
    let tr = 24001; // of the first, who has a star
    let first;
    const asked = [];
    const { page: p, context } = await lab.open("lb/league", {
      before: async (c) => {
        await c.route(/data\/(home|ladder|tops)\.json/, async (r) => {
          const name = /(\w+)\.json/.exec(r.request().url())[1];
          asked.push(name);
          const json = await (await r.fetch()).json();
          if (name === "ladder") (json.tr[0] = tr), (first = json.u.split(" ")[0]);
          if (name === "home") return r.fulfill({ json: { ...json, at, ladder: at } });
          return r.fulfill({ json: { ...json, at } });
        });
      }
    });
    const date = async (text, what) => until(p, (t) => document.querySelector(".board .info, .end-note")?.textContent.includes(t), what, text);
    await date(said(at), "the list has no time");
    const kept = async (at) => {
      for (let i = 0; i < 80; i++, await wait(100))
        if ((await p.evaluate(async () => (await (await (await caches.open("ttr-data-2")).match("data/ladder.json"))?.json())?.at)) === at) return wait(300);
      check(false, `the ladder of ${at} was not kept`);
    };
    await kept(at);
    // The next visit has the list at once, however long the network takes
    await context.route("**/data/ladder.json", async (r) => (await wait(4000), r.fallback()));
    at = hours(-20);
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
    await date(said(at), "the newer ladder is not shown on the next page");
    // Half an hour on: only the small file that says whether anything has changed, until something has
    asked.length = 0;
    await away(p, 20);
    await away(p, 20);
    await wait(500);
    check(asked.join() === "home", `back after 40 minutes with nothing new: ${asked}`);
    await p.evaluate((u) => localStorage.setItem("ttr_ch_stars", JSON.stringify([u])), first);
    await p.evaluate(() => (location.hash = "#/"));
    await date(said(at), "home has no time");
    await has(p, "24,001", "no favourite at home");
    await p.evaluate(() => (location.hash = "#/lb/league?c="));
    await date(said(at), "the list has no time");
    // The new ladder takes a while. The list at its top gets it, and so does home when it is gone back to
    await context.route("**/data/ladder.json", async (r) => (await wait(1500), r.fallback()));
    [at, tr] = [hours(-10), 24002];
    await away(p, 40);
    await date(said(at), "the list on screen stays as it was when the app was opened");
    await has(p, "24,002", "a new date over the old list");
    await p.goBack();
    await has(p, "24,002", "the favourite at home stays as it was");
    await date(said(at), "home stays as it was when the app was opened");
    // Home itself on screen
    [at, tr] = [hours(-1), 24003];
    await away(p, 40);
    await date(said(at), "home on screen stays as it was");
    await has(p, "24,003", "the favourite on screen stays as it was");
  };

  // In a browser the ladder is all there is of most players
  const listed = async () => {
    const [DAY, now] = [86400000, Date.now()];
    let [age, tr] = [1, 17001];
    let name;
    const { page: p, context } = await lab.open(undefined, {
      before: async (c) => {
        const at = () => new Date(now - age * DAY).toISOString().slice(0, 16) + "Z";
        await c.route("**/data/home.json", async (r) => r.fulfill({ json: { ...(await (await r.fetch()).json()), at: at(), ladder: at() } }));
        await c.route("**/data/ladder.json", async (r) => {
          const json = await (await r.fetch()).json();
          json.tr[4999] = tr;
          name = json.u.split(" ")[4999];
          await r.fulfill({ json: { ...json, at: at() } });
        });
      }
    });
    await p.goto(`${base}#/lb/league`);
    await p.waitForSelector(".rows .row");
    await p.goto(`${base}#/u/${name}`);
    await has(p, "17,001", "no TR from the ladder");
    [age, tr] = [0, 17002];
    await p.reload();
    await has(p, "17,002", "a player who was not collected keeps yesterday's numbers");
    // Last seen long ago: not even at first
    [age, tr] = [9, 17003];
    await p.evaluate(() => caches.delete("ttr-data-2"));
    await p.reload();
    await has(p, "17,003", "no TR from the ladder");
    [age, tr] = [0, 17004];
    await context.route("**/data/ladder.json", async (r) => (await wait(1000), r.fallback()));
    await p.reload();
    await p.waitForSelector(".tr");
    check((await p.textContent(".tr")) === "17,004", "shows numbers of nine days ago first");
    // Without a connection they are better than nothing
    await p.evaluate(async () => {
      const store = await caches.open("ttr-data-2");
      const d = await (await store.match("data/ladder.json")).json();
      await store.put("data/ladder.json", new Response(JSON.stringify({ ...d, at: "2026-01-01T00:00Z" })));
    });
    await context.route("**/data/ladder.json", (r) => r.abort());
    await p.reload();
    await has(p, "17,004", "without a connection the kept ladder is not used");
  };

  // A star given on the player's page is there wherever that page was opened from
  const starred = async () => {
    const { page: p } = await lab.open("", { app: true });
    await p.waitForSelector(".tiles");
    await p.tap("[data-tab=search]");
    await p.waitForSelector(".search input");
    await p.evaluate(() => (location.hash = "#/u/turtle"));
    await p.tap(".star");
    await p.goBack();
    await until(p, () => document.querySelector(".found .head")?.textContent === "즐겨찾기", "a new star is not in the search");
    await p.tap("[data-tab=home]");
    await until(p, () => document.querySelector(".starred a")?.getAttribute("href") === "#/u/turtle", "a new star is not at home");
    await p.goto(`${base}#/lb/league`);
    const first = await p.getAttribute(".board .row > a", "href");
    await p.evaluate((to) => (location.hash = to), first);
    await p.waitForSelector(".star:not(.on)");
    await p.tap(".star");
    await p.goBack();
    await until(p, () => document.querySelector(".row .fav"), "a new star is not in the list");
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
    check((await p.locator("p[role=status]").boundingBox()).y < 200, "that it is slow is said below the screen");
    // Home does without the ladder
    await p.evaluate(() => localStorage.setItem("ttr_ch_stars", '["turtle"]'));
    await p.goto(`${base}#/`);
    await p.waitForSelector(".starred .lost .btn");
    check(await p.isVisible(".play-card"), "home goes away when the ladder does not come");
    await lab.shot(p, "home_lost");
    await context.unroute("**/data/ladder.json");
    await p.tap(".starred .btn");
    await p.waitForSelector(".starred .row", { timeout: 5000 }).catch(() => check(false, "trying again did not bring the favourites"));
  };

  await Promise.all([viewer(), half(), tabs(), renew(), published(), listed(), starred(), broken()].map((x) => x.catch((e) => check(false, e.message.split("\n").slice(0, 3).join(" ") + (e.stack.match(/ui_back\.cjs:\d+/) || [""])[0]))));
  await lab.done("back to the same place, tabs, renewing, no connection");
})();

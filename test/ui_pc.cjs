// On a computer: node test/ui_pc.cjs   (after npm run build, with dist/data)
const kept = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "../archive/index.json"))).replays.find((r) => r.m === "league");
(async () => {
  const lab = await require("./lab.cjs")("ui_pc");
  const { check } = lab;
  const seen = (c) => c.addInitScript(() => (localStorage.ttr_ch_stars ??= '["icly","turtle"]'));

  const menu = async () => {
    const { page: p } = await lab.open("lb/league", { size: [1440, 900], before: seen });
    await p.waitForSelector(".cells .c");
    check((await p.locator(".tabbar > a:visible").count()) === 8, "menu: another number of entries");
    check((await p.locator(".side-fav a").allInnerTexts()).length === 2, "menu: no favourites");
    // A column sorts, and pressed again the other way round
    const column = (n) => p.locator(`ol.rows .row`).evaluateAll((l, n) => l.slice(0, 20).map((r) => parseFloat(r.querySelectorAll(".c")[n].textContent)), n);
    await p.click(".heads-row [data-s=p]");
    const down = await column(2);
    check(down.every((v, i) => !i || v <= down[i - 1]), `table: not sorted by PPS: ${down}`);
    await p.click(".heads-row [data-s=p]");
    const up = await column(2);
    check(up.every((v, i) => !i || v >= up[i - 1]) && up[0] < down[0], "table: does not turn round");
    // Names and numbers stand under one another
    const edges = await p.evaluate(() => [".heads-row", "ol.rows .row"].map((s) => [...document.querySelector(s).querySelectorAll(".val, .c")].map((x) => Math.round(x.getBoundingClientRect().right))));
    check(edges[0].join() === edges[1].join(), `table: names beside the columns: ${edges.join(" | ")}`);
    // Searching from anywhere, by keyboard
    await p.keyboard.press("/");
    await p.keyboard.type("turt");
    await p.waitForSelector(".side-found a.at");
    await p.keyboard.press("ArrowDown");
    const second = await p.locator(".side-found a").nth(1).getAttribute("href");
    await p.keyboard.press("Enter");
    await p.waitForFunction((h) => location.hash === h, second, { timeout: 4000 }).catch(() => check(false, "search: Enter leads elsewhere"));
    check(!(await p.isVisible(".side-found")), "search: the list stays open");
    // A star shows at the side at once
    await p.waitForSelector(".hero .star");
    await p.click(".hero .star");
    await p.waitForFunction(() => document.querySelectorAll(".side-fav a").length === 3, null, { timeout: 4000 }).catch(() => check(false, "a new favourite is not at the side"));
    // A narrow window gets the page of a phone, with its bar and nothing else in it
    await p.goto(`${lab.base}#/lb/league`);
    await p.waitForSelector(".cells .c");
    await p.waitForTimeout(500); // the change of pages is over: nobody drags a window during it
    await p.setViewportSize({ width: 700, height: 900 });
    await p.waitForFunction(() => !document.querySelector(".cells") && document.querySelector("ol.rows .row"), null, { timeout: 4000 }).catch(() => check(false, "a narrow window keeps the table"));
    check((await p.locator(".tabbar > :visible").count()) === 5, "phone: something else in the bar");
  };

  // Nothing wider than the window, nothing below the menu
  const widths = async () => {
    for (const w of [1000, 1300, 1920]) {
      const { page: p, context } = await lab.open("", { size: [w, 800], before: seen });
      for (const r of ["", "lb/league", "lb/40l", "lb/zenith", "lb/xp", "lb/s1", "u/turtle", "vs/turtle/icly", "league", "ach", "search"]) {
        await p.goto(`${lab.base}#/${r}`);
        await p.waitForSelector("#main .skel", { state: "detached", timeout: 15000 }).catch(() => {});
        await p.waitForTimeout(250);
        const [wide, left] = await p.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.querySelector("#main").getBoundingClientRect().left - document.querySelector(".tabbar").getBoundingClientRect().right]);
        check(wide <= 0 && left >= 0, `${w} ${r || "home"}: ${wide} wider, ${left} from the menu`);
        if (w === 1300) await lab.shot(p, (r || "home").replace(/\W/g, "_"));
      }
      await context.close();
    }
  };

  // Matches are a table: the names of the columns and both players' numbers end at the same places
  const matches = async () => {
    for (const w of [1000, 1440, 1920]) {
      const { page: p, context } = await lab.open("u/veteran", { size: [w, 900], app: true });
      await p.click("[data-t=games]");
      await p.waitForSelector(".pair a .duo");
      const ends = await p.evaluate(() => {
        const right = (l) => l.map((x) => Math.round(x.getBoundingClientRect().right)).join();
        const row = document.querySelector(".pair a:has(.duo)");
        const [a, b] = row.querySelectorAll(".side");
        const n = [...row.querySelectorAll(".duo b")];
        const part = (s, d) => right([...[...s.children].slice(2), ...d]);
        return [right([...document.querySelectorAll(".pair-heads .who b")].slice(2)), part(a, n.slice(0, 4)), part(b, n.slice(4))];
      });
      check(new Set(ends).size === 1, `matches ${w}: ${ends.join(" | ")}`);
      // Places within the hundred: as they were at the match, or today's where that was not noted (the first of the ladder)
      await p.waitForFunction(() => !document.querySelector(".pair [data-no]"));
      const no = await p.locator(".pair .no:not(:empty)").allInnerTexts();
      check(no.join() === "#42,#100,#1", `matches: places ${no}`);
      await context.close();
    }
  };

  // A replay opens in TETR.IO Desktop, with Ctrl on the site
  const desktop = async () => {
    const { page: p, context } = await lab.open("lb/blitz", { size: [1440, 900], before: (c) => c.route("https://tetr.io/", (r) => r.fulfill({ contentType: "text/html", body: "tetr" })) });
    const a = p.locator('ol.rows a.play[href^="tetrio:///R:"]').first();
    await a.waitFor();
    const id = (await a.getAttribute("href")).slice(12);
    const [tab] = await Promise.all([context.waitForEvent("page", { timeout: 5000 }), a.click({ modifiers: ["Control"] })]);
    await tab.waitForURL(/tetr\.io/);
    check(tab.url() === `https://tetr.io/#R:${id}`, `desktop: Ctrl leads to ${tab.url()}`);
  };
  // Windows has no flags of its own: there, and only there, they come as pictures
  const flags = async () => {
    const letters = (c) => c.addInitScript(() => {
      const draw = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (t, ...at) {
        draw.call(this, t === "🇰🇷" ? "KR" : t, ...at);
      };
    });
    for (const [what, before, want] of [["Windows", letters, "loaded"], ["elsewhere", undefined, ""]])
      for (const page of ["#/lb/league", `watch.html?play=0#R:${kept.id}`]) {
        const { page: p, context } = await lab.open(undefined, { size: [1440, 900], before });
        await p.goto(lab.base + page);
        await p.waitForSelector(page[0] === "#" ? ".cells .flag" : ".in-flag, #matchTitle:not(:empty)");
        await p.waitForTimeout(1200);
        const got = await p.evaluate(() => [...document.fonts].filter((f) => /1F1E6/i.test(f.unicodeRange)).map((f) => f.status).join());
        check(got === want, `flags ${what}, ${page}: ${got || "none"}`);
        await context.close();
      }
  };

  // Resting on a point tells who it is; a rank under the mouse stands out in the spread
  const mouse = async () => {
    const { page: p } = await lab.open("map", { size: [1440, 900] });
    await p.waitForTimeout(2000);
    const found = async () => {
      for (let y = 140; y < 600; y += 8) for (let x = 1330; x < 1370; x += 6) {
        await p.mouse.move(x, y);
        if (await p.isVisible(".map-tip")) return true;
      }
    };
    check(await found(), "map: nobody under the mouse");
    const says = await p.innerText(".map-tip");
    check(/ TR/.test(says) && /[1-9][\d.]* APM · [\d.]+ PPS · [\d.]+ VS/.test(says), `map: ${says}`);
    await p.mouse.move(400, 300);
    check(!(await p.isVisible(".map-tip")), "map: the name stays when the mouse has gone on");
    await p.goto(`${lab.base}#/league`);
    await p.hover("tbody tr:nth-child(4)");
    const dim = await p.locator(".cols .dim").count();
    check(dim > 40 && dim < 50, `league: ${dim} columns stand back`);
  };

  // A link pasted anywhere in the viewer opens
  const pasted = async () => {
    const { page: p } = await lab.open(undefined, { size: [1440, 900] });
    await p.goto(`${lab.base}watch.html`);
    await p.waitForSelector("#modalLoad:not(.hidden)");
    await p.evaluate((id) => {
      const d = new DataTransfer();
      d.setData("text", `https://tetr.io/#R:${id}`);
      document.body.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }));
    }, kept.id);
    await p.waitForSelector("#modalOverview:not(.hidden) #btnOverviewPlay:enabled", { timeout: 8000 }).catch(() => check(false, "a pasted link does not open"));
    check((await p.getAttribute("#btnOverviewOfficial", "href")) === `tetrio:///R:${kept.id}`, "a pasted link opens something else");
  };
  await Promise.all(Object.entries({ menu, widths, matches, desktop, flags, mouse, pasted }).map(([n, f]) => f().catch((e) => check(false, `${n}: ${e.message.split("\n").slice(0, 3).join(" ")}`))));
  await lab.done("menu, tables, search, widths, Desktop, flags, mouse, pasting");
})();

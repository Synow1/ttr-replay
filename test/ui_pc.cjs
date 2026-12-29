// On a computer: node test/ui_pc.cjs   (after npm run build, with dist/data)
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
  await Promise.all(Object.entries({ menu, widths, desktop }).map(([n, f]) => f().catch((e) => check(false, `${n}: ${e.message.split("\n").slice(0, 3).join(" ")}`))));
  await lab.done("menu, tables, search, widths, Desktop");
})();

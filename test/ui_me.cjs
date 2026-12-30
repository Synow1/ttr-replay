// The own card at home, the first games of a season, comparing before there is a TR, names with a typo,
// the choice of 세계/한국, and the own place in the ladder.
(async () => {
  const lab = await require("./lab.cjs")("ui_me", process.argv[2]);
  const as = (name) => (c) => c.addInitScript((n) => localStorage.getItem("ttr_ch_me") ?? localStorage.setItem("ttr_ch_me", n), name);
  const has = (page, sel, text) => page.waitForFunction(([s, t]) => document.querySelector(s)?.textContent.includes(t), [sel, text], { timeout: 15000 }).then(() => true, () => false);
  const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);

  await Promise.all([
    (async () => {
      const { page } = await lab.open("", { app: true });
      await page.fill(".me-form input", "newcomer");
      await page.click(".me-form .btn");
      lab.check(await has(page, ".me-card", "배치 6/10"), "home: the own card does not say 배치 6/10");
      lab.check(await has(page, ".me-card", "32.467"), "home: the own card has no 40L record");
      await page.reload();
      lab.check(await has(page, ".me-card", "newcomer"), "home: the own name is not kept");
      await page.goto(lab.base + "#/u/newcomer");
      lab.check(await has(page, ".tab-body", "4판 더 하면"), "profile: no word on the games still to play");
      lab.check((await page.$$(".ten .on")).length === 6, "profile: not six of ten placement games");
      lab.check(!/NaN|undefined|null/.test(await page.innerText(".tab-body")), "profile: a number that is none");
      await page.click("[data-t=records]");
      lab.check(await has(page, ".sprint", "판 상위 10%"), "records: no usual 40L time");
      lab.check(await has(page, ".sprint", "최근 40라인"), "records: no list of the last runs");
      await page.click(".sprint .more");
      lab.check((await page.$$(".sprint .match")).length > 8, "records: 더 보기 shows no more runs");
      await page.click("[data-t=sum]");
      await page.click(".btn.mine");
      lab.check((await page.textContent(".btn.mine")).includes("이게 나예요"), "profile: the own name cannot be taken back");
    })(),
    (async () => {
      const { page } = await lab.open("vs/newcomer/veteran", { app: true });
      lab.check(await has(page, ".versus", "배치 6/10"), "versus: no 배치 6/10");
      lab.check(await has(page, ".versus", "예상 승률은 아직 없어요"), "versus: a chance without a rating");
      lab.check(!(await page.$(".chance")), "versus: a chance is drawn");
      await page.goto(lab.base + "#/vs/turtle/icly");
      lab.check(await has(page, ".chance", "%"), "versus: no chance between two with a rating");
      await page.goto(lab.base + "#/search");
      await page.fill("main input[type=search]", "vexseryy");
      lab.check(await has(page, "main", "혹시 이 유저?"), "search: nothing suggested for a typo");
      lab.check((await page.$$('main a[href="#/u/vexsery"]')).length > 0, "search: the right name is not suggested");
      await page.goto(lab.base + "#/u/vexseryy");
      lab.check(await has(page, ".near", "vexsery"), "nobody: the right name is not suggested");
    })(),
    (async () => {
      const { page } = await lab.open("lb/league", { size: [320, 640], before: as("turtle") });
      await page.waitForSelector(".row");
      await page.selectOption("[data-f=sort]", "p");
      await page.click("[data-mine]");
      lab.check((await page.$$(".row.me")).length === 1, "ladder: the own row is not marked");
      lab.check(await page.evaluate(() => { const r = document.querySelector(".row.me")?.getBoundingClientRect(); return !!r && r.top > 0 && r.bottom < innerHeight; }), "ladder: the own row is not in sight");
      lab.check(!(await wide(page)), "ladder: wider than the phone");
      await page.selectOption("[data-f=sort]", "tr");
      await page.click("[data-k='1']");
      lab.check((await page.inputValue("[data-f=country]")) === "KR", "ladder: 한국 does not choose Korea");
      await page.goto(lab.base + "#/lb/40l");
      lab.check(await has(page, ".bar .on", "한국"), "records: 한국 is not kept");
      // A link to one rank counts for that page only
      await page.goto(lab.base + "#/lb/league?rank=x");
      await page.waitForSelector("[data-f=rank]");
      lab.check((await page.inputValue("[data-f=rank]")) === "x" && (await page.inputValue("[data-f=country]")) === "", "ladder: the link does not choose the rank alone");
      await page.goto(lab.base + "#/lb/league");
      await page.waitForFunction(() => document.querySelector("[data-f=rank]")?.value === "", null, { timeout: 5000 }).catch(() => lab.check(false, "ladder: the rank of the link stays"));
      lab.check((await page.inputValue("[data-f=country]")) === "KR", "ladder: the own choice is lost after a link");
    })(),
    (async () => {
      // The favourites say the same as the own card, though the ladder was collected hours ago
      const { page, app } = await lab.open("", { app: true, before: (c) => c.addInitScript(() => { localStorage.ttr_ch_me = "turtle"; localStorage.ttr_ch_stars = '["turtle","vexsery"]'; }) });
      const ladder = JSON.parse(require("fs").readFileSync("data/ladder.json", "utf8"));
      const idOf = (name, other) => ladder.id.substr(24 * (ladder.u.split(" ").indexOf(name) + 1 || 1e9) - 24, 24) || other; // of the first thousand
      for (const [name, id, tr, place] of [["turtle", idOf("turtle", "5e9d4eec530bc13f9fdcd2d1"), 20111.4, 1234], ["vexsery", idOf("vexsery", "5e9d4eec530bc13f9fdcd2d2"), 20222.4, 1111]]) {
        const from = "5e9d4eec530bc13f9fdcd2c2";
        const league = { ...app.answers[`users/${from}/summaries/league`], tr, standing: place, rank: "u" };
        Object.assign(app.answers, {
          [`users/${name}`]: { ...app.answers["users/veteran"], _id: id, username: name }, [`users/${id}`]: { ...app.answers["users/veteran"], _id: id, username: name }, [`users/${id}/summaries/league`]: league,
          [`users/${id}/summaries`]: { ...app.answers[`users/${from}/summaries`], league }, [`users/${id}/records/league/recent?limit=25`]: app.answers[`users/${from}/records/league/recent?limit=25`]
        });
      }
      lab.check(await has(page, ".me-card", "20,111"), "home: the own card is not up to date");
      lab.check(await has(page, ".starred .row:nth-child(1)", "20,111") && (await page.textContent(".starred .row:nth-child(1) .place")) === "1,234", `home: the favourites say something else than the own card: ${await page.textContent(".starred")}`);
      lab.check(await has(page, ".starred .row:nth-child(2)", "20,222"), `home: another favourite is not up to date: ${await page.textContent(".starred")}`);
    })(),
    // Names change: what is kept under the old one goes on under the new one
    (async () => {
      const { page } = await lab.open("", { app: true, before: (c) => c.addInitScript(() => {
        if (localStorage.ttr_ch_me) return;
        Object.assign(localStorage, { ttr_ch_me: "was_veteran", ttr_ch_stars: '["old_name","turtle"]', ttr_ch_recent: '["old_name"]', ttr_ch_ids: '{"old_name":"5e9d4eec530bc13f9fdcd2c0"}' });
      }) });
      const kept = () => page.evaluate(() => [localStorage.ttr_ch_me, localStorage.ttr_ch_stars, localStorage.ttr_ch_recent].join(" "));
      lab.check(await has(page, ".me-card", "veteran") && await has(page, ".starred", "5han"), "renamed: home has the names of before");
      await page.waitForFunction(() => localStorage.ttr_ch_me === "veteran", null, { timeout: 8000 }).catch(() => {});
      lab.check(/^veteran \["5han","turtle"\] \["5han"\]$/.test(await kept()), `renamed: kept ${await kept()}`);
      lab.check(!/was_/.test(await page.textContent("#main")), "renamed: own card has the old name");
      await page.goto(lab.base + "#/u/was_veteran");
      await page.waitForFunction(() => location.hash === "#/u/veteran" && document.querySelector("h1")?.textContent === "veteran", null, { timeout: 8000 }).catch(() => lab.check(false, "renamed: the profile keeps the old name"));
      lab.check(await has(page, ".glicko", "Glicko"), "profile: no Glicko under the TR");
    })(),
    (async () => {
      const { page } = await lab.open("map?u=nobody_at_all", { before: as("turtle") });
      lab.check(await has(page, ".map-hint", "지도에 없어요"), "map: silent about someone who is not on it");
      await page.goto(lab.base + "#/ach/18?u=5han");
      lab.check(await has(page, "section.whose", "5han"), "achievement: no own record");
      lab.check(/[가-힣]/.test(await page.textContent("main .card p")), "achievement: not in Korean");
      await page.setViewportSize({ width: 360, height: 740 });
      for (const r of ["", "lb/blitz", "lb/s1", "league", "ach", "u/vexsery", "vs/turtle/icly"]) {
        await page.goto(`${lab.base}#/${r}`);
        await page.waitForTimeout(700);
        lab.check(!(await wide(page)), `${r || "home"}: wider than the phone`);
      }
    })(),
    // Season 1, from the archive: asked for once, and said so when it does not answer
    (async () => {
      let [asked, down] = [0, true];
      const { page } = await lab.open("u/veteran", { app: true, before: (c) => c.route("https://ts.dan63.by/**", (r) => {
        asked++;
        if (down) return r.fulfill({ status: 502, body: "" });
        return r.fulfill({ headers: { "access-control-allow-origin": "*" }, body: "2022-01-01,20,9,14000.123,1600,70,30.5,1.5,\n2022-01-02,25,12,14500,1650,69,31.5,1.52,66\n2024-03-12,300,160,15234.5,1700,68,40,1.7,85\n" });
      }) });
      await page.click('[data-season="1"]');
      lab.check(await has(page, ".plot", "받지 못했어요"), "season 1: silent when the archive is down");
      down = false;
      await page.click(".plot ~ .note .renew");
      lab.check(await has(page, ".plot", "시즌 1 TR 2024년 3월까지") && await has(page, ".plot", "15,2"), "season 1: no graph");
      lab.check(await has(page, ".tab-body", "15,234.5") && await has(page, ".tab-body", "최고 랭크 S · 300판 160승") && await has(page, ".spots", "5,120위") && await has(page, ".spots", "10%"), "season 1: not how it ended");
      await page.click("[data-of=vs]");
      lab.check(await has(page, ".plot", "시즌 1 VS"), "season 1: no VS");
      lab.check(!(await page.$("[data-of=place]")), "season 1: places nobody kept");
      await page.click('[data-season="0"]');
      lab.check(await has(page, ".tab-body", "13,010.4") && await has(page, ".tab-body", "플레이 스타일"), "season 1: no way back");
      await page.click('[data-season="1"]');
      await page.click("[data-of=tr]");
      lab.check(await has(page, ".plot", "시즌 1 TR") && asked === 2, `season 1: asked ${asked} times`);
      // Someone who did not play it has no button for it
      await page.goto(lab.base + "#/u/newcomer");
      await has(page, ".tab-body", "4판 더 하면");
      lab.check(!(await page.$("[data-season]")), "season 1: offered to someone without one");
    })()
  ]);
  await lab.done("own card, placement, versus, typos, ladder choices");
})();

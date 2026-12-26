// The graph of places on a profile: what is asked for, how it fills, and what is kept.
(async () => {
  const lab = await require("./lab.cjs")("ui_places");
  const { check } = lab;
  const old = (app) => app.calls.filter((c) => /limit=\d+&after=/.test(c));
  const { page: p, app, context } = await lab.open("u/veteran", { app: true });
  await p.waitForSelector(".flow .chart", { timeout: 15000 });
  await p.waitForTimeout(3500);
  check(!old(app).length, "places were asked for before anyone wanted them");
  const height = () => p.evaluate(() => document.querySelector(".flow").offsetHeight);
  await p.click("[data-of=place]");
  await p.waitForFunction(() => /등수 변화/.test(document.querySelector(".flow").textContent), null, { timeout: 15000 });
  const early = await height();
  await p.waitForFunction(() => /빈 구간/.test(document.querySelector(".flow").textContent), null, { timeout: 6000 }).catch(() => check(false, "never done"));
  const calls = old(app);
  check(new Set(calls).size === calls.length, "asked twice for the same day");
  check(calls.length <= 2, `${calls.length} requests`);
  const line = await p.getAttribute(".flow .line", "d");
  check(line.split("M").length > 2, "no gap where there was no place");
  check(Math.abs((await height()) - early) < 3, `the card changed its height: ${early} ${await height()}`);
  check(/위/.test(await p.textContent(".flow .read")), "no place to read");
  await lab.shot(p, "place");
  await p.click("[data-of=top]");
  check(/≈.*%/.test(await p.textContent(".flow .read")), "no share to read");
  await p.waitForTimeout(1500);
  check(old(app).length === calls.length, "the share asks again");
  await lab.shot(p, "top");
  // Any other number comes from the same matches
  await p.click("[data-of=vs]");
  check(/VS 변화.*평균.*\d\d\.?\d?/s.test(await p.textContent(".flow figcaption")), `no VS: ${await p.textContent(".flow figcaption")}`);
  await lab.shot(p, "vs");
  await p.selectOption(".flows select", "gx");
  check(/GXE 변화/.test(await p.textContent(".flow figcaption")) && /GXE/.test(await p.textContent(".flows label.on")), "a number out of the list is not shown");
  check(Math.abs((await height()) - early) < 3, `another height: ${await height()}`);
  await lab.shot(p, "gxe");
  await p.waitForTimeout(1200);
  check(old(app).length === calls.length, "other numbers ask again");
  // Another visit has them from the device, and the choice stays
  const again = await context.newPage();
  await again.goto(`${lab.base}#/u/veteran`);
  await again.click("[data-of=place]", { timeout: 15000 });
  await again.waitForFunction(() => /빈 구간/.test(document.querySelector(".flow").textContent), null, { timeout: 15000 }).catch(() => check(false, "not kept"));
  check(old(app).length <= calls.length + 1, "asked again on the next visit"); // today is not kept
  // Without a connection: what is there, and a way to go on
  app.fail = /&after=/;
  await again.evaluate(() => indexedDB.deleteDatabase("ttr_viewer_sounds"));
  await again.reload();
  await again.waitForSelector(".flow .renew", { timeout: 30000 }).catch(() => check(false, "says nothing of the failure"));
  app.fail = null;
  const before = old(app).length;
  await again.click(".flow .renew");
  await again.waitForTimeout(3000);
  check(old(app).length > before, "does not try again");
  // The list of matches goes on as its end comes near, and says where it ends
  const list = await context.newPage();
  await list.goto(`${lab.base}#/u/veteran`);
  await list.locator("[data-t=games]").click({ timeout: 15000 });
  await list.waitForSelector(".matches .match");
  const count = () => list.locator(".matches > .match").count();
  await list.waitForFunction(() => /여기가 처음/.test(document.querySelector(".tab-body").textContent) || void scrollBy(0, 900), null, { timeout: 20000, polling: 200 }).catch(() => check(false, "the list never ends"));
  const all = await count();
  check(all > 40, `only ${all} matches`);
  const whens = await list.evaluate(() => [...document.querySelectorAll(".matches > .match a")].map((a) => new URLSearchParams(a.href.split("?")[1]).get("t")));
  check(whens.every((t, i) => !i || t < whens[i - 1]), "not in order, or one twice");
  await lab.shot(list, "older");
  // One of the old ones, and back: the list is as long and as far down as it was, also after the page was loaded anew
  const one = list.locator(".matches > .match a").nth(all - 8);
  await one.scrollIntoViewIfNeeded();
  await list.waitForTimeout(300);
  const y = await list.evaluate(() => scrollY);
  await one.click();
  await list.waitForSelector(".match-page .duel, .match-page h1, .match-page section", { timeout: 9000 }).catch(() => check(false, "an old match does not open"));
  await list.reload();
  await list.waitForFunction(() => /long_ago_/.test(document.querySelector(".match-page")?.textContent), null, { timeout: 15000 }).catch(() => check(false, "an old match is lost on loading the page again"));
  const calls2 = old(app).length;
  await list.goBack();
  await list.waitForTimeout(3500);
  check((await count()) === all && Math.abs((await list.evaluate(() => scrollY)) - y) < 60, `came back to ${await count()} matches at ${await list.evaluate(() => scrollY)}, not ${y}`);
  check(old(app).length === calls2, "asked for them again");
  await lab.done("places filled in, kept, and tried again");
})();

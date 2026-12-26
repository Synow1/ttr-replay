// The graph of places on a profile: what is asked for, how it fills, and what is kept.
(async () => {
  const lab = await require("./lab.cjs")("ui_places");
  const { check } = lab;
  const old = (app) => app.calls.filter((c) => c.includes("limit=1&after="));
  const { page: p, app, context } = await lab.open("u/veteran", { app: true });
  await p.waitForSelector(".flow .chart", { timeout: 15000 });
  await p.waitForTimeout(3500);
  check(!old(app).length, "places were asked for before anyone wanted them");
  const height = () => p.evaluate(() => document.querySelector(".flow").offsetHeight);
  await p.click("[data-of=place]");
  await p.waitForFunction(() => /등수 변화/.test(document.querySelector(".flow").textContent), null, { timeout: 15000 });
  const early = await height();
  // Half way to the raw numbers and back: what has come stays, and nothing goes on being asked
  await p.waitForTimeout(4000);
  await p.click("[data-of=tr]");
  await p.waitForTimeout(1500);
  const so = old(app).length;
  await p.waitForTimeout(2500);
  check(so > 2 && old(app).length === so, `goes on asking behind the TR graph: ${so} then ${old(app).length}`);
  await p.click("[data-of=place]");
  await p.waitForFunction(() => /빈 구간/.test(document.querySelector(".flow").textContent), null, { timeout: 45000 }).catch(() => check(false, "never done"));
  const calls = old(app);
  check(new Set(calls).size === calls.length, "asked twice for the same day");
  check(calls.length <= 36, `${calls.length} requests`);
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
  // Another visit has them from the device, and the choice stays
  const again = await context.newPage();
  await again.goto(`${lab.base}#/u/veteran`);
  await again.click("[data-of=place]", { timeout: 15000 });
  await again.waitForFunction(() => /빈 구간/.test(document.querySelector(".flow").textContent), null, { timeout: 15000 }).catch(() => check(false, "not kept"));
  check(old(app).length <= calls.length + 1, "asked again on the next visit"); // today is not kept
  // Without a connection: what is there, and a way to go on
  app.fail = /limit=1&after/;
  await again.evaluate(() => indexedDB.deleteDatabase("ttr_viewer_sounds"));
  await again.reload();
  await again.waitForSelector(".flow .renew", { timeout: 30000 }).catch(() => check(false, "says nothing of the failure"));
  app.fail = null;
  const before = old(app).length;
  await again.click(".flow .renew");
  await again.waitForTimeout(3000);
  check(old(app).length > before, "does not try again");
  await lab.done("places filled in, kept, and tried again");
})();

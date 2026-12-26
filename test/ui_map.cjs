// The map under fingers: node test/ui_map.cjs   (after npm run build, with dist/data)
// Names are read off the canvas, so what is measured is what is seen.
(async () => {
  const lab = await require("./lab.cjs")("ui_map");
  const { page, context } = await lab.open("map");
  await page.evaluate(() => {
    const draw = CanvasRenderingContext2D.prototype.fillText;
    const wipe = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function (...a) {
      window.names = {};
      window.pictures = (window.pictures ?? 0) + 1;
      return wipe.apply(this, a);
    };
    CanvasRenderingContext2D.prototype.fillText = function (t, x, y) {
      if (window.names && !/^[\d.,]+$/.test(t)) window.names[t] = [x, y];
      return draw.call(this, t, x, y);
    };
  });
  await page.waitForTimeout(1500);
  const cdp = await context.newCDPSession(page);
  const touch = (type, ...p) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: p.map(([x, y], id) => ({ x, y, id })) });
  const names = () => page.evaluate(() => window.names);
  const rest = async () => {
    // Until no picture is drawn any more
    for (let was = -1, i = 0; i < 60; i++) {
      const now = await page.evaluate(() => window.pictures);
      if (now === was) return true;
      was = now;
      await page.waitForTimeout(120);
    }
    return false;
  };
  const off = (a, b, dx = 0, dy = 0) => {
    const both = Object.keys(a).filter((n) => b[n]);
    return both.length ? Math.min(...both.map((n) => Math.hypot(b[n][0] - a[n][0] - dx, b[n][1] - a[n][1] - dy))) : 999;
  };
  const drag = async (from, to, steps, pause) => {
    await touch("touchStart", from);
    for (let i = 1; i <= steps; i++) {
      await touch("touchMove", [from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps]);
      await page.waitForTimeout(12);
    }
    await page.waitForTimeout(pause);
  };

  // All in sight: it can be pulled to reach those at the very edge, stays there, and the button brings everyone back
  await page.mouse.move(0, 0);
  await rest();
  const home = await names();
  lab.check(!(await page.isVisible(".map-all")), "the button for all at the start");
  const beside = await page.evaluate(() => {
    const r = document.querySelector(".map-find input").getBoundingClientRect();
    return document.elementFromPoint(r.right + 60, r.top + r.height / 2).className;
  });
  lab.check(beside === "map-ink", `beside the search box a tap reaches: ${beside}`);
  await drag([200, 420], [200, 490], 10, 150);
  await touch("touchEnd");
  await rest();
  lab.check(off(home, await names(), 0, 70) < 2, `not where it was pulled to: ${off(home, await names(), 0, 70)}`);
  // Too far: it gives way less than the finger and comes back to its edge
  await drag([200, 300], [200, 700], 20, 150);
  const [pulled] = [await names()];
  await touch("touchEnd");
  lab.check(await rest(), "never rests after a pull");
  lab.check(off(pulled, await names()) > 5, "stays pulled over its edge");
  await page.click(".map-all");
  await rest();
  lab.check(off(home, await names()) < 1.5, `not back: ${off(home, await names())}`);

  // Pinching: what is between the fingers stays there
  const key = Object.keys(home)[0];
  const [mx, my] = [home[key][0], home[key][1] + 60];
  await touch("touchStart", [mx - 30, my], [mx + 30, my]);
  for (let i = 1; i <= 20; i++) {
    await touch("touchMove", [mx - 30 - i * 4, my], [mx + 30 + i * 4, my]);
    await page.waitForTimeout(12);
  }
  await page.waitForTimeout(120);
  const wide = await names();
  await lab.shot(page, "pinched");
  // Two fingers moving together carry it along
  for (let i = 1; i <= 10; i++) {
    await touch("touchMove", [mx - 110 - i * 3, my + i * 5], [mx + 110 - i * 3, my + i * 5]);
    await page.waitForTimeout(12);
  }
  await page.waitForTimeout(250);
  const carried = await names();
  lab.check(off(wide, carried, -30, 50) < 3, `two fingers do not carry it: ${off(wide, carried, -30, 50)}`);
  // One finger lifted: nothing jumps
  await touch("touchEnd", [mx - 140, my + 50]);
  await page.waitForTimeout(100);
  lab.check(off(carried, await names()) < 1, "jumps when one finger goes");
  await touch("touchEnd");
  lab.check(await rest(), "never rests after a pinch");

  // One finger: exactly along, then a glide after a flick, none after a stop
  let a = await names();
  await drag([220, 500], [180, 530], 10, 200);
  let b = await names();
  lab.check(off(a, b, -40, 30) < 2, `does not follow the finger: ${off(a, b, -40, 30)}`);
  await touch("touchEnd");
  await rest();
  lab.check(off(b, await names()) < 2, `goes on after a stop: ${off(b, await names())}`);
  await drag([180, 500], [230, 450], 6, 0);
  await touch("touchEnd");
  await page.waitForTimeout(16);
  a = await names();
  await rest();
  b = await names();
  lab.check(off(a, b) > 8, `no glide after a flick: ${off(a, b)}`);

  // Pinched together far too much: back to everyone
  await touch("touchStart", [60, 500], [320, 500]);
  for (let k = 0; k < 4; k++) {
    for (let i = 1; i <= 12; i++) await touch("touchMove", [60 + i * 10, 500], [320 - i * 10, 500]);
    await touch("touchEnd");
    if (k < 3) await touch("touchStart", [60, 500], [320, 500]);
  }
  lab.check(await rest(), "never rests after zooming out");
  lab.check(off(home, await names()) < 1.5, `not home after zooming out: ${off(home, await names())}`);
  lab.check(!(await page.isVisible(".map-all")), "the button for all stays");

  // Two taps zoom in, in steps; a wheel too
  const count = async () => page.evaluate(() => window.pictures);
  const was = await count();
  for (let i = 0; i < 2; i++) {
    await touch("touchStart", [200, 450]);
    await touch("touchEnd");
    await page.waitForTimeout(60);
  }
  await rest();
  lab.check((await count()) - was > 8 && (await page.isVisible(".map-all")), "two taps do not zoom softly");
  await lab.done("the map under fingers");
})();

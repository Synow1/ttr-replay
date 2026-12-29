// The page of one match (#/match/…): node test/ui_match.cjs   (after npm run build)
const fs = require("fs");
const path = require("path");
const kept = JSON.parse(fs.readFileSync(path.join(__dirname, "../archive/index.json"))).replays;

(async () => {
  const lab = await require("./lab.cjs")("ui_match");
  const { check } = lab;
  const texts = (p, sel) => p.locator(sel).allInnerTexts();
  const refuse = (c) => c.route(/inoue\.szy\.lol|\/archive\/.*\.gz/, (r) => r.abort());

  // In the app, out of a player's list: all of it is there without the replay file
  const listed = async () => {
    const { page: p } = await lab.open("u/veteran", { app: true, before: refuse });
    await p.click("[data-t=games]");
    await p.waitForSelector(".match a");
    await p.locator(".match a").nth(1).click();
    await p.waitForSelector(".mt-rounds [data-round]", { timeout: 1500 }).catch(() => check(false, "the match is not there at once"));
    check((await texts(p, ".mt-score b")).join() === "1,5", "another score");
    check((await p.locator("[data-round]").count()) === 6, "rounds are missing");
    check((await texts(p, ".mt-mid b")).pop() === "1 : 5", "the rounds add up to another score");
    const stand = (await texts(p, ".mt-stand")).join(" ");
    check(/A\+\s*13,010 TR\s*\+30\.0\s*9,120위/.test(stand.replace(/\s+/g, " ")) && /−20\.0/.test(stand), `TR and what changed: ${stand}`);
    const moved = (await p.innerText(".mt-moves")).replace(/\s+/g, " ");
    check(/TR \+30\.0 12,980\.4 → 13,010\.4 /.test(moved.replace(/^(.*?변동) (\+30\.0) (.*?) TR/, "$1 TR $2 $3")) && /\+3 2,798 → 2,801/.test(moved) && /−2 /.test(moved) && /RD/.test(moved), `ratings: ${moved}`);
    check((await texts(p, ".mt-act .btn")).join() === "▶ 테트리오에서 보기,여기서 보기,보관,비교", `buttons: ${await texts(p, ".mt-act .btn")}`);
    await lab.shot(p, "listed");
    // It cannot be kept without the file, and says so
    await p.click("[data-keep]");
    await p.waitForFunction(() => document.querySelector("[data-keep]").textContent === "저장 못 했어요", null, { timeout: 8000 }).catch(() => check(false, "a failed save is not told"));
    // The players come in, then TETR.IO has it
    await p.route("https://tetr.io/", (r) => r.fulfill({ contentType: "text/html", body: "tetr" }));
    await p.click("[data-game]");
    await p.waitForSelector("#intro.on", { timeout: 6000 }).catch(() => check(false, "nobody comes in"));
    await p.click("#intro");
    await p.waitForURL(/tetr\.io\/#R:/, { timeout: 5000 }).catch(() => check(false, "TETR.IO is not opened"));
    await p.goBack();
    await p.waitForSelector(".mt-top");
    // A reload has only the address to go by
    await p.reload();
    await p.waitForSelector(".mt-rounds [data-round]").catch(() => check(false, "not there after a reload"));
    // A round leads into the viewer, right there
    await p.locator("[data-round]").nth(2).click();
    await p.waitForURL(/watch\.html\?play=2#R:/).catch(() => check(false, "a round leads elsewhere"));
  };

  // Gone from TETR.IO: how it went is still told
  const expired = async () => {
    const { page: p } = await lab.open("u/veteran", { app: true });
    await p.click("[data-t=games]");
    await p.waitForSelector(".match a");
    await p.locator(".match a").nth(20).click();
    await p.waitForSelector(".mt-rounds .mt-round");
    check(/지워졌어요/.test(await p.innerText(".mt-act")) && !(await p.locator("[data-round], .mt-act .primary").count()), "a deleted replay can be played");
    await lab.shot(p, "expired");
  };

  // In the placement games there was no TR yet: today's must not stand there as if it were from then
  const placing = async () => {
    const { page: p } = await lab.open("u/veteran", { app: true, before: refuse });
    await p.click("[data-t=games]");
    await p.waitForSelector(".match a");
    await p.locator(".match a").nth(4).click();
    await p.waitForSelector(".mt-stand .mt-rank");
    await p.waitForTimeout(1200); // long enough for today's to come
    const [mine, theirs] = (await texts(p, ".mt-stand")).map((t) => t.replace(/\s+/g, " "));
    check(/TR/.test(mine) && /배치 중/.test(theirs) && !/TR|위|지금/.test(theirs), `placement: ${mine} / ${theirs}`);
    await lab.shot(p, "placing");
  };

  // Someone with another name since is listed, and led to, under today's
  const renamed = async () => {
    const { page: p } = await lab.open("u/veteran", { app: true, before: refuse });
    await p.click("[data-t=games]");
    const row = p.locator(".match a").nth(13);
    await row.waitFor();
    await p.waitForFunction(() => /5han/.test(document.querySelectorAll(".match a")[13].textContent), null, { timeout: 8000 }).catch(() => check(false, "the list has a name of the past"));
    await row.click();
    await p.waitForSelector(".mt-then");
    const them = p.locator(".mt-player").nth(1);
    check(/5han\s+그때 닉 old_name/.test(await them.innerText()) && /#\/u\/5han$/.test(await them.locator("a").getAttribute("href")), `renamed: ${await them.innerText()}`);
    await lab.shot(p, "renamed");
  };

  // A link: the file says it all; the viewer plays and leads back here
  const linked = async () => {
    const m = kept.find((r) => r.m === "league" && r.w !== r.l);
    const { page: p } = await lab.open(undefined);
    await p.goto(`${lab.base}watch.html#R:${m.id}`);
    await p.waitForSelector(".mt-rounds [data-round]", { timeout: 20000 });
    check((await p.evaluate(() => location.hash)) === `#/match/${m.id}`, "an old link does not lead to the match page");
    check((await texts(p, ".mt-score b")).map(Number).sort().join() === [m.w, m.l].sort().join(), "the file shows another score");
    check((await p.locator("[data-round]").count()) === m.w + m.l, "the file has other rounds");
    await p.waitForFunction(() => document.querySelectorAll(".mt-stand .mt-rank").length === 2).catch(() => check(false, "no rank and TR"));
    check((await texts(p, ".mt-stand")).every((t) => /지금/.test(t)), "today's TR is not called today's");
    await p.click("[data-keep]");
    await p.waitForSelector("[data-keep][aria-pressed=true]").catch(() => check(false, "it cannot be kept"));
    await p.locator("[data-round]").nth(1).click();
    await p.waitForSelector("#intro.on");
    await p.click("#intro");
    await p.waitForTimeout(700);
    check(/ROUND\s*2/i.test(await p.locator("#topbar, header").first().innerText()), "it did not start at the round picked");
    await p.goBack();
    await p.waitForSelector(".mt-top").catch(() => check(false, "back from the viewer is not the match"));
    check((await p.getAttribute("[data-keep]", "aria-pressed")) === "true", "it was not kept");
    // Overviews turned off: links play at once
    await p.evaluate(() => localStorage.setItem("ttr_viewer_settings_v1", '{"showOverview":false,"showIntro":false}'));
    await p.goto("about:blank");
    await p.goto(`${lab.base}watch.html#R:${m.id}`);
    await p.waitForFunction(() => /^0:0[1-9]/.test(document.querySelector("#timeReadout")?.textContent), null, { timeout: 20000 }).catch(() => check(false, "with overviews off it does not just play"));
  };

  // 40 LINES: where it was slow, and playing from there
  const run = async () => {
    const r = kept.find((x) => x.m === "40l");
    const { page: p } = await lab.open(`match/${r.id}`, { size: [320, 640] });
    await p.waitForSelector(".pace button", { timeout: 20000 });
    const parts = (await texts(p, ".pace b")).map(parseFloat);
    check(parts.length === 4 && Math.abs(parts.reduce((a, b) => a + b) - r.sec) < 0.03, `the parts ${parts} do not add up to ${r.sec}`);
    check((await p.evaluate(() => document.documentElement.scrollWidth)) <= 320, "wider than the screen");
    await p.locator(".pace button").nth(2).click();
    await p.waitForSelector("#intro.on");
    await p.click("#intro");
    await p.waitForTimeout(600);
    check(parseFloat((await p.innerText("#timeReadout")).slice(2)) >= parts[0] + parts[1] - 0.1, "it did not start at the part picked");
  };

  // Nothing answers, or there is no such replay
  const lost = async () => {
    const { page: p } = await lab.open("match/abcdefabcdef", { before: refuse });
    await p.waitForSelector(".lost button").catch(() => check(false, "no way on without a connection"));
  };

  await Promise.all(Object.entries({ listed, expired, placing, renamed, linked, run, lost }).map(([n, f]) => f().catch((e) => check(false, `${n}: ${e.message.split("\n").slice(0, 3).join(" ")}`))));
  await lab.done("a match out of a list, expired, by link, a run, and lost");
})();

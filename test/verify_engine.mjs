import fs from "fs";
import path from "path";
import zlib from "zlib";
import * as esbuild from "esbuild";

const root = path.resolve(import.meta.dirname, "..");

// Bundle the engine and the reading of replay files for Node verification
const built = await esbuild.build({
  stdin: { contents: 'export * from "./src/engine"; export * from "./src/replay";', resolveDir: root, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  packages: "external"
});
const tmpModPath = path.join(root, "test/.engine.tmp.mjs");
fs.writeFileSync(tmpModPath, built.outputFiles[0].text);

const { parseReplayJSON, RoundRunner } = await import(tmpModPath);
fs.unlinkSync(tmpModPath);

function assert(cond, msg) {
  if (!cond) {
    console.error("FAIL:", msg);
    process.exit(1);
  }
}

async function ensureFixture(replayId, filePath) {
  if (fs.existsSync(filePath)) return filePath;
  const resp = await fetch(`https://inoue.szy.lol/api/replay/${replayId}`);
  if (!resp.ok) throw new Error(`Failed to fetch fixture ${replayId}: HTTP ${resp.status}`);
  fs.writeFileSync(filePath, await resp.text(), "utf8");
  return filePath;
}

function verifyMultiplayerReplay(filePath, label) {
  const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const parsed = parseReplayJSON(raw);
  assert(parsed.isMultiplayer, `${label}: expected multiplayer`);
  const p0Id = parsed.players[0].id;
  const p1Id = parsed.players[1].id;

  let exact = 0;
  let total = 0;

  for (let ri = 0; ri < parsed.rounds.length; ri++) {
    const runner = new RoundRunner(parsed, ri);
    // Verify consistent Left/Right player pinning across every round!
    assert(runner.players[0].data.userId === p0Id, `${label} R${ri + 1}: P1 flipped!`);
    assert(runner.players[1].data.userId === p1Id, `${label} R${ri + 1}: P2 flipped!`);

    while (!runner.isEnded) runner.step(false);

    const rawRound = raw.replay.rounds[ri];
    for (const ps of runner.players) {
      total++;
      const rawP = rawRound.find((x) => x.id === ps.data.userId);
      const endEv = rawP.replay.events.find((e) => e.type === "end");
      const gtBoard = endEv.data.game.board;
      let diff = 0;
      for (let r = 0; r < 40; r++) {
        for (let c = 0; c < 10; c++) {
          const gtCell = gtBoard[39 - r][c] || null;
          const simCell = ps.engine.board.state[r]?.[c]?.mino || null;
          if (gtCell !== simCell) diff++;
        }
      }
      assert(diff === 0, `${label} R${ri + 1} ${ps.data.username}: board diff = ${diff}`);
      exact++;
    }
  }
  console.log(`PASS ${label}: ${exact}/${total} exact 400/400 cell matches + stable P1/P2 pinning`);
  return parsed;
}

// 1. Verify Caboozled vs Vincehd (12 rounds, 24 players)
const fCab = await ensureFixture("8b1e19880727", "/tmp/test_replay.ttrm");
const cabParsed = verifyMultiplayerReplay(fCab, "caboozled_pie vs vincehd");

// 2. Verify 5han vs 3jolly (12 rounds, 24 players including 21,505-frame 6-minute margin-time round)
const f5han = await ensureFixture("27fe56e1a65f", "/tmp/test_5han.ttrm");
verifyMultiplayerReplay(f5han, "5han vs 3jolly (incl. 6-min round)");

// 3. Verify 5han 15.93s 40L singleplayer (.ttr with no_szo)
{
  const f40l = await ensureFixture("856c08e648b0", "/tmp/test_40l.ttr");
  const raw = JSON.parse(fs.readFileSync(f40l, "utf8"));
  const parsed = parseReplayJSON(raw);
  assert(!parsed.isMultiplayer, "40L should be singleplayer");
  const runner = new RoundRunner(parsed, 0);
  while (!runner.isEnded) runner.step(false);
  const ps = runner.players[0];
  assert(ps.engine.stats.pieces === 101, `40L pieces expected 101, got ${ps.engine.stats.pieces}`);
  assert(ps.engine.stats.lines === 40, `40L lines expected 40, got ${ps.engine.stats.lines}`);
  console.log(`PASS 5han 40L (.ttr + no_szo): 101/101 pieces, 40/40 lines`);
}

// 4. Solo runs: finesse, inputs and attack must equal what TETR.IO saved, also after jumping around
{
  const runs = JSON.parse(fs.readFileSync(path.join(root, "archive/index.json"), "utf8")).replays.filter((r) => r.m === "40l");
  assert(runs.length >= 20, "too few 40 LINES runs in the archive");
  for (const { id } of runs) {
    const raw = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, `archive/${id}.json.gz`))).toString());
    const runner = new RoundRunner(parseReplayJSON(raw), 0);
    const ps = runner.players[0];
    const official = raw.replay.results.stats;
    const check = (when) => {
      const s = ps.getLiveStats();
      const f = [s.finesse.combo, s.finesse.faults, s.finesse.perfect].join();
      const want = [official.finesse.combo, official.finesse.faults, official.finesse.perfectpieces].join();
      assert(f === want, `${id} ${when}: finesse ${f}, official ${want}`);
      assert(s.inputs === official.inputs, `${id} ${when}: inputs ${s.inputs}, official ${official.inputs}`);
      assert(s.attack === 0 && !ps.attackPop && !ps.attackBeams.length, `${id} ${when}: a solo run shows attack`);
    };
    while (!runner.isEnded) runner.step(true);
    check("played");
    // The oldest files do not say it
    if (official.finaltime) assert(Math.abs(ps.seconds - official.finaltime / 1000) < 1e-9, `${id}: ends on ${ps.seconds}, official ${official.finaltime / 1000}`);
    runner.seek(400);
    while (!runner.isEnded) runner.step(false);
    check("after seeking");
  }
  console.log(`PASS solo runs: finesse and inputs of ${runs.length}/${runs.length} equal the official results, no attack shown`);
}

// 5. Verify Keyframe Snapshot Seeking Exactness (forward -> capture -> seek back -> seek forward -> compare)
{
  const runner = new RoundRunner(cabParsed, 0);
  while (runner.frame < 1500) runner.step(false);
  const snapBoards = runner.players.map((ps) =>
    ps.engine.board.state.map((row) => row.map((t) => (t ? `${t.mino}:${t.connections}` : ".")).join(",")).join("|")
  );
  const snapStats = runner.players.map((ps) => JSON.stringify(ps.engine.stats));

  // Scrub backwards to 250, forwards to 900, backwards to 0, then back to 1500!
  runner.seek(250);
  runner.seek(900);
  runner.seek(0);
  runner.seek(1500);

  runner.players.forEach((ps, idx) => {
    const afterBoard = ps.engine.board.state
      .map((row) => row.map((t) => (t ? `${t.mino}:${t.connections}` : ".")).join(","))
      .join("|");
    assert(afterBoard === snapBoards[idx], `Seek board mismatch for P${idx + 1}`);
    assert(JSON.stringify(ps.engine.stats) === snapStats[idx], `Seek stats mismatch for P${idx + 1}`);
  });
  console.log(`PASS Keyframe seek exactness: 0-diff after multi-jump scrubbing (1500 -> 250 -> 900 -> 0 -> 1500)`);
}

console.log("\nALL REPLAY ENGINE VERIFICATION TESTS PASSED!");

// Writes the file the app would have written had this replay been played on it (see Touches.java).
const KEYS = { moveLeft: "left", moveRight: "right", softDrop: "soft", hardDrop: "hard", rotateCW: "cw", rotateCCW: "ccw", rotate180: "flip", hold: "hold" };
const PAD = "L 1 832 384 flip:A:151.5:73.9:84:1.0 ccw:Z:156.8:172.4:84:1.0 hold:C:237.7:257.4:84:1.0 hard:SPACE:402.4:328.2:90:2.6 cw:UP:654.5:211.6:73:1.0 left:LEFT:610.6:315.1:84:1.0 soft:DOWN:718.9:300.8:82:1.0 right:RIGHT:766.2:197.2:82:1.0 esc:ESC:37.4:38.4:40:1.0";
const at = Object.fromEntries(PAD.split(" ").slice(4).map((s) => [s.split(":")[0], s.split(":").slice(2, 4).map(Number)]));

/** `stall`: in the second round the phone stands still for this many ms halfway. Returns the text and when each round began. */
export function touchFile(replay, player, { stall = 0 } = {}) {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const length = replay.rounds.reduce((n, r) => n + r.maxFrame / 0.06 + 10_000, 0);
  const began = Date.parse(replay.ts) - Math.round(length) - 5000;
  const starts = [];
  const lines = [];
  let t0 = 3000;
  replay.rounds.forEach((r, ri) => {
    starts.push(began + t0);
    const mine = r.players.find((p) => p.userId === replay.players[player].id);
    const down = {};
    let finger = 0;
    for (const e of mine.events) {
      if (e.type !== "keydown" && e.type !== "keyup") continue;
      const id = KEYS[e.data.key];
      if (!id) continue; // retry, exit
      const late = ri === 1 && e.frame > r.maxFrame / 2 ? stall : 0;
      const t = Math.round(t0 + ((e.frame + (e.data.subframe || 0)) * 1000) / 60 + late + rnd() * 14 - 7);
      const [x, y] = at[id].map((v) => (v + rnd() * 40 - 20).toFixed(1));
      if (e.type === "keydown") {
        down[id] = finger++ % 10;
        lines.push([t, `d ${t} ${down[id]} ${x} ${y} ${id} = 5 1`]);
      } else if (id in down) lines.push([t, `u ${t} ${down[id]} ${x} ${y}`]);
    }
    lines.push([t0 + r.maxFrame / 0.06 + 1500, `d ${Math.round(t0 + r.maxFrame / 0.06 + 1500)} 0 500 200 - = 5 1`]); // on TETR.IO's own button
    t0 += Math.round(r.maxFrame / 0.06 + 10_000 - rnd() * 3000);
  });
  lines.sort((a, b) => a[0] - b[0]);
  return { text: `TTRTOUCH 1\nN ${began} 2.6.0 TEST\nR 1\n${PAD}\n${lines.map((l) => l[1]).join("\n")}\n`, starts };
}

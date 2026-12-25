// npm run test:ui: every test/ui*.cjs at the same time, each in a browser of its own.
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const all = fs.readdirSync(__dirname).filter((f) => /^ui.*\.cjs$/.test(f));
Promise.all(
  all.map((f) => new Promise((ok) => spawn(process.execPath, [path.join(__dirname, f)], { stdio: "inherit" }).on("exit", ok)))
).then((codes) => process.exit(codes.some(Boolean) ? 1 : 0));

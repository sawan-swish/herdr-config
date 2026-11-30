// Keeps a project's own ESLint loaded so each lint skips the plugin and TypeScript startup.
//   node eslintd.mjs <dir with node_modules/eslint> <config dir> <file>   → ESLint JSON results on stdout
//   node eslintd.mjs <dir with node_modules/eslint> <config dir>          → just start the server
// The first call starts a background server for that project; it exits after 30 idle minutes
// or reloads when the ESLint config file changes.
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const [mode, ...rest] = process.argv.slice(2);
const IDLE = 30 * 60 * 1000;
const sock = (modules, cwd) => path.join(os.tmpdir(), `herdr-eslint-${crypto.createHash("sha1").update(`${modules}\0${cwd}`).digest("hex").slice(0, 12)}.sock`);
const configMtime = (cwd) => fs.readdirSync(cwd).filter((f) => /^(eslint\.config\.|\.eslintrc)/.test(f))
  .map((f) => fs.statSync(path.join(cwd, f)).mtimeMs).join(",");

if (mode === "--serve") serve(...rest);
else client(mode, ...rest);

async function serve(modules, cwd) {
  const req = createRequire(path.join(modules, "noop.js"));
  const api = await import(pathToFileURL(req.resolve("eslint")).href);
  let eslint, stamp, idle;
  const fresh = () => { if (!eslint || stamp !== configMtime(cwd)) { stamp = configMtime(cwd); eslint = new api.ESLint({ cwd, warnIgnored: false }); } return eslint; };
  let queue = Promise.resolve();
  const server = net.createServer({ allowHalfOpen: true }, (conn) => {
    let input = "";
    conn.on("error", () => {});
    conn.on("data", (d) => { input += d; });
    conn.on("end", () => {
      if (!input) return conn.end();
      queue = queue.then(async () => {
        clearTimeout(idle); idle = setTimeout(() => process.exit(0), IDLE);
        try { conn.end(JSON.stringify(await fresh().lintFiles([JSON.parse(input).file]))); }
        catch (e) { conn.end(JSON.stringify({ error: String(e?.stack ?? e) })); }
      });
    });
  });
  const at = sock(modules, cwd);
  fs.rmSync(at, { force: true });
  server.listen(at, () => {
    idle = setTimeout(() => process.exit(0), IDLE);
    const sample = firstSource(cwd);  // linting one file builds the TypeScript project the next files share
    queue = queue.then(() => sample && fresh().lintFiles([sample])).catch(() => {});
  });
  process.on("exit", () => fs.rmSync(at, { force: true }));
}

function firstSource(root) {
  const dirs = [root];
  for (let seen = 0; dirs.length && seen < 3000;) {
    const dir = dirs.shift();
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch {}
    for (const e of entries) {
      seen++;
      if (e.isFile() && /\.tsx?$/.test(e.name) && !/\.d\.ts$/.test(e.name)) return path.join(dir, e.name);
      if (e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules") dirs.push(path.join(dir, e.name));
    }
  }
  return null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function ask(at, file) {
  return new Promise((resolve, reject) => {
    const conn = net.connect(at);
    let out = "";
    conn.on("connect", () => conn.end(file ? JSON.stringify({ file }) : ""));
    conn.on("data", (d) => { out += d; });
    conn.on("end", () => resolve(out));
    conn.on("error", reject);
  });
}

async function client(modules, cwd, file) {
  const at = sock(modules, cwd);
  try { await ask(at); }
  catch {
    spawn(process.execPath, [fileURLToPath(import.meta.url), "--serve", modules, cwd], { detached: true, stdio: "ignore" }).unref();
    let up = false;
    for (let i = 0; i < 600 && !up; i++) { await sleep(100); up = await ask(at).then(() => true, () => false); }
    if (!up) { console.error("ESLint server didn't start"); process.exit(2); }
  }
  if (!file) return;
  const out = await ask(at, file), parsed = JSON.parse(out);
  if (parsed.error) { console.error(parsed.error); process.exit(2); }
  process.stdout.write(out);
}

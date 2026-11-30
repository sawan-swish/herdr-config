import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listAll, search } from "./search.js";

const exec = async (cmd, args, { cwd }) => ({ code: 0, stdout: execFileSync(cmd, args, { cwd, encoding: "utf8" }) });

const dir = mkdtempSync(join(tmpdir(), "files-search-"));
for (const f of ["src/components/Button.tsx", "src/app.ts", "node_modules/x/index.js", "README.md"]) {
  mkdirSync(join(dir, f, ".."), { recursive: true });
  writeFileSync(join(dir, f), "");
}
let items = await listAll(exec, dir);
assert.ok(!items.some((i) => i.path.startsWith("node_modules")), "no git: node_modules skipped");
assert.ok(items.some((i) => i.dir && i.path === "src/components"), "folders come from file paths");

execFileSync("git", ["init", "-q"], { cwd: dir });
writeFileSync(join(dir, ".gitignore"), "node_modules\n");
items = await listAll(exec, dir);
assert.ok(!items.some((i) => i.path.startsWith("node_modules")), "git: ignored files skipped");
assert.ok(items.some((i) => i.path === ".gitignore"), "git: untracked files listed");

assert.deepEqual(search(items, "button").map((i) => i.path), ["src/components/Button.tsx"]);
assert.deepEqual(search(items, "comp").map((i) => i.path), ["src/components", "src/components/Button.tsx"]);
assert.equal(search(items, "src")[0].path, "src", "exact name first");
assert.equal(search(items, "scbtn")[0].path, "src/components/Button.tsx", "letters in order");
assert.deepEqual(search(items, "  "), []);
console.log("ok: search lists files and folders and ranks name matches first");

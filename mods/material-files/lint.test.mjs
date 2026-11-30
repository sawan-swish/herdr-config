// node lint.test.mjs [file root]  — parser asserts, then an optional live run.
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { github, text, eslintJson, choose, lint } from "./lint.js";

const out = (stdout, stderr = "") => ({ code: 1, stdout, stderr });

assert.deepEqual(github(out("::warning file=/a/b.ts,line=3,endLine=3,col=7,endColumn=9,title=eslint(no-unused-vars)::'x' is unused%2C remove it")),
  [{ file: "/a/b.ts", line: 3, col: 7, endLine: 3, endCol: 9, severity: "warning", message: "'x' is unused, remove it", rule: "eslint(no-unused-vars)" }]);
assert.equal(text(out("", "# ex\n./main.go:4:2: fmt.Printf format %d has arg s of wrong type\n"))[0].line, 4);
assert.equal(text(out("src/main.rs:3:9: warning: unused variable: `x`"))[0].severity, "warning");
assert.equal(text(out("[WARN] /p/F.java:12:5: Missing javadoc. [JavadocMethod]"))[0].rule, "JavadocMethod");
assert.equal(text(out("x.go:9:1: exported func Foo should have comment (revive)"))[0].rule, "revive");
assert.equal(eslintJson(out(JSON.stringify([{ filePath: "/a.js", messages: [{ ruleId: "semi", severity: 2, message: "Missing semicolon.", line: 1, column: 5 }] }])))[0].severity, "error");
const bin = { eslint: "/g/eslint", oxlint: "/g/oxlint", go: "/g/go" };
assert.equal(choose("/p/src/a.tsx", new Map([["eslint.config.js", "/p"]]), bin).name, "ESLint");
assert.equal(choose("/p/src/a.tsx", new Map([[".oxlintrc.json", "/p"], ["eslint.config.js", "/p"]]), bin).name, "Oxlint");
assert.deepEqual(choose("/m/pkg/a.go", new Map([["go.mod", "/m"]]), bin).args, ["vet", "./pkg"]);
assert.equal(choose("/p/README.md", new Map(), bin), null);
console.log("parsers ok");

const [file, root] = process.argv.slice(2);
if (file) {
  const exec = async (cmd, args, { cwd } = {}) => {
    const r = spawnSync(cmd, args, { cwd, encoding: "utf8", maxBuffer: 8 << 20 });
    return { code: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
  };
  console.time("lint");
  console.log(JSON.stringify(await lint(exec, file, root ?? "/"), null, 1).slice(0, 1500));
  console.timeEnd("lint");
}

const { tokenize } = await import("./tokens.js");
const kinds = (src, ext = "ts") => tokenize(src, ext).map((l) => l.filter(([s]) => s.trim()).map(([s, k]) => `${s.trim()}:${k}`));
assert.deepEqual(kinds("const x = foo(1); // hi")[0], ["const:keyword", "x:text", "=:operator", "foo:function", "(:text", "1:number", ");:text", "// hi:comment"]);
assert.deepEqual(kinds("a = `x\ny` + 'z'").map((l) => l.map((t) => t.split(":")[1])), [["text", "operator", "string"], ["string", "operator", "string"]]);
assert.deepEqual(kinds("/* a\nb */ Foo")[1], ["b */:comment", "Foo:type"]);
assert.deepEqual(kinds("x = 1 # note", "py")[0], ["x:text", "=:operator", "1:number", "# note:comment"]);
console.log("tokens ok");

const withDaemon = choose("/p/src/a.tsx", new Map([["eslint.config.js", "/p"], ["node_modules/.bin/eslint", "/p"]]), { node: "/n/node" }, "/d/eslintd.mjs");
assert.deepEqual([withDaemon.cmd, withDaemon.args, withDaemon.fallback.cmd], ["/n/node", ["/d/eslintd.mjs", "/p", "/p", "/p/src/a.tsx"], "/p/node_modules/.bin/eslint"]);
assert.equal(choose("/p/src/a.tsx", new Map([["eslint.config.js", "/p"], ["node_modules/.bin/eslint", "/p"]]), { node: "/n/node" }).cmd, "/p/node_modules/.bin/eslint");
console.log("daemon plan ok");

// Runs the project's own linter on one file and returns its problems.

const ESLINT_CONFIGS = ["eslint.config.js", "eslint.config.mjs", "eslint.config.cjs", "eslint.config.ts", "eslint.config.mts",
  ".eslintrc", ".eslintrc.js", ".eslintrc.cjs", ".eslintrc.json", ".eslintrc.yml", ".eslintrc.yaml"];
const MARKERS = [
  "node_modules/.bin/oxlint", ".oxlintrc.json", "oxlint.json",
  "node_modules/.bin/biome", "biome.json", "biome.jsonc",
  "node_modules/.bin/eslint", ...ESLINT_CONFIGS, "package.json",
  "go.mod", ".venv/bin/ruff", "venv/bin/ruff", ".venv/bin/flake8", "ruff.toml", ".ruff.toml", "pyproject.toml",
  "Cargo.toml", ".swiftlint.yml", "checkstyle.xml", "config/checkstyle/checkstyle.xml",
];
const TOOLS = "node oxlint biome eslint golangci-lint go ruff flake8 cargo swiftlint ktlint checkstyle";
const SCAN = `d=$1; stop=$2; shift 2
for t in ${TOOLS}; do p=$(command -v "$t") && printf 'bin\\t%s\\t%s\\n' "$t" "$p"; done
while :; do
  for n in "$@"; do [ -e "$d/$n" ] && printf 'has\\t%s\\t%s\\n' "$n" "$d"; done
  { [ "$d" = "$stop" ] || [ "$d" = / ] || [ -z "$d" ]; } && break
  d=\${d%/*}; [ -z "$d" ] && d=/
done; exit 0`;

const dirname = (p) => p.slice(0, p.lastIndexOf("/")) || "/";

export function choose(file, has, bin, daemon) {
  const ext = (file.match(/\.([^./]+)$/)?.[1] ?? "").toLowerCase();
  const near = (...names) => names.map((n) => has.get(n) && { dir: has.get(n), name: n })
    .filter(Boolean).sort((a, b) => b.dir.length - a.dir.length)[0];
  const local = (tool, path) => { const d = has.get(path); return d ? `${d}/${path}` : bin[tool]; };
  const dir = dirname(file);

  if (/^[mc]?[jt]sx?$|^(vue|svelte|astro)$/.test(ext)) {
    const ox = near(".oxlintrc.json", "oxlint.json"), oxlint = local("oxlint", "node_modules/.bin/oxlint");
    if (ox && oxlint) return { name: "Oxlint", cmd: oxlint, args: ["--format", "github", file], cwd: ox.dir, parse: github };
    const bio = near("biome.json", "biome.jsonc"), biome = local("biome", "node_modules/.bin/biome");
    if (bio && biome) return { name: "Biome", cmd: biome, args: ["lint", "--reporter=github", file], cwd: bio.dir, parse: github };
    const es = near(...ESLINT_CONFIGS), eslint = local("eslint", "node_modules/.bin/eslint");
    if (es && eslint) {
      const plain = { name: "ESLint", cmd: eslint, args: ["--format", "json", "--no-warn-ignored", file], cwd: es.dir, parse: eslintJson };
      const modules = has.get("node_modules/.bin/eslint");
      return daemon && bin.node && modules ? { ...plain, cmd: bin.node, args: [daemon, modules, es.dir, file], warm: [daemon, modules, es.dir], fallback: plain } : plain;
    }
    if (oxlint) return { name: "Oxlint", cmd: oxlint, args: ["--format", "github", file], cwd: near("package.json")?.dir ?? dir, parse: github };
    return { missing: "No ESLint, Oxlint or Biome set up for this project" };
  }
  if (ext === "go") {
    const mod = has.get("go.mod") ?? dir, pkg = "." + dir.slice(mod.length);
    if (bin["golangci-lint"]) return { name: "golangci-lint", cmd: bin["golangci-lint"], args: ["run", pkg], cwd: mod, parse: text };
    if (bin.go) return { name: "go vet", cmd: bin.go, args: ["vet", pkg], cwd: mod, parse: text };
    return { missing: "Go isn't installed" };
  }
  if (ext === "py") {
    const ruff = local("ruff", ".venv/bin/ruff") ?? local("ruff", "venv/bin/ruff"), cwd = near("ruff.toml", ".ruff.toml", "pyproject.toml")?.dir ?? dir;
    if (ruff) return { name: "Ruff", cmd: ruff, args: ["check", "--output-format", "github", file], cwd, parse: github };
    const flake8 = local("flake8", ".venv/bin/flake8");
    if (flake8) return { name: "flake8", cmd: flake8, args: [file], cwd, parse: text };
    return { missing: "Install Ruff to lint Python" };
  }
  if (ext === "rs") {
    if (bin.cargo && has.get("Cargo.toml")) return { name: "Clippy", cmd: bin.cargo, args: ["clippy", "--quiet", "--message-format", "short"], cwd: has.get("Cargo.toml"), parse: text };
    return { missing: "Install Rust (cargo clippy) to lint Rust" };
  }
  if (ext === "swift") {
    if (bin.swiftlint) return { name: "SwiftLint", cmd: bin.swiftlint, args: ["lint", "--quiet", "--reporter", "github-actions-logging", file], cwd: has.get(".swiftlint.yml") ?? dir, parse: github };
    return { missing: "Install SwiftLint to lint Swift" };
  }
  if (ext === "kt" || ext === "kts") {
    if (bin.ktlint) return { name: "ktlint", cmd: bin.ktlint, args: ["--reporter=plain", file], cwd: dir, parse: text };
    return { missing: "Install ktlint to lint Kotlin" };
  }
  if (ext === "java") {
    const cfg = near("checkstyle.xml", "config/checkstyle/checkstyle.xml");
    if (bin.checkstyle && cfg) return { name: "Checkstyle", cmd: bin.checkstyle, args: ["-c", `${cfg.dir}/${cfg.name}`, file], cwd: cfg.dir, parse: text };
    return { missing: "Install Checkstyle and add a checkstyle.xml to lint Java" };
  }
  return null;
}

const level = (s) => /^(error|fatal|err)/i.test(s) ? "error" : /^(warn)/i.test(s) ? "warning" : "info";

export function eslintJson(out) {
  return JSON.parse(out.stdout).flatMap((f) => f.messages.map((m) => ({ file: f.filePath,
    line: m.line ?? 1, col: m.column ?? 1, endLine: m.endLine, endCol: m.endColumn,
    severity: m.fatal || m.severity === 2 ? "error" : "warning", message: m.message, rule: m.ruleId ?? "" })));
}

const unescape = (s) => s.replace(/%0D/g, "\r").replace(/%0A/g, "\n").replace(/%3A/g, ":").replace(/%2C/g, ",").replace(/%25/g, "%");

export function github(out) {
  return `${out.stdout}\n${out.stderr}`.split("\n").flatMap((l) => {
    const m = l.match(/^::(error|warning|notice)\s*([^:]*)::(.*)$/);
    if (!m) return [];
    const p = Object.fromEntries(m[2].split(",").map((kv) => kv.split("=")).filter((kv) => kv.length === 2).map(([k, v]) => [k.trim(), unescape(v)]));
    return [{ file: p.file, line: +p.line || 1, col: +p.col || 1, endLine: +p.endLine || undefined, endCol: +p.endColumn || undefined,
      severity: level(m[1]), message: unescape(m[3]), rule: p.title ?? "" }];
  });
}

export function text(out) {
  return `${out.stdout}\n${out.stderr}`.split("\n").flatMap((l) => {
    const m = l.match(/^(?:\[(\w+)\]\s*)?(?:vet:\s*)?(\S[^:]*?):(\d+):(?:(\d+):)?\s*(?:(error|warning|warn|note|info)(?:\[[^\]]*\])?:\s*)?(.+)$/i);
    if (!m) return [];
    const rule = m[6].match(/\s\(([\w-]+)\)$|\s\[([\w.-]+)\]$/);
    return [{ file: m[2], line: +m[3], col: +(m[4] ?? 1), severity: level(m[5] ?? m[1] ?? "warning"),
      message: rule ? m[6].slice(0, rule.index) : m[6], rule: rule ? rule[1] ?? rule[2] : "" }];
  });
}

const same = (reported, file, cwd) => !reported || reported === file
  || (!reported.startsWith("/") && (`${cwd}/${reported.replace(/^\.\//, "")}` === file || file.endsWith(`/${reported.replace(/^\.\//, "")}`)));

// Herdr's own PATH comes from a login shell; nvm, pyenv and friends usually load only in interactive ones.
const shellPaths = new Map();
function shellPath(exec, on) {
  const key = on ?? "";
  if (!shellPaths.has(key)) shellPaths.set(key, exec("sh", ["-c", 'exec "${SHELL:-/bin/sh}" -ilc "$1" </dev/null', "sh", "printf '__PATH__%s__PATH__' \"$PATH\""], { on, timeout: 15000 })
    .then((r) => r.stdout.match(/__PATH__(.*?)__PATH__/)?.[1] || null, () => null)
    .then((p) => { if (!p) shellPaths.delete(key); return p; }));
  return shellPaths.get(key);
}

async function setup(exec, file, root, on, daemon) {
  const path = await shellPath(exec, on);
  const run = (cmd, args, opts) => path ? exec("env", [`PATH=${path}`, cmd, ...args], opts) : exec(cmd, args, opts);
  const scan = await run("sh", ["-c", SCAN, "scan", dirname(file), root, ...MARKERS], { on, timeout: 10000 });
  const has = new Map(), bin = {};
  for (const l of scan.stdout.split("\n")) {
    const [kind, a, b] = l.split("\t");
    if (kind === "bin") bin[a] = b;
    else if (kind === "has" && !has.has(a)) has.set(a, b);
  }
  return { run, plan: choose(file, has, bin, daemon) };
}

// Starts a project's ESLint server early, so the first file opened lints fast. `daemon`: eslintd.mjs, local only.
export async function warm(exec, root, on, daemon) {
  const { run, plan } = await setup(exec, `${root}/index.ts`, root, on, daemon);
  if (plan?.warm) await run(plan.cmd, plan.warm, { cwd: plan.cwd, on, timeout: 60000 });
}

export async function lint(exec, file, root, on, daemon) {
  const { run, plan: first } = await setup(exec, file, root, on, daemon);
  let plan = first;
  if (!plan?.cmd) return plan;
  let out = await run(plan.cmd, plan.args, { cwd: plan.cwd, on, timeout: 180000 });
  if (plan.fallback && out.code !== 0) { plan = plan.fallback; out = await run(plan.cmd, plan.args, { cwd: plan.cwd, on, timeout: 180000 }); }
  let problems;
  try { problems = plan.parse(out).filter((p) => same(p.file, file, plan.cwd)); }
  catch { problems = []; }
  if (!problems.length && out.code !== 0) {
    const why = (out.stderr || out.stdout).trim().split("\n").slice(0, 4).join("\n");
    if (why) return { name: plan.name, error: why };
  }
  const rank = { error: 0, warning: 1, info: 2 };
  return { name: plan.name, problems: problems.sort((a, b) => rank[a.severity] - rank[b.severity] || a.line - b.line || a.col - b.col) };
}

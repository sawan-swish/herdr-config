// Every file and folder under the panel's folder, and a name search over them.
const LIST = [
  "if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then",
  "  git -c core.quotepath=off ls-files --cached --others --exclude-standard",
  "else",
  "  find . -maxdepth 8 \\( -name .git -o -name node_modules -o -name .venv -o -name target -o -name dist -o -name build \\) -prune -o -type f -print | sed 's|^\\./||'",
  "fi | head -n 50000",
].join("\n");

export async function listAll(exec, cwd, on) {
  const r = await exec("sh", ["-c", LIST], { cwd, on, timeout: 20000 });
  const files = [...new Set(r.stdout.split("\n").filter(Boolean))];
  const dirs = new Set();
  for (const f of files) for (let i = f.indexOf("/"); i !== -1; i = f.indexOf("/", i + 1)) dirs.add(f.slice(0, i));
  return [...[...dirs].map((path) => ({ path, dir: true })), ...files.map((path) => ({ path, dir: false }))];
}

function subsequence(text, q) {
  let i = 0;
  for (const c of text) if (c === q[i] && ++i === q.length) return true;
  return false;
}

// Name matches first (exact, prefix, anywhere), then path matches, then letters in order.
export function search(items, query, limit = 200) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits = [], seen = new Set();
  for (const it of items) {
    const p = it.path.toLowerCase(), base = p.slice(p.lastIndexOf("/") + 1);
    const score = base === q ? 0 : base.startsWith(q) ? 1 : base.includes(q) ? 2 : p.includes(q) ? 3 : -1;
    if (score >= 0) { hits.push([score, it]); seen.add(it); }
  }
  if (hits.length < 50 && !q.includes(" ")) {
    for (const it of items) if (!seen.has(it) && subsequence(it.path.toLowerCase(), q)) hits.push([4, it]);
  }
  hits.sort((a, b) => a[0] - b[0] || a[1].path.length - b[1].path.length || a[1].path.localeCompare(b[1].path));
  return hits.slice(0, limit).map(([, it]) => it);
}

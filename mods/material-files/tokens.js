// Line-by-line syntax tokens: [text, kind]. Good enough for C-like and #-comment languages.
export const COLOR = { keyword: "#f47067", operator: "#f47067", string: "#96d0ff", comment: "#768390", function: "#dcbdfb",
  type: "#f69d50", number: "#6cb6ff", constant: "#6cb6ff", text: "#adbac7" };
const KEYWORDS = new Set(`abstract as async await break case catch chan class const continue data declare def default defer del
  do elif else enum except export extends final finally fn for from func fun go goto guard if impl implements import in infer
  instanceof interface is keyof lambda let match mod module mut namespace new not object of or and override package pass private
  protected pub public raise range readonly return satisfies sealed select static struct super switch this self Self throw throws
  trait try type typeof unsafe use val var void when where while with yield protocol extension init some any`.split(/\s+/));
const CONSTANTS = new Set("true false null undefined nil None True False NaN Infinity iota".split(" "));
const HASH = /^(py|rb|sh|bash|zsh|fish|ya?ml|toml|r|pl|ex|exs|conf|ini|cfg|nix|tf|mk|cmake|dockerfile|gitignore|env)$/i;
const OPERATOR = /^(=>|===|!==|==|!=|<=|>=|&&|\|\||\?\?|\+\+|--|[-+*/%=!&|^~?])/;

function close(line, from, q) {
  for (let j = from; j < line.length; j++) {
    if (line[j] === "\\") j++;
    else if (line.startsWith(q, j)) return j;
  }
  return -1;
}

export function tokenize(text, ext) {
  const hash = HASH.test(ext), out = [];
  let open = null;
  for (const line of text.split("\n").map((l) => l.replace(/\r$/, "").replace(/\t/g, "  "))) {
    const toks = [], push = (s, k) => { if (!s) return; const last = toks[toks.length - 1]; if (last?.[1] === k) last[0] += s; else toks.push([s, k]); };
    let i = 0;
    while (i < line.length) {
      if (open) {
        const end = open === "*/" ? line.indexOf("*/", i) : close(line, i, open), kind = open === "*/" ? "comment" : "string";
        if (end < 0) { push(line.slice(i), kind); i = line.length; }
        else { push(line.slice(i, end + open.length), kind); i = end + open.length; open = null; }
        continue;
      }
      const rest = line.slice(i), c = line[i];
      if (hash ? c === "#" : rest.startsWith("//")) { push(rest, "comment"); break; }
      if (!hash && rest.startsWith("/*")) { push("/*", "comment"); i += 2; open = "*/"; continue; }
      const q = rest.startsWith('"""') || rest.startsWith("'''") ? rest.slice(0, 3) : c === '"' || c === "'" || c === "`" ? c : null;
      if (q) {
        push(q, "string"); i += q.length;
        const end = close(line, i, q);
        if (end < 0) { push(line.slice(i), "string"); i = line.length; if (q.length === 3 || q === "`") open = q; }
        else { push(line.slice(i, end + q.length), "string"); i = end + q.length; }
        continue;
      }
      let m;
      if ((m = rest.match(/^\d[\w.]*/))) { push(m[0], "number"); i += m[0].length; continue; }
      if ((m = rest.match(/^[A-Za-z_$][\w$]*/))) {
        const w = m[0], after = line.slice(i + w.length).match(/^\s*(.)/)?.[1];
        push(w, KEYWORDS.has(w) ? "keyword" : CONSTANTS.has(w) ? "constant" : after === "(" ? "function" : /^[A-Z]/.test(w) ? "type" : "text");
        i += w.length; continue;
      }
      if ((m = rest.match(OPERATOR))) { push(m[0], "operator"); i += m[0].length; continue; }
      push(c, "text"); i++;
    }
    out.push(toks);
  }
  return out;
}


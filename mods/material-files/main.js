// A lazy file browser for the focused pane's folder, with bounded read-only previews.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Input, InputState, ScrollHandle } from "gpui-base";
import { spaces, panes, focused, exec, readTextFile, watchFolder, theme, settings, window, notify, appHome, checking } from "herdr";
import ICONS from "./icons.js";
import { lint, warm } from "./lint.js";

const eslintDaemon = (on) => on ? null : `${appHome()}/mods/material-files/eslintd.mjs`;
import { CodeView, SEVERITY } from "./codeview.js";
import { listAll, search } from "./search.js";


function iconFor(name, dir, open) {
  const n = name.toLowerCase();
  if (dir) return (open ? ICONS.folderNamesExpanded : ICONS.folderNames)[n] ?? (open ? "folder-open" : "folder");
  if (ICONS.fileNames[n]) return ICONS.fileNames[n];
  for (let i = n.indexOf("."); i !== -1; i = n.indexOf(".", i + 1)) {
    const hit = ICONS.fileExtensions[n.slice(i + 1)];
    if (hit) return hit;
  }
  return "file";
}

// The panels share data in one VM, but their host tasks belong to separate copies.
const scans = globalThis[Symbol.for("herdr.repoStatus.v2")] ??= new Map();

async function repoStatus(root, on, { after, visiting, urgent, allowInactive }, cx, current) {
  const repo = JSON.stringify([on, root]), now = Date.now();
  for (const [key, scan] of scans) {
    if (scan.pollAt <= now || (!scan.pollAt && scan.task.is_done())) scans.delete(key);
  }
  while (current()) {
    let scan = scans.get(repo);
    const pending = scan && !scan.pollAt && !scan.task.is_done();
    const reusable = scan?.status?.code === 0 && Date.now() < scan.pollAt
      && (scan.started >= after || (!urgent && Date.now() < scan.watchAt));
    if (!reusable && (!pending || (visiting && scan.started !== undefined && scan.started < after))) {
      if (!allowInactive && window()?.active === false) return null;
      const next = {};
      next.task = cx.spawn(async cx => {
        await cx.sleep(25); // Let both listeners for a watch batch join before starting Git.
        if (!allowInactive && window()?.active === false) return;
        next.started = Date.now();
        try {
          next.status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: root, on });
        } catch (error) {
          next.error = error;
        } finally {
          const finished = Date.now(), duration = finished - next.started;
          const delay = duration < 500 ? 0 : Math.min(60000, 5 * duration);
          next.watchAt = finished + delay;
          next.pollAt = finished + Math.max(10000, delay);
          if (next.status?.code !== 0 && scans.get(repo) === next) scans.delete(repo);
        }
      });
      scans.set(repo, next);
      scan = next;
    }
    // Resume through our own host task, so another copy's close cannot cancel our follow-up work.
    while (current() && !scan.pollAt && !scan.task.is_done()) await cx.sleep(50);
    if (!current()) return null;
    if (!scan.pollAt) continue; // The scanning copy closed or reloaded.
    return scan;
  }
  return null;
}

function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on, space: space?.id };
}
const key = () => JSON.stringify(location());
const PER_FOLDER = 500, TOTAL = 5000;

async function directory(path, on) {
  const windowsDirectory = async () => {
    // Windows PowerShell otherwise uses the console code page; exec decodes UTF-8.
    // Links keep directory attributes even when dangling; check their target.
    // Other reparse points (OneDrive's folders) have no LinkType and are folders.
    // PowerShell reads curly single quotes as quotes too, so they're doubled like '.
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + path.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return Array.isArray(result) ? result : [result];
  };
  if (!on && window()?.platform === "windows") return windowsDirectory();
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  let r;
  try { r = await exec("sh", ["-c", script, "files", path], { on }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windowsDirectory();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

export default class Files extends View {
  init(_props, cx) {
    this.saved = new Map();
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set(); this.marks = {};
    this.treeScroll = ScrollHandle.new();
    this.query = InputState.new({ placeholder: "Search files and folders" });
    this.query.on("change", (_e, cx) => this.find(cx));
    this.query.on("submit", (_e, cx) => { const r = this.results?.[this.pick ?? 0]; if (r) this.open(r, cx); });
    this.refresh(cx);
    cx.timer.every(500, cx => this.refreshIfDue(cx));
  }

  refreshIfDue(cx) {
    const active = window()?.active !== false, context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!context) return;
    if (refocused && (context.dirtyAt || !context.watch)) context.catchUp = true;
    if (!active || this.loading) return;
    const now = Date.now();
    if (context.catchUp || (context.dirtyAt && now >= context.watchAt) || now >= context.pollAt) this.refresh(cx);
  }

  watch(root, context, cx) {
    if (context.on || context.watch?.root === root) return;
    context.watch?.pending?.cancel();
    const watch = { root };
    context.watch = watch;
    cx.spawn(async cx => {
      try {
        while (this.context === context && context.watch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          if (paths.length && context.watch === watch && this.current(context)) {
            context.dirtyAt = Date.now() + 1;
            this.refreshIfDue(cx);
          }
        }
      } catch {
        if (context.watch === watch) context.watch = null;
      }
    });
  }

  current(context) {
    return this.context === context && key() === context.key;
  }

  async loadFolder(path, context) {
    const { on, cwd: root } = context;
    const entries = await directory(path ? `${root}/${path}` : root, on);
    if (!this.current(context) || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  refresh(cx) {
    const { cwd, on } = location(), next = key();
    const visiting = next !== this.context?.key;
    if (visiting) {
      if (this.context) {
        this.saved.set(this.context.key, { folders: this.folders, file: this.file });
        this.context.watch?.pending?.cancel();
      }
      const saved = this.saved.get(next);
      this.context = { key: next, cwd, on, dirtyAt: 0 }; this.root = cwd; this.on = on; this.entries = new Map(); this.folders = new Set(saved?.folders);
      if (cwd && !on && !checking()) warm(exec, cwd, on, eslintDaemon(on)).catch(() => {});
      this.pending = new Set(); this.marks = {}; this.show(null); this.error = null; this.limited = false;
      this.index = null; this.results = null; this.highlight = null;
      if (this.query?.value()) this.query.set_value("");
      this.loading = false;
      if (saved?.file) this.show(saved.file, cx);
    }
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    if (this.loading) return;
    if (context.catchUp && !context.dirtyAt) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: visiting || context.catchUp,
      allowInactive: visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    this.loading = true;
    this.limited = false;
    cx.spawn(async cx => {
      try {
        this.watch(cwd, context, cx);
        const dirtyAtListing = context.dirtyAt;
        for (const path of ["", ...this.folders]) {
          if (!this.current(context)) return;
          await this.loadFolder(path, context);
        }
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
        if (!this.current(context)) return;
        const marks = {};
        let covered = dirtyAtListing;
        if (top?.code === 0) {
          const root = top.stdout.trim();
          const scan = await repoStatus(root, on, request, cx, () => this.context === context);
          if (!scan || !this.current(context)) return;
          const { status, started, pollAt, watchAt } = scan;
          context.lastStatus = started;
          context.pollAt = pollAt;
          context.watchAt = watchAt;
          covered = Math.min(dirtyAtListing, started);
          if (request.urgent && request.after > started) context.catchUp = true;
          if (status?.code === 0) for (const entry of status.stdout.split("\0").filter(Boolean).slice(0, TOTAL)) {
            const xy = entry.slice(0, 2);
            marks[`${root}/${entry.slice(3)}`] = xy === "??" || xy.includes("A") ? "A" : xy.includes("U") ? "U" : xy.includes("D") ? "D" : "M";
          }
        } else {
          context.watchAt = Date.now();
        }
        if (!this.current(context)) return;
        if (context.dirtyAt <= covered) context.dirtyAt = 0;
        this.marks = marks; this.error = null;
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) this.loading = false;
        cx.notify();
      }
    });
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(path + "/")) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else {
      this.folders.add(path);
      if (!this.entries.has(path) && !this.pending.has(path)) {
        const context = this.context;
        this.pending.add(path);
        cx.spawn(async cx => {
          try { await this.loadFolder(path, context); }
          catch (e) { if (this.current(context)) this.error = String(e); }
          finally { if (this.context === context) this.pending.delete(path); cx.notify(); }
        });
      }
    }
    cx.notify();
  }

  show(path, cx) {
    this.code?.release(); this.code = null; this.file = path; this.fileError = null; this.lint = null;
    if (!path || !cx) return;
    const context = this.context, root = this.root, on = this.on;
    cx.spawn(async cx => {
      let code;
      try {
        const text = await readTextFile(`${root}/${path}`, { on });
        if (this.file !== path || !this.current(context)) return;
        if (text === null) { this.fileError = "This file is no longer available"; return; }
        if (text.includes("\0")) { this.fileError = "Binary file · no text preview"; return; }
        const ext = path.includes(".") ? path.split(".").pop() : "txt";
        this.text = text.length > 400000 ? text.slice(0, 400000) + "\n… (file truncated)" : text;
        code = this.code = new CodeView(this.text, ext);
        code.minimapPaths();
      } catch { if (this.file === path && this.current(context)) this.fileError = "Cannot preview this file (binary, too large, or unreadable)"; }
      finally { cx.notify(); }
      if (!code) return;
      this.lint = { running: true }; cx.notify();
      const result = await lint(exec, `${root}/${path}`, root, on, eslintDaemon(on)).catch((e) => ({ name: "Linter", error: String(e) }));
      if (this.code === code) { this.lint = result; code.setProblems(result?.problems ?? []); cx.notify(); }
    });
  }

  // The whole tree's names, listed once per folder and again when older than 15s.
  find(cx) {
    const q = this.query.value(), context = this.context;
    this.pick = 0;
    if (!q.trim()) { this.results = null; cx.notify(); return; }
    this.results = this.index?.context === context && this.index.items ? search(this.index.items, q) : this.results ?? [];
    if (this.index?.context === context && (this.index.loading || Date.now() - this.index.at < 15000)) { cx.notify(); return; }
    const index = this.index = { context, loading: true, at: Date.now(), items: this.index?.context === context ? this.index.items : null };
    cx.spawn(async cx => {
      try { index.items = await listAll(exec, context.cwd, context.on); }
      catch (e) { index.error = String(e); index.items ??= []; }
      finally {
        index.loading = false; index.at = Date.now();
        if (this.index === index && this.query.value().trim()) this.results = search(index.items, this.query.value());
        cx.notify();
      }
    });
    cx.notify();
  }

  open(item, cx) {
    if (!item.dir) return this.show(item.path, cx);
    this.query.set_value(""); this.results = null;
    const context = this.context, parts = item.path.split("/");
    cx.spawn(async cx => {
      for (let i = 1; i <= parts.length; i++) {
        const folder = parts.slice(0, i).join("/");
        if (!this.current(context)) return;
        this.folders.add(folder);
        if (!this.entries.has(folder)) { try { await this.loadFolder(folder, context); } catch {} }
      }
      this.highlight = this.reveal = item.path;
      cx.notify();
    });
    cx.notify();
  }

  searchBar(t) {
    const q = this.query.value();
    return h_flex().id("files-search").h(40).flex_none().px(8).items_center().border_b(1).border_color(t.border)
      .on_key_down((e, cx) => {
        const n = this.results?.length ?? 0;
        if (e.key === "escape" && q) this.query.set_value("");
        else if (e.key === "down" && n) this.pick = Math.min(n - 1, (this.pick ?? 0) + 1);
        else if (e.key === "up" && n) this.pick = Math.max(0, (this.pick ?? 0) - 1);
        else return;
        cx.stop_propagation(); cx.notify();
      })
      .child(h_flex().flex_1().h(28).px(8).gap(6).items_center().rounded(7).border_1().border_color(t.border).bg(t.input)
        .child(div().text_size(12).text_color(t.dim).child("⌕"))
        .child(Input.new(this.query).flex_1().h_full().text_size(13).text_color(t.foreground))
        .when(Boolean(q), el => el.child(div().id("files-search-clear").px(4).rounded(4).cursor_pointer().text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { this.query.set_value(""); cx.notify(); }).child("✕"))));
  }

  resultRows(t) {
    const index = this.index, results = this.results ?? [];
    if (!results.length) return [div().p(8).text_size(12).text_color(t.dim).child(index?.loading ? "Searching…" : index?.error || "No matches")];
    return results.map((r, i) => {
      const cut = r.path.lastIndexOf("/"), name = r.path.slice(cut + 1), dir = cut > 0 ? r.path.slice(0, cut) : "";
      return h_flex().id(`find-${r.path}`).h(30).flex_none().px(8).gap(7).items_center().rounded(7).cursor_pointer()
        .when(i === (this.pick ?? 0), el => el.bg(t.selected)).hover(s => s.bg(t.hover))
        .on_click((_e, cx) => this.open(r, cx))
        .child(image(`mods/material-files/icons/${iconFor(name, r.dir, false)}.svg`).size(16).flex_none())
        .child(div().flex_none().max_w(200).truncate().child(name))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(dir));
    });
  }

  openInZed() {
    const at = (p) => this.on ? `ssh://${this.on}${p}` : p;
    const args = [at(this.root), ...(this.file ? [at(`${this.root}/${this.file}`)] : [])];
    exec("zed", args).then((r) => r.code !== 0 && notify({ title: "Couldn't open Zed", body: (r.stderr || r.stdout).trim(), level: "error" }),
      (e) => notify({ title: "Couldn't open Zed", body: String(e), level: "error" }));
  }

  lintView(t) {
    const L = this.lint, ps = L.problems ?? [];
    const errors = ps.filter((p) => p.severity === "error").length, others = ps.length - errors;
    const summary = L.running ? "Linting…" : L.missing ?? (L.error ? "failed" : !ps.length ? "No problems"
      : [errors && `${errors} error${errors > 1 ? "s" : ""}`, others && `${others} warning${others > 1 ? "s" : ""}`].filter(Boolean).join(" · "));
    const collapsed = localStorage.getItem("lintOpen") !== "1";
    return v_flex().flex_none().border_t(1).border_color(t.border).text_size(12)
      .child(h_flex().id("lint-header").h(30).px(12).gap(8).items_center().cursor_pointer()
        .on_click((_e, cx) => { localStorage.setItem("lintOpen", collapsed ? "1" : "0"); cx.notify(); })
        .child(svg(`mods/material-files/chevron-${collapsed ? "right" : "down"}.svg`).size(12).flex_none().text_color(t.dim))
        .when(L.running, (e) => e.child(div().text_color(t.accent).frames(["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"], 90)))
        .when(Boolean(L.name), (e) => e.child(div().font_semibold().child(L.name)))
        .child(div().flex_1().min_w(0).truncate().text_color(L.error ? SEVERITY.error : !L.running && !L.missing && !ps.length ? "#57ab5a" : t.dim).child(summary))
        .when(!L.running, (e) => e.child(div().id("lint-rerun").px(6).rounded(5).cursor_pointer().text_color(t.muted).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { cx.stop_propagation(); this.show(this.file, cx); cx.notify(); }).child("↻"))))
      .when(!collapsed && Boolean(L.error), (e) => e.child(div().px(12).pb(8).max_h(80).overflow_hidden().text_size(11).text_color(t.dim).child(L.error)))
      .when(!collapsed && ps.length > 0, (e) => e.child(v_flex().id("lint-list").max_h(180).overflow_y_scrollbar().pb(4).children(ps.map((p, i) =>
        h_flex().id(`lint-${i}`).h(24).flex_none().px(12).gap(8).items_center().cursor_pointer().hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { this.code?.goTo(p.line); cx.notify(); })
          .child(div().text_size(9).text_color(SEVERITY[p.severity]).child("●"))
          .child(div().w(52).flex_none().text_color(t.dim).child(`${p.line}:${p.col}`))
          .child(div().flex_1().min_w(0).truncate().child(p.message.replace(/\s*\n\s*/g, " ")))
          .when(Boolean(p.rule), (e) => e.child(div().max_w(140).flex_none().truncate().text_color(t.dim).child(p.rule)))))));
  }

  rows(prefix, depth, out, t) {
    if (out.length >= TOTAL || depth > 40) return out;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path), mark = this.marks[`${this.root}/${path}`];
      if (path === this.reveal) { this.treeScroll.scroll_to_item(out.length); this.reveal = null; }
      out.push(h_flex().id(`file-${path}`).h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().rounded(7).cursor_pointer()
        .when(path === this.highlight, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
        .on_click((_e, cx) => { this.highlight = null; entry.dir ? this.toggle(path, cx) : this.show(path, cx); })
        .child(entry.dir ? svg(`mods/material-files/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim) : div().w(12).flex_none())
        .child(image(`mods/material-files/icons/${iconFor(entry.name, entry.dir, open)}.svg`).size(16).flex_none())
        .child(div().flex_1().min_w(0).truncate().child(entry.name))
        .when(Boolean(mark), el => el.child(div().text_size(11).text_color(mark === "A" ? t.ansi2 : mark === "D" || mark === "U" ? t.ansi1 : t.blocked).child(mark))));
      if (entry.dir && open) this.rows(path, depth + 1, out, t);
    }
    return out;
  }

  render(cx) {
    if (key() !== this.context?.key) this.refresh(cx);
    else this.refreshIfDue(cx);
    const t = theme();
    const font = this.code ? settings() : null, zoom = settings().zoom ?? 1;
    return v_flex().id("files").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .when(Boolean(this.file), el => el.child(div().id("files-back").w(20).cursor_pointer().text_color(t.muted).on_click((_e, cx) => { this.show(null); cx.notify(); }).child("←")))
        .child(div().font_semibold().child("Files"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim).child(this.file ?? this.root?.split(/[\\/]/).pop() ?? ""))
        .when(Boolean(this.root), el => el.child(h_flex().id("files-zed").flex_none().h(24).px(8).gap(5).items_center().rounded(6).cursor_pointer()
          .border_1().border_color(t.border).text_size(12).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => this.openInZed())
          .child(image("mods/material-files/icons/folder-zed.svg").size(14)).child("Open in Zed"))))
      .when(!this.file && Boolean(this.root), el => el.child(this.searchBar(t)))
      .when(!this.file && this.results !== null, el => el.child(v_flex().id("files-results").flex_1().min_h(0).overflow_y_scrollbar().p(6).children(this.resultRows(t))))
      .when(!this.file && this.results === null, el => el.child(v_flex().id("files-tree").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.treeScroll).p(6).children(this.rows("", 0, [], t))
        .when(Boolean(this.error) || !this.entries.get("")?.length, el => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
        .when(this.limited, el => el.child(div().p(8).text_size(11).text_color(t.dim).child("File list limited to 500 entries per folder and 5,000 total")))))
      .when(Boolean(this.file), el => el.child(this.code
        ? this.code.render(t, font, zoom, cx)
        : div().p(12).text_color(t.dim).child(this.fileError || "Loading file…")))
      .when(Boolean(this.file && this.lint), el => el.child(this.lintView(t)));
  }
}

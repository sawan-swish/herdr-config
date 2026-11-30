// A read-only code view drawn line by line, so lint problems can show inline, plus a minimap.
import { div, PathBuilder } from "gpui-kit";
import { h_flex, v_virtual_list, VirtualListScrollHandle, Scrollbar } from "gpui-base";
import { tokenize, COLOR } from "./tokens.js";

export const SEVERITY = { error: "#e5534b", warning: "#c69026", info: "#6cb6ff" };
const RANK = { error: 0, warning: 1, info: 2 };
let views = 0;
const MINI_LINE = 2, MINI_BAR = 1.5, MINI_COLS = 120;

export class CodeView {
  constructor(text, ext) {
    this.raw = text.split("\n");
    this.lines = tokenize(text, ext);
    this.longest = Math.max(1, ...this.raw.map((l) => l.replace(/\t/g, "  ").length));
    this.id = `code-${++views}`;
    this.scroll = VirtualListScrollHandle.new();
    this.byLine = new Map();
    this.paths = null; this.miniH = 0; this.focusLine = 0;
  }

  release() { this.scroll.release(); }

  setProblems(problems) {
    this.byLine = new Map();
    for (const p of problems) {
      for (let l = p.line; l <= Math.min(p.endLine ?? p.line, p.line + 50); l++) {
        if (!this.byLine.has(l)) this.byLine.set(l, []);
        this.byLine.get(l).push(p);
      }
    }
    for (const ps of this.byLine.values()) ps.sort((a, b) => RANK[a.severity] - RANK[b.severity]);
  }

  goTo(line) { this.focusLine = line; this.scroll.scroll_to_item(Math.max(0, line - 1), "center"); }

  // The column, after tabs became two spaces.
  col(line, col) { const before = (this.raw[line - 1] ?? "").slice(0, Math.max(0, col - 1)); return before.length + (before.match(/\t/g)?.length ?? 0); }

  spans(n) {
    const out = [];
    for (const p of this.byLine.get(n) ?? []) {
      const start = p.line === n ? this.col(n, p.col) : 0;
      const end = (p.endLine ?? p.line) === n && p.endCol ? this.col(n, p.endCol) : Infinity;
      out.push([start, Math.max(end, start + 1), SEVERITY[p.severity]]);
    }
    return out;
  }

  code(n) {
    const spans = this.spans(n), parts = [];
    let col = 0;
    for (const [text, kind] of this.lines[n - 1] ?? []) {
      const cuts = new Set([0, text.length]);
      for (const [s, e] of spans) { if (s > col && s < col + text.length) cuts.add(s - col); if (e > col && e < col + text.length) cuts.add(e - col); }
      const at = [...cuts].sort((a, b) => a - b);
      for (let k = 0; k + 1 < at.length; k++) {
        const piece = text.slice(at[k], at[k + 1]), mid = col + at[k];
        const mark = spans.find(([s, e]) => mid >= s && mid < e);
        parts.push(div().text_color(COLOR[kind]).when(Boolean(mark), (e) => e.border_b(2).border_color(mark[2]).bg(mark[2] + "22")).child(piece));
      }
      col += text.length;
    }
    if (!parts.length && spans.length) parts.push(div().w(6).h(2).bg(spans[0][2]));
    return parts;
  }

  row(n, t, gutter, height) {
    const ps = this.byLine.get(n), color = ps && SEVERITY[ps[0].severity], first = ps?.find((p) => p.line === n);
    return h_flex().h(height).w_full().items_center().whitespace_nowrap()
      .when(Boolean(ps), (e) => e.bg(color + "12")).when(this.focusLine === n, (e) => e.bg(t.selected))
      .child(div().w(gutter).flex_none().text_right().text_color(this.focusLine === n ? t.foreground : t.dim).child(String(n)))
      .child(div().w(16).flex_none().flex().justify_center().when(Boolean(first), (e) => e.child(div().size(6).rounded(3).bg(color))))
      .child(h_flex().flex_none().children(this.code(n)))
      .when(Boolean(first), (e) => e.child(div().ml(20).pr(12).flex_none().text_color(color).opacity(0.85)
        .child(first.message.replace(/\s*\n\s*/g, " ") + (ps.filter((p) => p.line === n).length > 1 ? `  (+${ps.filter((p) => p.line === n).length - 1} more)` : ""))));
  }

  // One filled path per token colour: 1px per character, 2px per line, like VS Code's minimap.
  // Each colour is a single polygon: every bar's outline, joined by lines walked there and back (no area),
  // so the whole minimap is a handful of native calls instead of one per token.
  minimapPaths() {
    if (this.paths) return this.paths;
    const runs = new Map();
    this.lines.forEach((tokens, i) => {
      let col = 0;
      const y = i * MINI_LINE;
      for (const [text, kind] of tokens) {
        for (const m of text.matchAll(/\S+/g)) {
          const x = col + m.index, w = Math.min(m[0].length, MINI_COLS - x);
          if (w <= 0) break;
          if (!runs.has(kind)) runs.set(kind, []);
          runs.get(kind).push(x, y, w);
        }
        col += text.length;
      }
    });
    return (this.paths = [...runs].map(([kind, r]) => {
      const points = [], back = [];
      for (let k = 0; k < r.length; k += 3) {
        const x = r[k], y = r[k + 1], w = r[k + 2];
        points.push([x, y], [x + w, y], [x + w, y + MINI_BAR], [x, y + MINI_BAR], [x, y]);
        back.push([x, y]);
      }
      back.reverse();
      return [COLOR[kind], PathBuilder.fill().add_polygon(points.concat(back), true).build()];
    }));
  }

  minimap(t, zoom, width) {
    const h = this.miniH, n = this.raw.length, tall = n * MINI_LINE;
    const content = this.scroll.content_size().height, viewport = this.scroll.viewport_size().height, offset = this.scroll.offset().y;
    const row = content / n || 1, shift = tall > h && content > viewport ? (offset / (content - viewport)) * (tall - h) : 0;
    const jump = (e, cx) => {
      if (!e.local_position || !h) return;
      this.goTo(Math.max(1, Math.min(n, Math.floor((e.local_position.y / zoom + shift) / MINI_LINE) + 1)));
      cx.notify();
    };
    const marks = [];
    for (const [ln, ps] of this.byLine) {
      if (!ps.some((p) => p.line === ln)) continue;
      const y = (ln - 1) * MINI_LINE - shift, color = SEVERITY[ps[0].severity];
      if (y < -4 || y > h) continue;
      marks.push(div().absolute().left(0).w(width).h(MINI_LINE).top(y).bg(color + "55"));
      marks.push(div().absolute().right(0).w(5).h(4).top(y - 1).bg(color));
    }
    return div().id(`${this.id}-minimap`).w(width).flex_none().h_full().relative().overflow_hidden().cursor_pointer().border_l(1).border_color(t.border)
      .on_size_change((size, cx) => { const next = size.height / zoom; if (Math.abs(next - this.miniH) > 1) { this.miniH = next; cx.notify(); } })
      .on_mouse_down("left", jump)
      .on_mouse_move((e, cx) => { if (e.pressed_button === "left") jump(e, cx); })
      .child(div().absolute().left(6).top(-shift).w(MINI_COLS).h(tall).opacity(0.8)
        .children(this.minimapPaths().map(([color, path]) => div().absolute().inset_0().child(window.paint_path(path, color)))))
      .children(marks)
      .when(content > viewport && h > 0, (e) => e.child(div().absolute().left(0).w(width).top((offset / row) * MINI_LINE - shift).h(Math.max(8, (viewport / row) * MINI_LINE)).bg("#ffffff14").border_1().border_color("#ffffff30")));
  }

  render(t, font, zoom, cx) {
    const size = font.font_size, height = Math.ceil(size * 1.6), gutter = Math.ceil(String(this.raw.length).length * size * 0.62) + 14;
    return h_flex().flex_1().min_h(0).font_family(font.font_family).text_size(size)
      .child(div().flex_1().min_w(0).h_full().relative().on_scroll_wheel((_e, cx) => cx.notify())
        .child(div().id(`${this.id}-x`).size_full().overflow_x_scrollbar()
          .child(div().w_full().min_w(this.longest * size * 0.62 + gutter + 60).h_full()
            .child(v_virtual_list(`${this.id}-lines`, this.raw.length, height, (i) => String(i),
              (range) => { const rows = []; for (let i = range.start; i < range.end; i++) rows.push(this.row(i + 1, t, gutter, height)); return rows; })
              .track_scroll(this.scroll).size_full())))
        .child(Scrollbar.vertical(`${this.id}-lines`).viewport_from_layout().absolute().inset_0()))
      .child(this.minimap(t, zoom, 100));
  }
}

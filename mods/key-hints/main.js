// Hold ⌘ and tap K: every part of the window shows its keys until ⌘ is let go (or Esc, or ⌘K again).
import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, props, closeOverlay, setShared } from "herdr";

export default class KeyHints extends View {
  init(_props, cx) {
    this.h = cx.focus_handle();
    setShared("keyhints", true);
    cx.timer.after(30, () => this.h.focus());
    // A key that moved the keyboard elsewhere (a new tab, a dialog) means it's done.
    cx.timer.every(200, () => { if (this.h.is_focused()) this.had = true; else if (this.had) this.done(); });
    cx.timer.after(15000, () => this.done());
  }

  done() {
    if (this.over) return;
    this.over = true;
    setShared("keyhints", false);
    closeOverlay(props().overlay);
  }

  close() { setShared("keyhints", false); }

  render() {
    const t = theme();
    return h_flex().id("key-hints").track_focus(this.h).size_full().px(12).gap(8).items_center().justify_center().text_size(12).text_color(t.muted)
      .on_modifiers_changed((e) => { if (!e.modifiers.platform) this.done(); })
      .on_key_down((e) => { if (e.keystroke === "escape") this.done(); })
      .child(div().px(5).h(18).flex().items_center().rounded(4).bg(t.accent).text_color(t.accent_foreground).font_semibold().child("⌘"))
      .child("Keys shown · let go of ⌘ to hide");
  }
}

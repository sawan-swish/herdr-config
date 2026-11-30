// Key badges shown while ⌘K is held (shared "keyhints"). Same file in every mod that draws hints; edit them together.
import { div } from "gpui-kit";
import { keys, shared } from "herdr";

const SYM = { cmd: "⌘", ctrl: "⌃", alt: "⌥", shift: "⇧", enter: "↵", left: "←", right: "→", up: "↑", down: "↓", escape: "esc", tab: "⇥", backspace: "⌫" };
const ORDER = ["ctrl", "alt", "shift", "cmd"];

export const hinting = () => shared("keyhints") === true;

export function keyFor(action) {
  const b = keys().find((k) => k.action === action && (k.section === "global" || k.section.startsWith("layout:")));
  if (!b) return null;
  const parts = b.keys.split(/-(?=.)/);
  const mods = parts.slice(0, -1).sort((a, z) => ORDER.indexOf(a) - ORDER.indexOf(z));
  return [...mods, parts[parts.length - 1]].map((p) => SYM[p] ?? (p.length === 1 ? p.toUpperCase() : p)).join("");
}

// [] or [badge]: use with .children(hints(t, "tab.new")).
export function hints(t, action) {
  const k = hinting() && keyFor(action);
  return k ? [div().flex_none().px(4).h(16).flex().items_center().rounded(4).bg(t.accent).text_color(t.accent_foreground).text_size(10).font_semibold().child(k)] : [];
}

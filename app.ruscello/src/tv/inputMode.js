import { isTvBrowser } from "@/lib/interfaceSize";

// Whether the user is on a remote/keyboard ("keys") or touch/mouse ("pointer"), kept on
// <html data-input="..."> for CSS. The TV focus ring only shows in "keys" mode: on a phone
// or with a mouse it would just be a stray white box. The first arrow key brings it back.
const NAVIGATION_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "Tab"]);

function setMode(mode) {
  if (document.documentElement.dataset.input !== mode) document.documentElement.dataset.input = mode;
}

export function trackInputMode() {
  // A TV starts on its remote; other devices start with touch or a mouse.
  setMode(isTvBrowser() ? "keys" : "pointer");
  // Capture phase: navigation stops these events before they would bubble to window.
  window.addEventListener("pointerdown", () => setMode("pointer"), true);
  window.addEventListener("keydown", (e) => NAVIGATION_KEYS.has(e.key) && setMode("keys"), true);
}

// TV remote keys that spatial navigation doesn't cover (it only handles arrows and Enter).
// Codes differ per platform: standard `key` names, plus legacy keyCodes for
// LG webOS, Samsung Tizen and Android TV / Fire TV browsers.
const ACTIONS = {
  back: ["Escape", "GoBack", "BrowserBack", 27, 461 /* webOS */, 10009 /* Tizen */],
  playPause: ["MediaPlayPause", 179, 10252 /* Tizen */],
  play: ["MediaPlay", 415],
  pause: ["MediaPause", 19],
  stop: ["MediaStop", 413],
  fastForward: ["MediaFastForward", 417],
  rewind: ["MediaRewind", 412],
};

// Keys Tizen only delivers to the page after `tvinputdevice.registerKey` (arrows, Enter, Back are always delivered).
const TIZEN_KEYS = ["MediaPlayPause", "MediaPlay", "MediaPause", "MediaStop", "MediaFastForward", "MediaRewind"];

export function isEditable(target) {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

// Map a keydown event to a remote action name, or null.
export function getRemoteAction(event) {
  for (const [action, codes] of Object.entries(ACTIONS)) {
    if (codes.includes(event.key) || codes.includes(event.keyCode)) return action;
  }
  // Some TV browsers send Backspace for the remote's Back button; never treat it as Back while typing.
  if (event.key === "Backspace" && !isEditable(event.target)) return "back";
  return null;
}

export function registerTizenKeys() {
  const input = window.tizen?.tvinputdevice;
  if (!input) return;
  for (const key of TIZEN_KEYS) {
    try {
      input.registerKey(key);
    } catch {
      // Not every Tizen model has every key.
    }
  }
}

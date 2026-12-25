// TV remote navigation: Norigin setup, the remote's keys, keys/pointer input mode, and the
// hooks components use (useTvFocusable, useBackKey).
import { init, SpatialNavigation } from "@noriginmedia/norigin-spatial-navigation-core";
import { useFocusable } from "@noriginmedia/norigin-spatial-navigation-react";
import { useEffect, useEffectEvent } from "react";
import { isTvBrowser } from "@/lib/settings";

// Key listeners for the library's default (offset-based) layout adapter. They replace the
// built-in ones only to ignore keys typed into text fields, so arrows and Enter edit the
// field instead of navigating. Otherwise they behave like the built-in listeners: a mapped
// key is preventDefault()ed and stopped, then handed to the library.
function editableAwareKeyListeners() {
  let onKeyDown = null;
  let onKeyUp = null;

  // The library's key ("left", "enter", ...) for an event, or undefined if unmapped.
  const keyOf = (event) => {
    const code = event.keyCode || event.code || event.key;
    return Object.entries(SpatialNavigation.getKeyMap()).find(([, codes]) => codes.includes(code))?.[0];
  };

  const removeEventListeners = () => {
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
  };

  const addEventListeners = ({ keyDown, keyUp }) => {
    removeEventListeners();
    onKeyDown = (event) => {
      if (isEditable(event.target)) return;
      const key = keyOf(event);
      if (!key) return;
      event.preventDefault();
      event.stopPropagation();
      keyDown?.(key, event);
    };
    onKeyUp = (event) => {
      if (isEditable(event.target)) return;
      const key = keyOf(event);
      if (key) keyUp?.(key);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
  };

  return { addEventListeners, removeEventListeners };
}

export function initNavigation() {
  // Add `?navdebug` to the URL in dev to draw the focusable layout and log decisions.
  const debug = import.meta.env.DEV && new URLSearchParams(window.location.search).has("navdebug");

  init({
    // A plain object overrides just these methods of the default adapter.
    layoutAdapter: editableAwareKeyListeners(),
    distanceCalculationMethod: "center",
    // Holding an arrow on a remote auto-repeats fast; cap it so low-end TVs keep up.
    throttle: 120,
    throttleKeypresses: true,
    debug,
    visualDebug: debug,
  });

  enterContainersAtNearestChild();
  registerTizenKeys();

}

export { FocusContext, useFocusable } from "@noriginmedia/norigin-spatial-navigation-react";
export { getCurrentFocusKey, pause, resume, setFocus } from "@noriginmedia/norigin-spatial-navigation-core";

// useFocusable with TV defaults:
// - Enter activates the element like a click (or calls `onEnterPress` if given).
// - The element scrolls into view when it gains focus (`scrollOptions` for scrollIntoView;
//   `false` leaves scrolling to `onFocus`).
// Put the returned `ref` on the real element: no wrapper nodes.
const DEFAULT_SCROLL = { block: "nearest", inline: "nearest", behavior: "smooth" };

export function useTvFocusable({ onEnterPress, onFocus, scrollOptions = DEFAULT_SCROLL, ...options } = {}) {
  const result = useFocusable({
    ...options,
    onEnterPress: (props, details) => {
      if (onEnterPress) onEnterPress(props, details);
      else result.ref.current?.click();
    },
    onFocus: (layout, props, details) => {
      if (scrollOptions) layout.node?.scrollIntoView(scrollOptions);
      onFocus?.(layout, props, details);
    },
  });
  return result;
}

// Call `onBack` when the remote's Back key (or Esc) is pressed outside a text field.
// Skips events a more specific handler already consumed (e.g. a text field that stops editing).
export function useBackKey(onBack) {
  const handle = useEffectEvent((e) => {
    if (e.defaultPrevented || isEditable(e.target) || getRemoteAction(e) !== "back") return;
    e.preventDefault();
    onBack();
  });

  useEffect(() => {
    const listener = (e) => handle(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
}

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

function registerTizenKeys() {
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

// Spatial navigation picks the next element by where things are on screen: pressing Down on
// the 3rd card of a row goes to the card right below it, not to the first card of the next
// row. The library does that between siblings, but when the move enters a container (a row,
// a grid, a group of buttons) it hands focus to the container's last focused or first child,
// wherever that is. This makes an arrow move into a container land on its child nearest to
// where focus came from instead.
//
// Containers with a `preferredChildFocusKey` keep it (the nav bar lands on the current
// section, the player on Play), and focus set by the app (setFocus) is unchanged.
//
// It wraps two internal methods of the library (smartNavigate, getNextFocusKey; checked with
// norigin-spatial-navigation-core 4.2.1): recheck this file when upgrading it.

let arrowMove = null; // { direction, fromKey } while an arrow move is being worked out

function enterContainersAtNearestChild() {
  const service = SpatialNavigation;
  const smartNavigate = service.smartNavigate.bind(service);
  const getNextFocusKey = service.getNextFocusKey.bind(service);

  service.smartNavigate = async (direction, fromParentFocusKey, details) => {
    // The library calls itself again (with a parent key) while bubbling up: same move.
    if (fromParentFocusKey) return smartNavigate(direction, fromParentFocusKey, details);
    arrowMove = { direction, fromKey: service.focusKey };
    try {
      return await smartNavigate(direction, fromParentFocusKey, details);
    } finally {
      arrowMove = null;
    }
  };

  service.getNextFocusKey = async (targetFocusKey) => {
    const target = service.focusableComponents[targetFocusKey];
    const from = arrowMove && service.focusableComponents[arrowMove.fromKey];
    if (from?.layout && target && !target.preferredChildFocusKey) {
      const nearest = await nearestChild(service, targetFocusKey, from.layout, arrowMove.direction);
      if (nearest) return nearest.focusKey;
    }
    return getNextFocusKey(targetFocusKey);
  };
}

// The focusable element inside the container that is nearest to `from`: on the nearest line
// in the direction of the move (the next row when going down), the one most in line with it.
async function nearestChild(service, containerKey, from, direction) {
  const all = Object.values(service.focusableComponents);
  const hasChildren = (key) => all.some((c) => c.parentFocusKey === key);
  const candidates = all.filter(
    (c) => !hasChildren(c.focusKey) && service.isDescendantOf(c.focusKey, containerKey) && service.isParticipatingFocusableComponent(c.focusKey)
  );
  if (candidates.length === 0) return null;
  await Promise.all(candidates.map((c) => service.updateLayout(c.focusKey)));

  const vertical = direction === "up" || direction === "down";
  // How far a box is along the move, and its centre across it.
  const distanceAlong = (box) => {
    if (direction === "down") return box.top - (from.top + from.height);
    if (direction === "up") return from.top - (box.top + box.height);
    if (direction === "right") return box.left - (from.left + from.width);
    return from.left - (box.left + box.width);
  };
  const centreAcross = (box) => (vertical ? box.left + box.width / 2 : box.top + box.height / 2);

  const closestDistance = Math.min(...candidates.map((c) => distanceAlong(c.layout)));
  // The nearest line: boxes starting within half a box of the closest one.
  const lineSlack = (vertical ? from.height : from.width) / 2;
  const onNearestLine = candidates.filter((c) => distanceAlong(c.layout) <= closestDistance + lineSlack);

  const fromCentre = centreAcross(from);
  const offset = (c) => Math.abs(centreAcross(c.layout) - fromCentre);
  return onNearestLine.reduce((best, c) => (offset(c) < offset(best) ? c : best));
}

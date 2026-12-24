import { init, SpatialNavigation } from "@noriginmedia/norigin-spatial-navigation-core";
import { isEditable, registerTizenKeys } from "./remoteKeys";
import { enterContainersAtNearestChild } from "./nearestOnEnter";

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

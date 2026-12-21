// Spatial (D-pad) navigation for TV remotes, using Norigin Spatial Navigation.
//
// Focus is the library's own state, not DOM focus: the focused element gets
// `data-focused="true"` (styled in globals.css) and Enter triggers its `onEnterPress`.
// Text inputs only take real DOM focus while being edited (see useTvFocusable).
import { BaseWebAdapter, init } from "@noriginmedia/norigin-spatial-navigation-core";
import { isEditable, registerTizenKeys } from "./remoteKeys";

// The default adapter measures layout with offsets, which ignore CSS transforms. Keep it that
// way: the focus style scales the focused element up, and measuring that (getBoundingClientRect)
// makes it overlap its neighbours, which then stop counting as "left of" / "right of" it.
// On top of that, leave key presses alone while the user is typing in a text field, so arrows
// move the caret and Enter submits instead of navigating.
class TvLayoutAdapter extends BaseWebAdapter {
  addEventListeners(handlers) {
    super.addEventListeners(handlers);
    const keyDown = this.keyDownEventListener;
    const keyUp = this.keyUpEventListener;
    window.removeEventListener("keydown", keyDown);
    window.removeEventListener("keyup", keyUp);

    this.keyDownEventListener = (event) => {
      if (!isEditable(event.target)) keyDown(event);
    };
    this.keyUpEventListener = (event) => {
      if (!isEditable(event.target)) keyUp(event);
    };
    window.addEventListener("keydown", this.keyDownEventListener);
    window.addEventListener("keyup", this.keyUpEventListener);
  }
}

export function initNavigation() {
  // Add `?navdebug` to the URL in dev to draw the focusable layout and log decisions.
  const debug = import.meta.env.DEV && new URLSearchParams(window.location.search).has("navdebug");

  init({
    layoutAdapter: TvLayoutAdapter,
    distanceCalculationMethod: "center",
    // Holding an arrow on a remote auto-repeats fast; cap it so low-end TVs keep up.
    throttle: 120,
    throttleKeypresses: true,
    debug,
    visualDebug: debug,
  });

  registerTizenKeys();
}

export { FocusContext, useFocusable } from "@noriginmedia/norigin-spatial-navigation-react";
export { pause, resume, setFocus } from "@noriginmedia/norigin-spatial-navigation-core";

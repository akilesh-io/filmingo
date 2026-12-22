import { BaseWebAdapter, init } from "@noriginmedia/norigin-spatial-navigation-core";
import { isEditable, registerTizenKeys } from "./remoteKeys";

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
export { getCurrentFocusKey, pause, resume, setFocus } from "@noriginmedia/norigin-spatial-navigation-core";

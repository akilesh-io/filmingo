import { useEffect, useEffectEvent } from "react";
import { getRemoteAction, isEditable } from "./remoteKeys";

// Call `onBack` when the remote's Back key (or Esc) is pressed outside a text field.
// Skips events a more specific handler already consumed (e.g. a text field that stops editing).
export default function useBackKey(onBack) {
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

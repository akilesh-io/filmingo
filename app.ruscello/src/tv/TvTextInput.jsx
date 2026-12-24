import { getRemoteAction } from "./remoteKeys";
import useTvFocusable from "./useTvFocusable";

// A text input for TV remotes. Spatial navigation only highlights it; Enter starts editing
// (real DOM focus, which opens the TV's on-screen keyboard). While editing, Enter calls
// `onSubmit(value)` and Back/Esc stops editing, both returning control to the remote.
// An `onKeyDown` that calls `preventDefault()` handles that key itself.
export default function TvTextInput({ focusKey, onSubmit, onKeyDown, ...inputProps }) {
  const { ref } = useTvFocusable({
    focusKey,
    onEnterPress: () => ref.current?.focus(),
  });

  const handleKeyDown = (e) => {
    onKeyDown?.(e);
    if (e.defaultPrevented) return;
    if (e.key === "Enter") {
      e.preventDefault();
      e.currentTarget.blur();
      onSubmit?.(e.currentTarget.value);
    } else if (getRemoteAction(e) === "back") {
      e.preventDefault();
      e.currentTarget.blur();
    }
  };

  return <input ref={ref} onKeyDown={handleKeyDown} {...inputProps} />;
}

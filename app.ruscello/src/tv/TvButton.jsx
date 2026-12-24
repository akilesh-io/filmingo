import useTvFocusable from "./useTvFocusable";

// `onFocus` is the remote focus arriving (not the DOM's focus event).
export default function TvButton({ focusKey, scrollOptions, onFocus, ...props }) {
  const { ref } = useTvFocusable({ focusKey, scrollOptions, onFocus });
  return <button ref={ref} type="button" {...props} />;
}

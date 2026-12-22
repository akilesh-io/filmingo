import useTvFocusable from "./useTvFocusable";

export default function TvButton({ focusKey, scrollOptions, ...props }) {
  const { ref } = useTvFocusable({ focusKey, scrollOptions });
  return <button ref={ref} type="button" {...props} />;
}

import { useFocusable } from "@noriginmedia/norigin-spatial-navigation-react";

// useFocusable with TV defaults:
// - Enter activates the element like a click (or calls `onEnterPress` if given).
// - The element scrolls into view when it gains focus.
// Put the returned `ref` on the real element: no wrapper nodes.
export default function useTvFocusable({ onEnterPress, onFocus, ...options } = {}) {
  const result = useFocusable({
    ...options,
    onEnterPress: (props, details) => {
      if (onEnterPress) onEnterPress(props, details);
      else result.ref.current?.click();
    },
    onFocus: (layout, props, details) => {
      layout.node?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
      onFocus?.(layout, props, details);
    },
  });
  return result;
}

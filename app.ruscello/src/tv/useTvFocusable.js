import { useFocusable } from "@noriginmedia/norigin-spatial-navigation-react";

// useFocusable with TV defaults:
// - Enter activates the element like a click (or calls `onEnterPress` if given).
// - The element scrolls into view when it gains focus (`scrollOptions` for scrollIntoView;
//   `false` leaves scrolling to `onFocus`).
// Put the returned `ref` on the real element: no wrapper nodes.
const DEFAULT_SCROLL = { block: "nearest", inline: "nearest", behavior: "smooth" };

export default function useTvFocusable({ onEnterPress, onFocus, scrollOptions = DEFAULT_SCROLL, ...options } = {}) {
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

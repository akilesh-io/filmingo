import { useEffect, useState } from "react";
import { useSetting } from "@/lib/settings";

// How big the interface is drawn, as a zoom factor for the pages under the nav bar.
//
// The pages are designed for screens about 1536–1920 CSS pixels wide. A TV shows them across a
// room, so they need to be bigger there; a 4K screen that reports 3840 pixels would show
// them tiny. The `interfaceSize` setting picks the size, and "auto" picks one by screen:
// - a TV browser: zoom so the page is laid out as if 1536 pixels wide (1.25 on a 1080p TV)
// - any screen wider than 2400 pixels: lay it out as if 1920 pixels wide
// - everything else (phones, tablets, laptops): 1, as designed
export const INTERFACE_SIZES = {
  standard: 1,
  large: 1.25,
  larger: 1.5,
};

const TV_BROWSER = /SMART-TV|SmartTV|Tizen|Web0S|webOS|NetCast|BRAVIA|HbbTV|Android TV|GoogleTV|CrKey|AFT[A-Z]/i;

export function isTvBrowser() {
  return TV_BROWSER.test(navigator.userAgent);
}

// A coarse pointer alone isn't enough: some TV browsers report their remote as one. So it
// also needs a real touch screen, and not a TV browser.
export function isPhoneOrTablet() {
  const coarsePointer = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  return coarsePointer && navigator.maxTouchPoints > 0 && !isTvBrowser();
}

function autoZoom(width) {
  if (isTvBrowser()) return Math.max(1, width / 1536);
  if (width > 2400) return width / 1920;
  return 1;
}

export function interfaceZoom(size, width) {
  return INTERFACE_SIZES[size] ?? autoZoom(width);
}

// The zoom for the current setting and window width (follows resizes and rotation).
export function useInterfaceZoom() {
  const size = useSetting("interfaceSize");
  const [width, setWidth] = useState(window.innerWidth);
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return interfaceZoom(size, width);
}

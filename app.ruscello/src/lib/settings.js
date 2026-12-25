// Per-device settings (localStorage) and the interface size (TV zoom, device checks).
import { useSyncExternalStore, useEffect, useState } from "react";

// Display preferences, kept per device in localStorage (a TV and a phone can differ).
// Components read one with useSetting(name) and re-render when it changes.
const STORAGE_KEY = "filmingo.settings";

const DEFAULTS = {
  cardStyle: "poster", // "landscape" (16:9 stills) or "poster" (2:3)
  interfaceSize: "auto", // "auto" (by screen), "standard", "large" or "larger": see interfaceZoom()
  prefer4k: false, // play 2160p by default when this device can decode it
  subtitleSize: "medium", // "small", "medium" or "large"
  subtitleLanguage: "", // the last subtitle language picked in the player ("" = off)
};

const listeners = new Set();
let current = load();

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    // Keep only known settings, so a stale or edited value can't leak in.
    return Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, typeof saved[k] === typeof v ? saved[k] : v]));
  } catch {
    return { ...DEFAULTS };
  }
}

export function setSetting(name, value) {
  current = { ...current, [name]: value };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Storage full or disabled: the setting still applies for this session.
  }
  listeners.forEach((fn) => fn());
}

function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Outside React (e.g. choosing a download): the current value.
export function getSetting(name) {
  return current[name];
}

export function useSetting(name) {
  return useSyncExternalStore(subscribe, () => current[name]);
}

// How big the interface is drawn, as a zoom factor for the pages under the nav bar.
//
// The pages are designed for screens about 1536–1920 CSS pixels wide. A TV shows them across a
// room, so they need to be bigger there; a 4K screen that reports 3840 pixels would show
// them tiny. The `interfaceSize` setting picks the size, and "auto" picks one by screen:
// - a TV browser: zoom so the page is laid out as if 1536 pixels wide (1.25 on a 1080p TV)
// - any screen wider than 2400 pixels: lay it out as if 1920 pixels wide
// - everything else (phones, tablets, laptops): 1, as designed
const INTERFACE_SIZES = {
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

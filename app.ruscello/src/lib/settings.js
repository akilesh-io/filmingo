import { useSyncExternalStore } from "react";

// Display preferences, kept per device in localStorage (a TV and a phone can differ).
// Components read one with useSetting(name) and re-render when it changes.
const STORAGE_KEY = "filmingo.settings";

export const DEFAULTS = {
  cardStyle: "poster", // "landscape" (16:9 stills) or "poster" (2:3)
  interfaceSize: "auto", // "auto" (by screen), "standard", "large" or "larger": see lib/interfaceSize.js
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

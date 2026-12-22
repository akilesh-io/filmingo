// Shared Tailwind classes for the browse screens.
export const primaryButton =
  "inline-flex items-center gap-2 rounded bg-accent px-7 py-3 text-base font-semibold uppercase tracking-wider text-white hover:bg-accent-hover";
export const secondaryButton =
  "inline-flex items-center gap-2 rounded bg-white/10 px-6 py-3 text-base font-semibold uppercase tracking-wider text-white hover:bg-white/20";

// Movie card heights per "cardStyle" setting (the width follows each card's image).
export const CARD_HEIGHTS = {
  landscape: "h-36 md:h-40 2xl:h-48",
  poster: "h-56 md:h-64 2xl:h-80",
};

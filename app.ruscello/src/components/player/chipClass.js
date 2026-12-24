// The round option buttons of the player's settings panel; `selected` fills it with the accent.
export const chipClass = (selected) =>
  `round-focus inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm disabled:opacity-40 ${
    selected ? "bg-accent font-semibold text-white" : "bg-white/10 text-white/90 hover:bg-white/20"
  }`;

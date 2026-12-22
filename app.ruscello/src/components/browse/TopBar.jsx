import { useState } from "react";
import { SearchIcon } from "@primer/octicons-react";
import { FocusContext } from "@/tv/navigation";
import TvTextInput from "@/tv/TvTextInput";
import useTvFocusable from "@/tv/useTvFocusable";

export const SEARCH_FOCUS_KEY = "SEARCH_INPUT";

// Fixed header: brand and search.
export default function TopBar({ query, onSearch }) {
  const { ref, focusKey } = useTvFocusable({ focusKey: "TOP_BAR", saveLastFocusedChild: true });

  // The box follows the URL's query (e.g. cleared by Back) but is otherwise the user's.
  // Not remounted on change: a remount would pull remote focus back onto it.
  const [text, setText] = useState(query);
  const [shownQuery, setShownQuery] = useState(query);
  if (query !== shownQuery) {
    setShownQuery(query);
    setText(query);
  }

  return (
    <header className="fixed inset-x-0 top-0 z-40 bg-gradient-to-b from-black/90 to-transparent">
      <FocusContext.Provider value={focusKey}>
        <div ref={ref} className="flex items-center gap-4 px-6 py-4 md:px-12">
          <span className="mr-auto text-2xl font-extrabold tracking-tight text-secondaryLight md:text-3xl">Filmingo</span>
          <label className="relative flex items-center">
            <SearchIcon size={20} className="pointer-events-none absolute left-3 text-neutral-400" />
            <TvTextInput
              focusKey={SEARCH_FOCUS_KEY}
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Movies, actors, directors"
              aria-label="Search movies"
              className="h-11 w-56 rounded-md border border-white/20 bg-black/60 pl-10 pr-3 text-white placeholder:text-neutral-400 md:w-80"
              onSubmit={(value) => onSearch(value.trim())}
            />
          </label>
        </div>
      </FocusContext.Provider>
    </header>
  );
}

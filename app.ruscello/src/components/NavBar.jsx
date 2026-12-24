import { useState } from "react";
import { Link, useLocation, useMatch, useNavigate, useSearchParams } from "react-router";
import {
  HomeFillIcon,
  HomeIcon,
  InboxFillIcon,
  InboxIcon,
  PersonFillIcon,
  PersonIcon,
  SearchIcon,
  TelescopeFillIcon,
  TelescopeIcon,
  TriangleFillIcon,
  TriangleIcon,
} from "@primer/octicons-react";
import { FocusContext } from "@/tv/navigation";
import TvTextInput from "@/tv/TvTextInput";
import SearchSuggestions from "@/components/SearchSuggestions";
import { useSearchSuggestions } from "@/lib/searchSuggestions";
import { useOpenMovie } from "@/lib/movieDrawer";
import useTvFocusable from "@/tv/useTvFocusable";

const NAV_FOCUS_KEY = "NAV";
const NAV_SEARCH_FOCUS_KEY = "NAV_SEARCH";

// The app's sections, in the order they appear in the bar. Each is an outline Octicon,
// shown filled when it's the current section (only icons with a *Fill twin qualify).
// `short` is the caption in the phone's bottom bar.
const SECTIONS = [
  { to: "/", label: "Home", short: "Home", Icon: HomeIcon, FillIcon: HomeFillIcon },
  { to: "/torrents", label: "Torrent streaming", short: "Torrents", Icon: InboxIcon, FillIcon: InboxFillIcon },
  { to: "/api-streaming", label: "API streaming", short: "Online", Icon: TriangleIcon, FillIcon: TriangleFillIcon },
  { to: "/search", label: "Advanced search", short: "Search", Icon: TelescopeIcon, FillIcon: TelescopeFillIcon },
  { to: "/settings", label: "Settings", short: "Settings", Icon: PersonIcon, FillIcon: PersonFillIcon },
];

// Fixed top bar: logo on the left, sections in the centre, quick search on the right.
// On phones (below md) the sections move to a tab bar fixed at the bottom of the screen;
// it is the same <nav>, only positioned differently, so remote navigation is unchanged.
// Quick search opens Advanced search with the query (keeping its filters if already there).
// While typing, a drop-down suggests matching movies (SearchSuggestions): Up/Down pick one,
// Enter opens it in the movie drawer (or, with none picked, opens Advanced search).
export default function NavBar() {
  const { pathname } = useLocation();
  // Moving up into the bar lands on the current section (not the last item used there).
  const current = SECTIONS.find((s) => isCurrent(s.to, pathname));
  const { ref, focusKey } = useTvFocusable({
    focusKey: NAV_FOCUS_KEY,
    saveLastFocusedChild: false, // on by default; it would win over the preferred child
    preferredChildFocusKey: current ? `NAV_${current.to}` : `NAV_/`,
  });
  const navigate = useNavigate();
  const onSearchPage = useMatch("/search");
  const [searchParams] = useSearchParams();
  const query = onSearchPage ? (searchParams.get("q") ?? "") : "";

  // The box follows the URL's query but is otherwise the user's. Not remounted on change:
  // a remount would pull remote focus back onto it.
  const [text, setText] = useState(query);
  const [shownQuery, setShownQuery] = useState(query);
  if (query !== shownQuery) {
    setShownQuery(query);
    setText(query);
  }

  // The suggestions show while the box is being typed in (it has DOM focus).
  const [typing, setTyping] = useState(false);
  const [highlighted, setHighlighted] = useState(-1);
  const suggestions = useSearchSuggestions(text);
  const showSuggestions = typing && suggestions.status !== "idle";
  const openMovie = useOpenMovie();
  const suggestionRows = suggestions.movies.length > 0 ? suggestions.movies.length + 1 : 0; // + "See all results"

  const stopTyping = () => document.activeElement?.blur();
  const openSuggestion = (movie) => {
    stopTyping();
    openMovie(movie);
  };
  const seeAllResults = () => {
    stopTyping();
    submit(text);
  };

  const onSearchKeyDown = (e) => {
    if (!showSuggestions || suggestionRows === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlighted((row) => Math.min(row + 1, suggestionRows - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlighted((row) => Math.max(row - 1, -1)); // -1: back to the text
    } else if (e.key === "Enter" && highlighted >= 0) {
      e.preventDefault();
      if (highlighted < suggestions.movies.length) openSuggestion(suggestions.movies[highlighted]);
      else seeAllResults();
    }
  };

  const submit = (value) => {
    const params = new URLSearchParams(onSearchPage ? searchParams : undefined);
    if (value.trim()) params.set("q", value.trim());
    else params.delete("q");
    navigate(`/search?${params}`, { state: { focusResults: true } });
  };

  return (
    <header className="fixed inset-x-0 top-0 z-40 bg-gradient-to-b from-ink-950 via-ink-950/80 to-transparent">
      <FocusContext.Provider value={focusKey}>
        <div ref={ref} className="flex items-center justify-between gap-4 px-4 py-3 md:grid md:grid-cols-[1fr_auto_1fr] md:gap-6 md:px-12 md:py-4">
          <Link to="/" tabIndex={-1} className="justify-self-start text-2xl font-extrabold tracking-tight text-white md:text-3xl">
            Filmingo
          </Link>
          <nav
            aria-label="Sections"
            className="fixed inset-x-0 bottom-0 flex items-stretch justify-around border-t border-white/10 bg-ink-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:static md:justify-center md:gap-4 md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none lg:gap-8"
          >
            {SECTIONS.map((s) => (
              <NavItem key={s.to} {...s} />
            ))}
          </nav>
          <div className="relative justify-self-end">
            <label className="relative flex items-center">
              <SearchIcon size={20} className="pointer-events-none absolute left-3 text-muted/80" />
              <TvTextInput
                focusKey={NAV_SEARCH_FOCUS_KEY}
                type="search"
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setHighlighted(-1);
                }}
                onFocus={() => setTyping(true)}
                onBlur={() => {
                  setTyping(false);
                  setHighlighted(-1);
                }}
                onKeyDown={onSearchKeyDown}
                placeholder="Search movies"
                aria-label="Search movies"
                role="combobox"
                aria-expanded={showSuggestions}
                aria-controls="search-suggestions"
                aria-activedescendant={showSuggestions && highlighted >= 0 ? `search-suggestions-${highlighted}` : undefined}
                autoComplete="off"
                // While typing, the box widens as far as the bar has room (never pushing the
                // sections aside), and the suggestions below take its width.
                className="h-10 w-44 rounded border border-transparent bg-white/10 pl-10 pr-3 text-white transition-[width] duration-200 placeholder:text-muted/70 focus:w-60 sm:w-56 sm:focus:w-80 md:h-11 md:w-48 md:focus:w-48 lg:focus:w-60 xl:w-72 xl:focus:w-80 2xl:focus:w-96"
                onSubmit={submit}
              />
            </label>
            {showSuggestions && (
              <SearchSuggestions
                id="search-suggestions"
                query={text.trim()}
                {...suggestions}
                highlighted={highlighted}
                onPick={openSuggestion}
                onSeeAll={seeAllResults}
              />
            )}
          </div>
        </div>
      </FocusContext.Provider>
    </header>
  );
}

const isCurrent = (to, pathname) => (to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`));

// An icon-only section link: the label is its accessible name and tooltip, and shows
function NavItem({ to, label, short, Icon, FillIcon }) {
  const { pathname } = useLocation();
  const active = isCurrent(to, pathname);
  const { ref } = useTvFocusable({ focusKey: `NAV_${to}` });
  const Shown = active ? FillIcon : Icon;
  return (
    <Link
      ref={ref}
      to={to}
      aria-label={label}
      title={label}
      aria-current={active ? "page" : undefined}
      className={`group relative flex flex-1 flex-col items-center gap-1 rounded-md px-2 pb-2 pt-2.5 transition-colors md:flex-none md:p-3 ${
        active ? "text-white" : "text-muted hover:text-white"
      }`}
    >
      <Shown size={24} aria-hidden="true" />
      {/* Phones: a caption under every icon. */}
      <span aria-hidden="true" className="text-[11px] font-semibold md:hidden">
        {short}
      </span>
      {/* Larger screens: the full name, under the icon while it is focused or hovered. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-full mt-2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-ink-900/90 px-2 py-0.5 text-sm font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100 group-data-[focused=true]:opacity-100 md:block"
      >
        {label}
      </span>
    </Link>
  );
}

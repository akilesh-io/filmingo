import { useState } from "react";
import { Link, useLocation, useMatch, useNavigate, useSearchParams } from "react-router";
import { SearchIcon } from "@primer/octicons-react";
import { FocusContext } from "@/tv/navigation";
import TvTextInput from "@/tv/TvTextInput";
import useTvFocusable from "@/tv/useTvFocusable";

const NAV_FOCUS_KEY = "NAV";
const NAV_SEARCH_FOCUS_KEY = "NAV_SEARCH";

// The app's sections, in the order they appear in the bar.
const SECTIONS = [
  { to: "/", label: "Home" },
  { to: "/torrents", label: "Torrent streaming" },
  { to: "/api-streaming", label: "API streaming" },
  { to: "/search", label: "Advanced search" },
  { to: "/settings", label: "Settings" },
];

// Fixed top bar: logo on the left, sections in the centre, quick search on the right.
// Quick search opens Advanced search with the query (keeping its filters if already there).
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

  const submit = (value) => {
    const params = new URLSearchParams(onSearchPage ? searchParams : undefined);
    if (value.trim()) params.set("q", value.trim());
    else params.delete("q");
    navigate(`/search?${params}`, { state: { focusResults: true } });
  };

  return (
    <header className="fixed inset-x-0 top-0 z-40 bg-gradient-to-b from-black/95 via-black/70 to-transparent">
      <FocusContext.Provider value={focusKey}>
        <div ref={ref} className="grid grid-cols-[1fr_auto_1fr] items-center gap-6 px-6 py-4 md:px-12">
          <Link to="/" tabIndex={-1} className="justify-self-start text-2xl font-extrabold tracking-tight text-secondaryLight md:text-3xl">
            Filmingo
          </Link>
          <nav aria-label="Sections" className="flex items-center gap-1 lg:gap-2">
            {SECTIONS.map((s) => (
              <NavItem key={s.to} {...s} />
            ))}
          </nav>
          <label className="relative flex items-center justify-self-end">
            <SearchIcon size={20} className="pointer-events-none absolute left-3 text-neutral-400" />
            <TvTextInput
              focusKey={NAV_SEARCH_FOCUS_KEY}
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Titles, actors, directors"
              aria-label="Search movies"
              className="h-11 w-48 rounded-md border border-white/20 bg-black/60 pl-10 pr-3 text-white placeholder:text-neutral-400 xl:w-72"
              onSubmit={submit}
            />
          </label>
        </div>
      </FocusContext.Provider>
    </header>
  );
}

const isCurrent = (to, pathname) => (to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`));

function NavItem({ to, label }) {
  const { pathname } = useLocation();
  const active = isCurrent(to, pathname);
  const { ref } = useTvFocusable({ focusKey: `NAV_${to}` });
  return (
    <Link
      ref={ref}
      to={to}
      aria-current={active ? "page" : undefined}
      className={`whitespace-nowrap rounded-md px-3 py-2 text-base font-medium transition-colors lg:text-lg ${
        active ? "font-semibold text-white" : "text-neutral-300 hover:text-white"
      }`}
    >
      {label}
      {active && <span className="mx-auto mt-1 block h-0.5 w-6 rounded bg-secondaryLight" aria-hidden="true" />}
    </Link>
  );
}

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
import useTvFocusable from "@/tv/useTvFocusable";

const NAV_FOCUS_KEY = "NAV";
const NAV_SEARCH_FOCUS_KEY = "NAV_SEARCH";

// The app's sections, in the order they appear in the bar. Each is an outline Octicon,
// shown filled when it's the current section (only icons with a *Fill twin qualify).
const SECTIONS = [
  { to: "/", label: "Home", Icon: HomeIcon, FillIcon: HomeFillIcon },
  { to: "/torrents", label: "Torrent streaming", Icon: InboxIcon, FillIcon: InboxFillIcon },
  { to: "/api-streaming", label: "API streaming", Icon: TriangleIcon, FillIcon: TriangleFillIcon },
  { to: "/search", label: "Advanced search", Icon: TelescopeIcon, FillIcon: TelescopeFillIcon },
  { to: "/settings", label: "Settings", Icon: PersonIcon, FillIcon: PersonFillIcon },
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
    <header className="fixed inset-x-0 top-0 z-40 bg-gradient-to-b from-ink-950 via-ink-950/80 to-transparent">
      <FocusContext.Provider value={focusKey}>
        <div ref={ref} className="grid grid-cols-[1fr_auto_1fr] items-center gap-6 px-6 py-4 md:px-12">
          <Link to="/" tabIndex={-1} className="justify-self-start text-2xl font-extrabold tracking-tight text-white md:text-3xl">
            Filmingo
          </Link>
          <nav aria-label="Sections" className="flex items-center gap-4 lg:gap-8">
            {SECTIONS.map((s) => (
              <NavItem key={s.to} {...s} />
            ))}
          </nav>
          <label className="relative flex items-center justify-self-end">
            <SearchIcon size={20} className="pointer-events-none absolute left-3 text-muted/80" />
            <TvTextInput
              focusKey={NAV_SEARCH_FOCUS_KEY}
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Titles, actors, directors"
              aria-label="Search movies"
              className="h-11 w-48 rounded border border-transparent bg-white/10 pl-10 pr-3 text-white placeholder:text-muted/70 xl:w-72"
              onSubmit={submit}
            />
          </label>
        </div>
      </FocusContext.Provider>
    </header>
  );
}

const isCurrent = (to, pathname) => (to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`));

// An icon-only section link: the label is its accessible name and tooltip, and shows
function NavItem({ to, label, Icon, FillIcon }) {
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
      className={`group relative rounded-md p-3 transition-colors ${active ? "text-white" : "text-muted hover:text-white"}`}
    >
      <Shown size={24} aria-hidden="true" />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-full mt-2 -translate-x-1/2 whitespace-nowrap rounded bg-ink-900/90 px-2 py-0.5 text-sm font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100 group-data-[focused=true]:opacity-100"
      >
        {label}
      </span>
    </Link>
  );
}

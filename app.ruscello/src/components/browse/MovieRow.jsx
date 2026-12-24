import { use } from "react";
import { getRow } from "@/api/catalog";
import { FocusContext } from "@/tv/navigation";
import useTvFocusable from "@/tv/useTvFocusable";
import { useSetting } from "@/lib/settings";
import MovieCard from "./MovieCard";
import useDragToScroll from "./useDragToScroll";
import { CARD_HEIGHTS } from "./styles";

// A titled, horizontally scrolling row of movie cards (landscape, or posters as a fallback). The row is a focus container:
// moving up or down into it lands on the card nearest the one focus came from (tv/nearestOnEnter.js).
// Empty rows render nothing (and register no focus container).
export function MovieRowView(props) {
  return props.movies.length ? <RowContent {...props} /> : null;
}

function RowContent({ rowKey, title, movies, onSelect }) {
  const { ref, focusKey } = useTvFocusable({ focusKey: `ROW_${rowKey}`, saveLastFocusedChild: true });
  useDragToScroll(ref);

  return (
    <section className="space-y-1">
      <h2 className="px-6 text-xl font-semibold text-white md:px-12">{title}</h2>
      <FocusContext.Provider value={focusKey}>
        {/* `relative` makes this the cards' offset parent, so navigation accounts for its scroll.
            py-6: room for a card growing 10% on hover or focus, with its focus ring; scroll-px keeps
            that room at the sides when a card is scrolled into view. A mouse can drag it sideways. */}
        <div ref={ref} className="no-scrollbar relative flex scroll-px-6 gap-3 overflow-x-auto px-6 py-6 select-none data-[dragging=true]:cursor-grabbing md:scroll-px-12 md:px-12">
          {movies.map((movie) => (
            <MovieCard
              key={movie.id}
              movie={movie}
              focusKey={`CARD_${rowKey}_${movie.id}`}
              onSelect={onSelect}
            />
          ))}
        </div>
      </FocusContext.Provider>
    </section>
  );
}

// A home row, filled from GET /api/v1/rows/:rowId. Suspends while loading.
export default function MovieRow({ rowId, ...props }) {
  const { items } = use(getRow(rowId));
  return <MovieRowView rowKey={rowId} movies={items} {...props} />;
}

export function MovieRowSkeleton({ title }) {
  const cardStyle = useSetting("cardStyle");
  const shape = cardStyle === "poster" ? "aspect-[2/3]" : "aspect-video";
  return (
    <section className="space-y-1" aria-busy="true">
      <h2 className="px-6 text-xl font-semibold text-white/60 md:px-12">{title}</h2>
      <div className="flex gap-3 overflow-hidden px-6 py-6 md:px-12">
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} className={`${CARD_HEIGHTS[cardStyle]} ${shape} shrink-0 animate-pulse rounded-md bg-ink-800`} />
        ))}
      </div>
    </section>
  );
}

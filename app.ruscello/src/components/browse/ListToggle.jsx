import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CheckIcon, PlusIcon } from "@primer/octicons-react";
import { addToList, getMyState, removeFromList } from "@/api/catalog";

// The round My list button in a hovered card's top-right corner (mouse only; the remote
// uses the movie drawer's My list button). Whether the movie is in the list is looked up
// when the card is first hovered (cached for the session, refreshed after any change).
export default function ListToggle({ movie }) {
  const [inList, setInList] = useState(null); // null until known

  useEffect(() => {
    let cancelled = false;
    getMyState(movie.id)
      .then((state) => !cancelled && setInList(state.inList))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [movie.id]);

  if (inList === null) return null;

  const toggle = async () => {
    // Shown at once; the server's answer (and refreshed home rows) follow.
    setInList(!inList);
    try {
      await (inList ? removeFromList(movie.id) : addToList(movie.id));
      toast.success(inList ? `Removed ${movie.title} from My list` : `Added ${movie.title} to My list`);
    } catch (err) {
      setInList(inList);
      toast.error(`Couldn't update My list: ${err.message}`);
    }
  };

  const label = inList ? "Remove from My list" : "Add to My list";
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={`${label}: ${movie.title}`}
      title={label}
      className="absolute right-2 top-2 z-30 flex h-9 w-9 items-center justify-center rounded-full border border-white/60 bg-ink-950/70 text-white backdrop-blur-sm hover:border-white hover:bg-ink-800"
    >
      {inList ? <CheckIcon size={18} /> : <PlusIcon size={18} />}
    </button>
  );
}

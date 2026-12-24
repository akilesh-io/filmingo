import { useEffect, useState } from "react";
import { searchMovies } from "@/api/catalog";

const MIN_LETTERS = 2;
const TYPING_PAUSE_MS = 300; // search once typing pauses, not on every letter
const MAX_SUGGESTIONS = 6;

// The movies matching what's typed in the top bar's search box, looked up once typing
// pauses. { status: "idle" | "loading" | "done" | "failed", movies }
export function useSearchSuggestions(text) {
  const query = text.trim();
  const [result, setResult] = useState({ query: "", status: "idle", movies: [] });

  useEffect(() => {
    if (query.length < MIN_LETTERS) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const { items } = await searchMovies({ q: query }, 1);
        if (!cancelled) setResult({ query, status: "done", movies: items.slice(0, MAX_SUGGESTIONS) });
      } catch {
        if (!cancelled) setResult({ query, status: "failed", movies: [] });
      }
    }, TYPING_PAUSE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  if (query.length < MIN_LETTERS) return { status: "idle", movies: [] };
  // Still typing, or the answer for this text hasn't come yet.
  if (result.query !== query) return { status: "loading", movies: [] };
  return result;
}

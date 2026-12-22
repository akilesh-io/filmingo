// The app's content API (api.ruscello /api/v1). Every movie, image and file comes from
// there: the frontend never contacts a content provider itself.
//
// Each request's promise is kept for the session, so components can read it with React's
// `use()`, and navigating back to a page renders instantly from memory.
import { API_URL } from "@/config";

const BASE = `${API_URL}/api/v1`;
const cache = new Map();
const failed = new Set();

function get(path) {
  if (!cache.has(path)) {
    const promise = fetch(BASE + path).then(async (res) => {
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Request failed (${res.status})`);
      }
      return res.json();
    });
    // Keep failures until clearFailedRequests() (the Retry button). Dropping them at once
    // would loop: React re-renders after an error, which would start a new fetch each time.
    promise.catch(() => failed.add(path));
    cache.set(path, promise);
  }
  return cache.get(path);
}

// { hero: Movie | null, rows: [{ id, title }] }: the server decides what home shows.
export const getHome = () => get("/home");
// { id, title, items, page, hasMore }
export const getRow = (rowId, page = 1) => get(`/rows/${encodeURIComponent(rowId)}?page=${page}`);
// { query, items, total, page, hasMore }
export const search = (query, page = 1) => get(`/search?${new URLSearchParams({ q: query, page })}`);
export const getMovie = (id) => get(`/movies/${encodeURIComponent(id)}`);
// { items }
export const getSimilar = (id) => get(`/movies/${encodeURIComponent(id)}/similar`);

// Forget failed requests, so the next render fetches them again.
export function clearFailedRequests() {
  for (const path of failed) cache.delete(path);
  failed.clear();
}

// Image and file fields are paths on the API server; make them absolute for <img>/<a>.
export const mediaUrl = (path) => (path ? API_URL + path : undefined);

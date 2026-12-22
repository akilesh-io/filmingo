import { lazy, Suspense } from "react";
import { Navigate, Outlet, Route, Routes } from "react-router";
import { Toaster } from "sonner";
import NavBar from "@/components/NavBar";
import Browse from "@/pages/Browse";
import ComingSoon from "@/pages/ComingSoon";
import MovieDetails from "@/pages/MovieDetails";
import Search from "@/pages/Search";

// The player (and Shaka) loads only when something is played.
const Watch = lazy(() => import("@/pages/Watch"));

// Every page but the player has the top navigation bar.
function WithNavBar() {
  return (
    <>
      <NavBar />
      <Outlet />
    </>
  );
}

export default function App() {
  return (
    <>
      <Routes>
        <Route element={<WithNavBar />}>
          <Route path="/" element={<Browse />} />
          <Route path="/torrents" element={<Browse source="torrent" />} />
          <Route
            path="/api-streaming"
            element={
              <ComingSoon title="API streaming">
                Movies from streaming APIs such as vidy.st, played in their own embedded player. It needs a TMDB API key to
                match movies across sources.
              </ComingSoon>
            }
          />
          <Route path="/search" element={<Search />} />
          <Route
            path="/settings"
            element={<ComingSoon title="Settings">Playback, sources and personal data settings will live here.</ComingSoon>}
          />
          <Route path="/movie/:id" element={<MovieDetails />} />
        </Route>
        <Route
          path="/watch/:id"
          element={
            <Suspense fallback={<div className="fixed inset-0 bg-black" />}>
              <Watch />
            </Suspense>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster theme="dark" />
    </>
  );
}

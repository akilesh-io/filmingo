import { lazy, Suspense } from "react";
import { Navigate, Outlet, Route, Routes } from "react-router";
import { Toaster } from "sonner";
import NavBar from "@/components/NavBar";
import { useInterfaceZoom } from "@/lib/interfaceSize";
import Browse from "@/pages/Browse";
import MovieDetails from "@/pages/MovieDetails";
import Search from "@/pages/Search";
import Settings from "@/pages/Settings";

// The player (and Shaka) loads only when something is played.
const Watch = lazy(() => import("@/pages/Watch"));

// Every page but the player has the navigation bar (on top; its sections move to the
// bottom on phones, hence the bottom padding). The pages are zoomed for TVs and very large
// screens (see lib/interfaceSize.js); --ui-zoom lets vh sizes inside undo the zoom.
function WithNavBar() {
  const zoom = useInterfaceZoom();
  return (
    <div style={{ zoom, "--ui-zoom": zoom }} className="pb-20 md:pb-0">
      <NavBar />
      <Outlet />
    </div>
  );
}

export default function App() {
  return (
    <>
      <Routes>
        <Route element={<WithNavBar />}>
          <Route path="/" element={<Browse />} />
          <Route path="/torrents" element={<Browse source="torrent" />} />
          <Route path="/api-streaming" element={<Browse source="api" />} />
          <Route path="/search" element={<Search />} />
          <Route path="/settings" element={<Settings />} />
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
      {/* Above the phone's bottom tab bar. */}
      <Toaster theme="dark" offset={{ bottom: 88 }} mobileOffset={{ bottom: 88 }} />
    </>
  );
}

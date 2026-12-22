import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router";
import { Toaster } from "sonner";
import Browse from "@/pages/Browse";
import MovieDetails from "@/pages/MovieDetails";

// The player (and Shaka) loads only when something is played.
const Watch = lazy(() => import("@/pages/Watch"));

export default function App() {
  return (
    <>
      <Routes>
        <Route path="/" element={<Browse />} />
        <Route path="/movie/:id" element={<MovieDetails />} />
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

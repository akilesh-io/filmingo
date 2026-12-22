import { Navigate, Route, Routes } from "react-router";
import { Toaster } from "sonner";
import Browse from "@/pages/Browse";
import MovieDetails from "@/pages/MovieDetails";
import Watch from "@/pages/Watch";

export default function App() {
  return (
    <>
      <Routes>
        <Route path="/" element={<Browse />} />
        <Route path="/movie/:id" element={<MovieDetails />} />
        <Route path="/watch/:id" element={<Watch />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster theme="dark" />
    </>
  );
}

import { Route, Routes } from "react-router";
import Home from "@/pages/Home";
import Room from "@/pages/Room";

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/room/:id" element={<Room />} />
      <Route path="*" element={<Home />} />
    </Routes>
  );
}

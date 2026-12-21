import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

// `/` (and any unknown path) starts a new room with a random id.
export default function Home() {
  const navigate = useNavigate();

  useEffect(() => {
    const roomId = Math.random().toString(36).slice(2);
    navigate(`/room/${roomId}`, { replace: true });
  }, [navigate]);

  return null;
}

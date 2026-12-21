import { useRouter } from "next/router";
import { useEffect } from "react";

export default function Home() {
  const router = useRouter();

  useEffect(() => {
    const roomId = Math.random().toString(36).slice(2);
    router.replace(`/room/${roomId}`);
  }, [router]);

  return null;
}

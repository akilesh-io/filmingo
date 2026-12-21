import Layout from "@/components/layout";
import { lazy, Suspense, useEffect } from "react";
import { socket } from "@/context/socketUrl";
import { useParams } from "react-router-dom";
import CopyUrl from "@/components/CopyUrl";
import { Toaster, toast } from "sonner";

const isTypingTarget = (target: EventTarget | null) =>
  target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;

const FileUpload = lazy(() => import("@/components/FileUpload"));

export default function Room() {
  const { id: roomName } = useParams();

  useEffect(() => {
    if (!roomName) return;
    // (re)join on every connect so a dropped connection gets back into the room
    const join = () => socket.emit("join", { room: roomName, socketId: socket.id });
    if (socket.connected) join();
    socket.on("connect", join);
    return () => {
      socket.off("connect", join);
    };
  }, [roomName]);

  useEffect(() => {
    // prevent the space bar from scrolling the page (it toggles playback)
    const preventSpaceScroll = (e: KeyboardEvent) => {
      if (e.code === "Space" && !isTypingTarget(e.target)) e.preventDefault();
    };
    const onNewUser = () => toast.success("New user joined");
    const onUserLeft = () => toast.error("User disconnected");

    window.addEventListener("keydown", preventSpaceScroll);
    socket.on("new", onNewUser);
    socket.on("user-disconnected", onUserLeft);
    return () => {
      window.removeEventListener("keydown", preventSpaceScroll);
      socket.off("new", onNewUser);
      socket.off("user-disconnected", onUserLeft);
    };
  }, []);

  return (
    <Layout>
      <CopyUrl />
      <Suspense fallback={null}>
        <FileUpload />
      </Suspense>
      <Toaster />
    </Layout>
  );
}

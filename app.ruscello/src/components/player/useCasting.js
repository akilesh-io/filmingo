import { useEffect, useState } from "react";
import { toast } from "sonner";
import { isTvBrowser } from "@/lib/interfaceSize";

// Casting the video to a TV with the browser's Remote Playback API: Chromecast in Chrome
// (Android and desktop), AirPlay in Safari. The browser finds the devices and shows its own
// picker; while casting, the <video> still controls playback (play, pause, seek, progress).
//
// `available`: a device to cast to is on the network (the button shows only then; never on a
// TV, nor in browsers without the API such as Firefox or the Android app's WebView).
// `state`: "disconnected", "connecting" or "connected".
export default function useCasting(videoRef) {
  const [available, setAvailable] = useState(false);
  const [state, setState] = useState("disconnected");

  useEffect(() => {
    const remote = videoRef.current?.remote;
    if (!remote || isTvBrowser()) return;

    let watchId = null;
    let stopped = false;
    remote
      .watchAvailability((isAvailable) => setAvailable(isAvailable))
      .then((id) => {
        if (stopped) remote.cancelWatchAvailability(id).catch(() => {});
        else watchId = id;
      })
      .catch(() => setAvailable(false)); // this browser can't cast this video

    const updateState = () => setState(remote.state);
    remote.addEventListener("connecting", updateState);
    remote.addEventListener("connect", updateState);
    remote.addEventListener("disconnect", updateState);
    return () => {
      stopped = true;
      if (watchId !== null) remote.cancelWatchAvailability(watchId).catch(() => {});
      remote.removeEventListener("connecting", updateState);
      remote.removeEventListener("connect", updateState);
      remote.removeEventListener("disconnect", updateState);
    };
  }, [videoRef]);

  // Opens the browser's device picker (while casting, it offers to stop).
  const chooseDevice = async () => {
    try {
      await videoRef.current.remote.prompt();
    } catch (err) {
      if (err.name === "AbortError") return; // the picker was closed
      toast.error(`Couldn't cast: ${err.message}`);
    }
  };

  return { available, state, chooseDevice };
}

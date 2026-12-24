import { useEffect, useState } from "react";
import { toast } from "sonner";
import { isPhoneOrTablet } from "@/lib/interfaceSize";

// Phones and tablets get the rotate button; TVs and computers don't.
const IS_PHONE_OR_TABLET = isPhoneOrTablet();

const isLandscape = () => window.innerWidth > window.innerHeight;

// The player's rotate button: turns the screen to landscape, or back to portrait.
// Browsers only let a page lock the screen's orientation while it is full screen, so this
// goes full screen first. Leaving full screen releases the lock. iPhone Safari can't lock
// the orientation at all: there the user is told to turn the phone.
export default function useScreenRotation(rootRef) {
  const [landscape, setLandscape] = useState(isLandscape);

  useEffect(() => {
    const onResize = () => setLandscape(isLandscape());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const rotate = async () => {
    try {
      if (!document.fullscreenElement) await rootRef.current.requestFullscreen();
      await screen.orientation.lock(landscape ? "portrait" : "landscape");
    } catch {
      toast("This browser can't turn the screen. Turn your phone instead.");
    }
  };

  return { available: IS_PHONE_OR_TABLET, landscape, rotate };
}

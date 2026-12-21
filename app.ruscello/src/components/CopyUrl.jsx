import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import DoneIcon from "@mui/icons-material/Done";
import { toast } from "sonner";
import useTvFocusable from "@/tv/useTvFocusable";

export default function CopyUrl() {
  const location = useLocation();
  const [copied, setCopied] = useState(false);
  const { ref } = useTvFocusable({ focusKey: "COPY_ROOM_LINK" });

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const copyUrl = async () => {
    const url = window.location.origin + location.pathname + location.search;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast("Copied to clipboard");
    } catch {
      toast.error("Couldn't copy the link");
    }
  };

  return (
    <div className="fixed top-4 right-4 z-50">
      <button
        ref={ref}
        type="button"
        aria-label="Copy room link"
        onClick={copyUrl}
        className="text-white bg-blue-700 hover:bg-blue-800 font-medium rounded-lg text-sm p-2.5 text-center inline-flex items-center mr-2"
      >
        {copied ? (
          <DoneIcon className="w-5 h-5" fontSize="small" />
        ) : (
          <ContentCopyIcon className="w-5 h-5" fontSize="small" />
        )}
      </button>
    </div>
  );
}

import { CopyToClipboard } from "react-copy-to-clipboard";
import { useState } from "react";
import { useLocation } from "react-router-dom";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import DoneIcon from "@mui/icons-material/Done";
import { toast } from 'sonner';

export default function CopyUrl() {
  const location = useLocation();

  const [copy, setCopy] = useState(false);
  const fullPath = window.location.origin + location.pathname + location.search;


  if (copy) {
    setTimeout(() => {
      setCopy(false);
    }, 2000);
  }

  return (
    <div className="fixed top-4 right-4 z-50">
      <CopyToClipboard
        text={fullPath}
        onCopy={() => {
          setCopy(true)
          toast("Copied to clipboard");
        }
        }
      >
        <button
          type="button"
          className="text-white bg-blue-700 hover:bg-blue-800 font-medium rounded-lg text-sm p-2.5 text-center inline-flex items-center mr-2 "
        >
          {copy ? (
            <DoneIcon className="w-5 h-5" fontSize="small" />
          ) : (
            <ContentCopyIcon className="w-5 h-5" fontSize="small" />
          )}
        </button>
      </CopyToClipboard>
    </div>
  );
}

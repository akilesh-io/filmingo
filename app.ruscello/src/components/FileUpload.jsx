import { lazy, Suspense, useEffect, useState } from "react";
import { socket } from "@/context/socketUrl";
import { useParams } from "react-router";
import { setFocus } from "@/tv/navigation";
import { getRemoteAction } from "@/tv/remoteKeys";
import useTvFocusable from "@/tv/useTvFocusable";

const Video = lazy(() => import("./video"));

const URL_INPUT_FOCUS_KEY = "URL_INPUT";

// A button a remote can focus; Enter clicks it.
function FocusButton({ focusKey, ...props }) {
  const { ref } = useTvFocusable({ focusKey });
  return <button ref={ref} type="button" {...props} />;
}

// The URL box. Remote navigation only highlights it; Enter starts editing (real DOM focus,
// which opens the TV's on-screen keyboard). While editing, Enter submits and Back/Esc stops editing.
function UrlInput({ onChange, onSubmit }) {
  const { ref } = useTvFocusable({
    focusKey: URL_INPUT_FOCUS_KEY,
    onEnterPress: () => ref.current?.focus(),
  });
  const onKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.currentTarget.blur();
      onSubmit();
    } else if (getRemoteAction(e) === "back") {
      e.preventDefault();
      e.currentTarget.blur();
    }
  };
  return (
    <input
      ref={ref}
      type="url"
      id="url"
      name="url"
      placeholder="Paste a video link"
      className="bg-gray-700 h-10 px-5 rounded-full text-sm text-gray-200"
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKeyDown}
    />
  );
}

const FileUpload = () => {
  const [dragging, setDragging] = useState(false);
  const [file, setFile] = useState(null);
  const [url, setUrl] = useState(null);
  const [title, setTitle] = useState(null);
  const { id: roomName } = useParams();

  const handleDragEnter = (event) => {
    event.preventDefault();
    setDragging(true);
  };

  const handleDragOver = (event) => {
    event.preventDefault();
    setDragging(true);
  };

  const handleDragLeave = (event) => {
    event.preventDefault();
    setDragging(false);
  };

  const handleDrop = (event) => {
    event.preventDefault();
    setDragging(false);

    const file = event.dataTransfer.files[0];
    setFile(URL.createObjectURL(file));
  };

  const handleFileChange = (event) => {
    const file = event.target.files[0]; // Displays the file name
    setFile(URL.createObjectURL(file)); // Displays the file blob
  };

  function handleClick() {
    const fileInput = document.querySelector('input[type="file"]');
    fileInput.click();
  }

  function handleSearch() {
    if (!url) return;
    setFile(null);
    setTitle(url);
    socket.emit("room-video-id", url, { room: roomName });
  }

  const showingPicker = !file && !title;

  // On the picker screen, start remote focus on the URL box (the only way to pick a video on a TV).
  useEffect(() => {
    if (showingPicker) setFocus(URL_INPUT_FOCUS_KEY);
  }, [showingPicker]);

  useEffect(() => {
    const onRoomVideo = (videoUrl) => setTitle(videoUrl);
    socket.on("room-video-id", onRoomVideo);
    return () => {
      socket.off("room-video-id", onRoomVideo);
    };
  }, []);

  return (
    <div className="flex flex-col items-center justify-center h-screen bg-gray-100 dark:bg-gray-900">
      <input type="file" className="hidden" onChange={handleFileChange} />
      {!showingPicker ? (
        <div className="flex flex-col items-center justify-center">
          <div>
            <Suspense fallback={null}>
              <Video videoFilePath={file || title || ""} />
            </Suspense>
          </div>

          <FocusButton
            focusKey="CLEAR_VIDEO"
            className="bg-blue-500 hover:bg-blue-700 text-white py-2 px-4 rounded-full"
            onClick={() => {
              setFile(null);
              setTitle(null);
            }}
          >
            Clear
          </FocusButton>
        </div>
      ) : (
        <div
          className={`relative border-2 border-dashed rounded-md p-4 ${
            dragging ? "border-blue-500" : "border-gray-500 p-20"
          }`}
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <div className="text-center">
            <div>
              <p className="text-gray-500 mb-2">
                Drag and drop your file here
              </p>
              <p className="text-gray-300 text-xs">
                or{" "}
                <FocusButton
                  focusKey="SELECT_FILE"
                  className="text-blue-500 underline"
                  onClick={handleClick}
                >
                  select a file
                </FocusButton>{" "}
                from your computer
              </p>
            </div>
            <div className="flex items-center justify-center">
              <p className="text-gray-500 mb-2 pl-2">or</p>
            </div>
            <div>
              <div className="flex items-center justify-center gap-2 text-gray-600">
                <UrlInput onChange={setUrl} onSubmit={handleSearch} />
                <FocusButton focusKey="URL_SUBMIT" aria-label="Play this link" className="h-10 w-10 inline-flex items-center justify-center rounded-full bg-gray-700 text-blue-500" onClick={handleSearch}>
                  <svg className="h-4 w-4 fill-current" xmlns="http://www.w3.org/2000/svg" version="1.1" id="Capa_1" x="0px" y="0px" viewBox="0 0 56.966 56.966" width="512px" height="512px">
                    <path d="M55.146,51.887L41.588,37.786c3.486-4.144,5.396-9.358,5.396-14.786c0-12.682-10.318-23-23-23s-23,10.318-23,23  s10.318,23,23,23c4.761,0,9.298-1.436,13.177-4.162l13.661,14.208c0.571,0.593,1.339,0.92,2.162,0.92  c0.779,0,1.518-0.297,2.079-0.837C56.255,54.982,56.293,53.08,55.146,51.887z M23.984,6c9.374,0,17,7.626,17,17s-7.626,17-17,17  s-17-7.626-17-17S14.61,6,23.984,6z" />
                  </svg>
                </FocusButton>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default FileUpload;

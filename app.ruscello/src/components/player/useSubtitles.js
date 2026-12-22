import { useEffect, useRef, useState } from "react";
import { getSubtitles, getSubtitleText } from "@/api/catalog";
import { setSetting, useSetting } from "@/lib/settings";
import { parseSubtitles, readSubtitleFile } from "@/lib/subtitles";

const FILE_ID = "file";

// Subtitle tracks for the player: those shipped in the torrent (listed from
// `subtitlesPath`), plus one loaded from the device. Picks the last-used language
// (the "subtitleLanguage" setting) when the torrent has it.
//
// Returns { tracks: [{ id, label }], loading, selected, cues, error, select(id | ""), loadFile(File) }.
export default function useSubtitles(subtitlesPath) {
  const preferred = useSetting("subtitleLanguage");
  const [tracks, setTracks] = useState([]);
  const [loading, setLoading] = useState(Boolean(subtitlesPath));
  const [selected, setSelected] = useState("");
  const [cues, setCues] = useState([]);
  const [error, setError] = useState(null);
  const request = useRef(0); // the latest selection wins over slower earlier ones

  const show = async (id, load, language) => {
    const n = ++request.current;
    setSelected(id);
    setError(null);
    if (!id) {
      setCues([]);
      setSetting("subtitleLanguage", "");
      return;
    }
    try {
      const parsed = parseSubtitles(await load());
      if (n !== request.current) return;
      if (parsed.length === 0) throw new Error("No subtitles found in that file");
      setCues(parsed);
      if (language !== undefined) setSetting("subtitleLanguage", language ?? "");
    } catch (err) {
      if (n !== request.current) return;
      setSelected("");
      setCues([]);
      setError(err.message);
    }
  };

  useEffect(() => {
    if (!subtitlesPath) return;
    let stop = false;
    getSubtitles(subtitlesPath)
      .then(({ items }) => {
        if (stop) return;
        const list = items.map((s) => ({ id: s.id, label: s.label, language: s.language, file: s.file }));
        setTracks((prev) => [...list, ...prev.filter((t) => t.id === FILE_ID)]);
        setLoading(false);
        const pick = preferred && list.find((t) => t.language === preferred);
        if (pick) show(pick.id, () => getSubtitleText(pick.file), pick.language);
      })
      .catch(() => !stop && setLoading(false));
    return () => {
      stop = true;
    };
    // Only when the source changes: picking a language later doesn't reload the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subtitlesPath]);

  const select = (id) => {
    const track = tracks.find((t) => t.id === id);
    if (!id || !track) return show("", null);
    if (track.id === FILE_ID) return show(FILE_ID, () => track.text);
    return show(id, () => getSubtitleText(track.file), track.language);
  };

  const loadFile = async (file) => {
    const text = await readSubtitleFile(file);
    setTracks((prev) => [...prev.filter((t) => t.id !== FILE_ID), { id: FILE_ID, label: file.name, text }]);
    return show(FILE_ID, () => text);
  };

  return { tracks: tracks.map(({ id, label }) => ({ id, label })), loading, selected, cues, error, select, loadFile };
}

// The torrent player's hooks: subtitles (and their parsing), audio delay, casting, touch
// and mouse gestures, and screen rotation.
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { getSubtitles, getSubtitleText, searchOnlineSubtitles } from "@/lib/api";
import { setSetting, useSetting, isTvBrowser, isPhoneOrTablet } from "@/lib/settings";

const FILE_ID = "file";
const ONLINE_ID = "online";
const isAddedTrack = (track) => track.id === FILE_ID || track.id === ONLINE_ID;

// Subtitle tracks for the player: those shipped in the torrent (listed from
// `subtitlesPath`), plus one loaded from the device and one found online. Picks the
// last-used language (the "subtitleLanguage" setting) when the torrent has it.
//
// Returns { tracks: [{ id, label }], loading, selected, cues, error, preferredLanguage,
//   select(id | ""), loadFile(File), searchOnline(language) -> Promise<results>, addOnline(result) }.
export function useSubtitles(subtitlesPath) {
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
        setTracks((prev) => [...list, ...prev.filter(isAddedTrack)]);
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

  const searchOnline = (language) => searchOnlineSubtitles(subtitlesPath, language);

  // A subtitle found online becomes the "online" track (replacing an earlier one) and shows.
  const addOnline = (result) => {
    const track = { id: ONLINE_ID, label: `${result.languageName} · online`, language: result.language, file: result.file };
    setTracks((prev) => [...prev.filter((t) => t.id !== ONLINE_ID), track]);
    return show(ONLINE_ID, () => getSubtitleText(result.file), result.language);
  };

  return {
    tracks: tracks.map(({ id, label }) => ({ id, label })),
    loading,
    selected,
    cues,
    error,
    preferredLanguage: preferred,
    select,
    loadFile,
    searchOnline,
    addOnline,
  };
}

// Subtitles for the player: parse WebVTT or SRT into cues, and find the cues showing at a
// given time. The player draws them itself (not with <track>), so their timing can be
// shifted live and their size suits a TV.

// Languages offered in the player's online subtitle search, with OpenSubtitles' codes
// (ISO 639-2, its "B" forms: fre, ger, chi, dut; pob is Brazilian Portuguese).
export const SUBTITLE_LANGUAGES = [
  { code: "eng", name: "English" },
  { code: "tam", name: "Tamil" },
  { code: "hin", name: "Hindi" },
  { code: "mal", name: "Malayalam" },
  { code: "tel", name: "Telugu" },
  { code: "kan", name: "Kannada" },
  { code: "ben", name: "Bengali" },
  { code: "spa", name: "Spanish" },
  { code: "fre", name: "French" },
  { code: "ger", name: "German" },
  { code: "ita", name: "Italian" },
  { code: "por", name: "Portuguese" },
  { code: "pob", name: "Portuguese (Brazil)" },
  { code: "ara", name: "Arabic" },
  { code: "chi", name: "Chinese" },
  { code: "jpn", name: "Japanese" },
  { code: "kor", name: "Korean" },
  { code: "rus", name: "Russian" },
  { code: "tur", name: "Turkish" },
  { code: "ind", name: "Indonesian" },
];

const TIME = /(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;

function seconds(stamp) {
  const m = TIME.exec(stamp);
  if (!m) return null;
  const [, h = "0", min, s, ms] = m;
  return Number(h) * 3600 + Number(min) * 60 + Number(s) + Number(ms.padEnd(3, "0")) / 1000;
}

// Strip markup the overlay doesn't render ({\an8}, <font>, VTT voice/class tags), keep
// italics and bold as plain text.
const clean = (line) => line.replace(/\{\\[^}]*\}/g, "").replace(/<\/?[^>]+>/g, "").trim();

// WebVTT or SRT text -> [{ start, end, text }] sorted by start (seconds).
function parseSubtitles(text) {
  const cues = [];
  const blocks = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split("\n");
    const at = lines.findIndex((l) => l.includes("-->"));
    if (at === -1) continue;
    const [from, to] = lines[at].split("-->");
    const start = seconds(from);
    const end = seconds(to);
    const body = lines.slice(at + 1).map(clean).filter(Boolean).join("\n");
    if (start === null || end === null || end <= start || !body) continue;
    cues.push({ start, end, text: body });
  }
  return cues.sort((a, b) => a.start - b.start);
}

// The texts showing at time `t` (cues can overlap). Binary search, then scan the few
// cues that started earlier and may still be showing.
export function cuesAt(cues, t) {
  let lo = 0;
  let hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].start <= t) lo = mid + 1;
    else hi = mid;
  }
  const showing = [];
  for (let i = lo - 1; i >= 0 && i >= lo - 20; i--) if (cues[i].end > t) showing.unshift(cues[i].text);
  return showing;
}

// A subtitle file from the device (a File): decoded as UTF-8, else Windows-1252.
async function readSubtitleFile(file) {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

const MAX_DELAY = 5;

// Delay a <video>'s sound by `seconds` (0 to 5), for files whose sound comes before the
// picture. Web Audio routes the element's sound through a delay; the graph is only built
// once a delay is first set (it then owns the element's sound until unmount). The media
// must be CORS-enabled (the <video> has crossOrigin="anonymous"), or Web Audio gets silence.
//
// Sound can only be made later, not earlier: a browser can't play sound before the picture.
export function useAudioDelay(videoRef, seconds) {
  const graph = useRef(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || (!graph.current && seconds <= 0)) return;
    if (!graph.current) {
      const AudioCtx = window.AudioContext ?? window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(video);
      const delay = ctx.createDelay(MAX_DELAY);
      source.connect(delay).connect(ctx.destination);
      graph.current = { ctx, delay };
    }
    const { ctx, delay } = graph.current;
    delay.delayTime.setValueAtTime(Math.min(Math.max(seconds, 0), MAX_DELAY), ctx.currentTime);
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
  }, [videoRef, seconds]);

  useEffect(
    () => () => {
      graph.current?.ctx.close().catch(() => {});
      graph.current = null;
    },
    []
  );
}

// Casting the video to a TV with the browser's Remote Playback API: Chromecast in Chrome
// (Android and desktop), AirPlay in Safari. The browser finds the devices and shows its own
// picker; while casting, the <video> still controls playback (play, pause, seek, progress).
//
// `available`: a device to cast to is on the network (the button shows only then; never on a
// TV, nor in browsers without the API such as Firefox or the Android app's WebView).
// `state`: "disconnected", "connecting" or "connected".
export function useCasting(videoRef) {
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

// Touch and trackpad gestures for the player (MX Player / VLC style):
// - Touch: swipe up/down on the right half for volume, on the left half for brightness;
//   swipe sideways to seek (previewed while dragging, applied on release); tap to show or
//   hide the controls; double-tap the left or right third to skip back or forward.
// - Mouse/trackpad: scroll sideways to seek (applied once scrolling stops), up/down for volume.
// Gestures that start on a control (button, slider, dialog) are left to it.
//
// Returns the pointer/wheel handlers for the player's root element, `flashIndicator(value)`
// to show the indicator for a moment (the desktop's arrow keys use it), and `indicator`, what
// to show while a gesture runs: { kind: "volume" | "brightness", value (0..1.5) } or
// { kind: "seek", delta, target } (seconds).
const SWIPE_SEEK_SECONDS = 90; // a swipe across the whole width
const WHEEL_SEEK_PER_PX = 0.1;
const WHEEL_VOLUME_PER_PX = 0.0015;
const START_PX = 16; // movement before a touch counts as a swipe
const TAP_MS = 300;
const DOUBLE_TAP_MS = 300;
const WHEEL_COMMIT_MS = 450;
const INDICATOR_MS = 700;
const BRIGHTNESS_RANGE = [0.25, 1.5];

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const onControl = (target) => target instanceof Element && target.closest("button, a, input, [role=slider], [role=dialog]");

export function useGestures({ getVideo, brightness, setBrightness, onSeek, onSkip, onTap, onActivity }) {
  const [indicator, setIndicator] = useState(null);
  const touch = useRef(null);
  const lastTap = useRef(null);
  const wheel = useRef(null); // { time, delta } while scroll-seeking
  const wheelTimer = useRef(null);
  const hideTimer = useRef(null);

  const show = (value) => {
    clearTimeout(hideTimer.current);
    setIndicator(value);
  };
  const hideSoon = () => {
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setIndicator(null), INDICATOR_MS);
  };
  useEffect(
    () => () => {
      clearTimeout(hideTimer.current);
      clearTimeout(wheelTimer.current);
    },
    []
  );

  const duration = () => getVideo()?.duration || 0;
  const seekTarget = (from, delta) => clamp(from + delta, 0, Math.max(0, duration() - 1));

  const onPointerDown = (e) => {
    if (e.pointerType !== "touch" || onControl(e.target)) return;
    const v = getVideo();
    const rect = e.currentTarget.getBoundingClientRect();
    touch.current = {
      id: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      t0: Date.now(),
      rect,
      side: e.clientX - rect.left < rect.width / 2 ? "left" : "right",
      mode: null,
      volume: v?.muted ? 0 : (v?.volume ?? 1),
      brightness,
      time: v?.currentTime ?? 0,
      target: null,
    };
  };

  const onPointerMove = (e) => {
    const t = touch.current;
    if (!t || e.pointerId !== t.id) return;
    const dx = e.clientX - t.x0;
    const dy = e.clientY - t.y0;
    if (!t.mode) {
      if (Math.hypot(dx, dy) < START_PX) return;
      t.mode = Math.abs(dx) > Math.abs(dy) ? "seek" : t.side === "right" ? "volume" : "brightness";
    }
    onActivity?.();
    if (t.mode === "seek") {
      const delta = (dx / t.rect.width) * SWIPE_SEEK_SECONDS;
      t.target = seekTarget(t.time, delta);
      show({ kind: "seek", delta: t.target - t.time, target: t.target });
    } else if (t.mode === "volume") {
      const value = clamp(t.volume - dy / (t.rect.height * 0.6), 0, 1);
      const v = getVideo();
      if (v) {
        v.volume = value;
        v.muted = value === 0;
      }
      show({ kind: "volume", value });
    } else {
      const [lo, hi] = BRIGHTNESS_RANGE;
      const value = clamp(t.brightness - (dy / (t.rect.height * 0.6)) * (hi - lo), lo, hi);
      setBrightness(value);
      show({ kind: "brightness", value });
    }
  };

  const onPointerUp = (e) => {
    const t = touch.current;
    if (!t || e.pointerId !== t.id) return;
    touch.current = null;
    if (t.mode === "seek" && t.target !== null) onSeek(t.target);
    if (t.mode) return hideSoon();
    if (Date.now() - t.t0 > TAP_MS) return;

    // A tap: toggle the controls. A second tap on a side third soon after: skip.
    const third = (e.clientX - t.rect.left) / t.rect.width;
    const zone = third < 1 / 3 ? "left" : third > 2 / 3 ? "right" : "middle";
    const prev = lastTap.current;
    if (prev && Date.now() - prev.at < DOUBLE_TAP_MS && prev.zone === zone && zone !== "middle") {
      lastTap.current = null;
      onSkip(zone === "right" ? 1 : -1);
      onTap(); // undo the first tap's toggle
      return;
    }
    lastTap.current = { at: Date.now(), zone };
    onTap();
  };

  const onPointerCancel = () => {
    touch.current = null;
    hideSoon();
  };

  const onWheel = (e) => {
    if (onControl(e.target)) return;
    const v = getVideo();
    if (!v) return;
    onActivity?.();
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      // Sideways: accumulate, show the target, seek once the scrolling stops.
      const prev = wheel.current ?? { time: v.currentTime, delta: 0 };
      const w = { time: prev.time, delta: prev.delta + e.deltaX * WHEEL_SEEK_PER_PX };
      wheel.current = w;
      const target = seekTarget(w.time, w.delta);
      show({ kind: "seek", delta: target - w.time, target });
      clearTimeout(wheelTimer.current);
      wheelTimer.current = setTimeout(() => {
        wheel.current = null;
        onSeek(target);
        hideSoon();
      }, WHEEL_COMMIT_MS);
    } else if (e.deltaY) {
      const value = clamp((v.muted ? 0 : v.volume) - e.deltaY * WHEEL_VOLUME_PER_PX, 0, 1);
      v.volume = value;
      v.muted = value === 0;
      show({ kind: "volume", value });
      hideSoon();
    }
  };

  const flashIndicator = (value) => {
    show(value);
    hideSoon();
  };

  return { indicator, flashIndicator, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onWheel } };
}

// Phones and tablets get the rotate button; TVs and computers don't.
const IS_PHONE_OR_TABLET = isPhoneOrTablet();

const isLandscape = () => window.innerWidth > window.innerHeight;

// The player's rotate button: turns the screen to landscape, or back to portrait.
// Browsers only let a page lock the screen's orientation while it is full screen, so this
// goes full screen first. Leaving full screen releases the lock. iPhone Safari can't lock
// the orientation at all: there the user is told to turn the phone.
export function useScreenRotation(rootRef) {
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

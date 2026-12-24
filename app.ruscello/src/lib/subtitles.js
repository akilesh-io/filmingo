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
export function parseSubtitles(text) {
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
export async function readSubtitleFile(file) {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

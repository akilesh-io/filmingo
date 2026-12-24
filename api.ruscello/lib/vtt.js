// Subtitle file bytes (SRT or WebVTT) -> WebVTT text, without ad cues (lib/subtitleAds.js).
const { removeSubtitleAds } = require("./subtitleAds");

// UTF-8 when the bytes are valid UTF-8 (other encodings almost never are). Otherwise
// `encoding`, the character set the source names (OpenSubtitles does, e.g. "CP1251", but
// it is a guess and is sometimes wrong), and Windows-1252 when it names none.
function decode(bytes, encoding) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Not UTF-8.
  }
  try {
    return new TextDecoder(encoding || "windows-1252").decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes); // a name TextDecoder doesn't know
  }
}

function toVtt(bytes, encoding) {
  let text = decode(bytes, encoding);
  text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!text.startsWith("WEBVTT")) {
    // SRT timestamps use a comma before the milliseconds.
    text = "WEBVTT\n\n" + text.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2");
  }
  return removeSubtitleAds(text);
}

module.exports = { toVtt };

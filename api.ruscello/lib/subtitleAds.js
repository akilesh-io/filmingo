// Removes advertising cues from subtitles before the API serves them. Release groups and
// subtitle sites put their own lines into the files, such as "Downloaded from YTS.BZ" or
// "Advertise your product or brand here", usually in the first and last seconds.
//
// A cue is dropped when one of its lines matches an ad phrase, or when every line is just a
// web address. Ordinary dialogue is kept, even when it mentions a website.

const AD_PHRASES = [
  /downloaded from/i,
  /\byify\b/i,
  /\byts\.\w+/i,
  /advertise your (product|brand)/i,
  /opensubtitles/i,
  /\bosdb\.\w+/i,
  /watch online movies/i,
  /\bsubscene\b/i,
  /\baddic7ed\b/i,
  /\bpodnapisi\b/i,
  /become (a )?vip member/i,
  /support us and become/i,
  /\b(subtitles?|subs|captions?) (by|from|ripped by|synced by|downloaded from|provided by)\b/i,
  /\b(re)?sync(ed|hronized)?( and corrected)? by\b/i,
  /\bripped by\b/i,
];

const WEB_ADDRESS = /^(https?:\/\/)?(www\.)?[\w-]+(\.[\w-]+)*\.[a-z]{2,6}(\/\S*)?$/i;

function isAdLine(line) {
  return AD_PHRASES.some((phrase) => phrase.test(line));
}

function isAdCue(textLines) {
  const lines = textLines.map((line) => line.replace(/<[^>]+>/g, "").trim()).filter(Boolean);
  if (lines.length === 0) return false;
  if (lines.some(isAdLine)) return true;
  return lines.every((line) => WEB_ADDRESS.test(line));
}

// Takes WebVTT text, returns it without the ad cues. Blocks without a timing line (the
// header, NOTE and STYLE blocks) are kept as they are.
function removeSubtitleAds(vtt) {
  const blocks = vtt.split(/\n{2,}/);
  const kept = blocks.filter((block) => {
    const lines = block.split("\n");
    const timingIndex = lines.findIndex((line) => line.includes("-->"));
    if (timingIndex === -1) return true;
    return !isAdCue(lines.slice(timingIndex + 1));
  });
  return kept.join("\n\n");
}

module.exports = { removeSubtitleAds };

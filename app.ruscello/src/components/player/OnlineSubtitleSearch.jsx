import { useEffect, useEffectEvent, useState } from "react";
import { ArrowLeftIcon, CheckCircleFillIcon, DownloadIcon } from "@primer/octicons-react";
import { SUBTITLE_LANGUAGES } from "@/lib/subtitles";
import { setFocus } from "@/tv/navigation";
import TvButton from "@/tv/TvButton";
import { chipClass as chip } from "./chipClass";

const DEFAULT_LANGUAGE = "eng";
const compactNumber = new Intl.NumberFormat("en", { notation: "compact" });

const languageFocusKey = (code) => `PS_OS_LANG_${code}`;

// The settings panel's "Search online" view, like VLC's and MX Player's subtitle search:
// pick a language, then a subtitle. The ones made for this exact video file come first,
// marked "Matches this video" (they are in sync).
//
// onSearch(language) -> Promise<[{ id, label, fileName, languageName, downloads,
//   hearingImpaired, matchesVideo }]>; onPick(result); onBack() returns to the settings.
export default function OnlineSubtitleSearch({ initialLanguage, onSearch, onPick, onBack }) {
  const startLanguage = SUBTITLE_LANGUAGES.some((l) => l.code === initialLanguage) ? initialLanguage : DEFAULT_LANGUAGE;
  const [language, setLanguage] = useState(startLanguage);
  // The last answer, for the language it was asked for: while it is for another one, the
  // search is still running.
  const [answer, setAnswer] = useState({ language: null, results: [], error: null });

  const search = useEffectEvent((code) => onSearch(code));
  useEffect(() => {
    let stop = false;
    search(language).then(
      (results) => !stop && setAnswer({ language, results, error: null }),
      (err) => !stop && setAnswer({ language, results: [], error: err.message }),
    );
    return () => {
      stop = true;
    };
  }, [language]);

  useEffect(() => {
    setFocus(languageFocusKey(startLanguage));
    // Only when the view opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const searching = answer.language !== language;
  const languageName = SUBTITLE_LANGUAGES.find((l) => l.code === language)?.name;

  return (
    <>
      <div className="flex items-center gap-3 pb-2">
        <TvButton focusKey="PS_OS_BACK" aria-label="Back to settings" className={`${chip(false)} px-3`} onClick={onBack}>
          <ArrowLeftIcon size={16} />
        </TvButton>
        <h3 className="text-lg font-semibold text-white">Search subtitles online</h3>
      </div>

      <section className="py-5">
        <h4 className="text-xs font-semibold uppercase tracking-widest text-muted">Language</h4>
        <div className="mt-3 flex flex-wrap gap-2">
          {SUBTITLE_LANGUAGES.map((l) => (
            <TvButton
              key={l.code}
              focusKey={languageFocusKey(l.code)}
              role="radio"
              aria-checked={l.code === language}
              className={chip(l.code === language)}
              onClick={() => setLanguage(l.code)}
            >
              {l.name}
            </TvButton>
          ))}
        </div>
      </section>

      <section className="py-5" aria-live="polite" aria-busy={searching}>
        <h4 className="text-xs font-semibold uppercase tracking-widest text-muted">Results</h4>
        <div className="mt-3 flex flex-col gap-2 pb-6">
          {searching && <p className="text-sm text-muted">Searching OpenSubtitles…</p>}
          {!searching && answer.error && <p className="text-sm text-danger-soft">{answer.error}</p>}
          {!searching && !answer.error && answer.results.length === 0 && (
            <p className="text-sm text-muted">No {languageName} subtitles found for this movie.</p>
          )}
          {!searching &&
            answer.results.map((result) => <ResultButton key={result.id} result={result} onPick={() => onPick(result)} />)}
        </div>
      </section>
    </>
  );
}

function ResultButton({ result, onPick }) {
  return (
    <TvButton
      focusKey={`PS_OS_RESULT_${result.id}`}
      title={result.fileName}
      className="w-full rounded-lg bg-white/5 px-4 py-3 text-left hover:bg-white/10"
      onClick={onPick}
    >
      <span className="block truncate text-sm font-medium text-white">{result.label}</span>
      <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        {result.matchesVideo && (
          <span className="inline-flex items-center gap-1 font-semibold text-ok">
            <CheckCircleFillIcon size={12} /> Matches this video
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <DownloadIcon size={12} /> {compactNumber.format(result.downloads)}
        </span>
        {result.hearingImpaired && <span>Hearing impaired</span>}
      </span>
    </TvButton>
  );
}

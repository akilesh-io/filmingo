import { useEffect, useEffectEvent, useRef, useState } from "react";
import { CheckIcon, SearchIcon, UploadIcon, XIcon } from "@primer/octicons-react";
import { FocusContext, setFocus } from "@/tv/navigation";
import { getRemoteAction } from "@/tv/remoteKeys";
import TvButton from "@/tv/TvButton";
import useTvFocusable from "@/tv/useTvFocusable";
import { chipClass as chip } from "./chipClass";
import OnlineSubtitleSearch from "./OnlineSubtitleSearch";

const SUBTITLE_SIZES = [
  { value: "small", label: "Small" },
  { value: "medium", label: "Medium" },
  { value: "large", label: "Large" },
];

const signed = (s) => `${s > 0 ? "+" : s < 0 ? "−" : ""}${Math.abs(s).toFixed(1)} s`;

// The player's settings: subtitles (track, file from the device, timing, size), sound
// (track, timing) and version. A side panel on the right, with a round Close button
// floating just outside its top-left corner (it stays there while the panel scrolls; on
// phones the panel leaves room for it). A focus boundary, so the remote stays inside;
// Back or Close closes it. "Search online…" swaps the settings for the online subtitle
// search (OnlineSubtitleSearch), which Back leaves.
//
// subtitles: { tracks: [{ id, label }], selected, loading, onSelect(id | ""), onLoadFile(File),
//              preferredLanguage, onSearch(language), onPickOnline(result),
//              delay, onDelay(seconds), size, onSize(size) }
// audio:     { tracks: [{ id, label, active }], onSelect(id), delay, onDelay(seconds) }
// versions:  { items: [{ id, label }], current, onSelect(id) }
export default function SettingsPanel({ subtitles, audio, versions, onClose }) {
  const { ref, focusKey } = useTvFocusable({ focusKey: "PLAYER_SETTINGS", isFocusBoundary: true });
  const fileRef = useRef(null);
  const [searching, setSearching] = useState(false);

  const leaveSearch = () => {
    setSearching(false);
    // After React has put the settings back.
    requestAnimationFrame(() => setFocus(SEARCH_FOCUS_KEY));
  };

  const focusFirst = useEffectEvent(() => setFocus(`PS_SUB_${subtitles.selected || "off"}`));
  const onKey = useEffectEvent((e) => {
    if (getRemoteAction(e) !== "back") return;
    e.preventDefault();
    e.stopPropagation();
    if (searching) leaveSearch();
    else onClose();
  });

  const pickOnline = (result) => {
    subtitles.onPickOnline(result);
    setSearching(false);
    requestAnimationFrame(() => setFocus("PS_SUB_online"));
  };
  useEffect(() => {
    focusFirst();
    const listener = (e) => onKey(e);
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, []);

  return (
    // Spans the screen only to lay out the button beside the panel: clicks on its empty
    // part go through to the player (pointer-events-none).
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Player settings"
      className="pointer-events-none absolute inset-0 z-30 flex justify-end"
    >
      <FocusContext.Provider value={focusKey}>
        <div ref={ref} className="flex w-full justify-end">
          <TvButton
            focusKey="PS_CLOSE"
            aria-label="Close settings"
            className="round-focus pointer-events-auto mx-3 mt-4 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink-950/90 text-white shadow-lg hover:bg-ink-700"
            onClick={onClose}
          >
            <XIcon size={20} />
          </TvButton>
          {/* `relative`: the offset parent, so navigation accounts for this list's scroll.
              pt-14: the options start below Close, so Up from the first row reaches it. */}
          {/* Keyed by the view, so each starts scrolled to the top. */}
          <div
            key={searching ? "search" : "settings"}
            className="pointer-events-auto relative h-full w-full max-w-md divide-y divide-white/10 overflow-y-auto bg-ink-950/95 px-6 pt-14 shadow-2xl backdrop-blur"
          >
            {searching ? (
              <OnlineSubtitleSearch
                initialLanguage={subtitles.preferredLanguage}
                onSearch={subtitles.onSearch}
                onPick={pickOnline}
                onBack={leaveSearch}
              />
            ) : (
              <>
                <Section title="Subtitles">
                  <Options
                    prefix="PS_SUB_"
                    items={[{ id: "", label: "Off" }, ...subtitles.tracks]}
                    selected={subtitles.selected}
                    onSelect={subtitles.onSelect}
                  />
                  {/* The ways to add subtitles: a line of their own, under the tracks, so the
                      remote moves between them with Right and reaches them with Down. */}
                  <div className="flex w-full flex-wrap gap-2">
                    {subtitles.onSearch && (
                      <TvButton focusKey={SEARCH_FOCUS_KEY} className={chip(false)} onClick={() => setSearching(true)}>
                        <SearchIcon size={16} /> Search online…
                      </TvButton>
                    )}
                    <TvButton focusKey="PS_SUB_FILE" className={chip(false)} onClick={() => fileRef.current?.click()}>
                      <UploadIcon size={16} /> From this device…
                    </TvButton>
                  </div>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".srt,.vtt,text/vtt,application/x-subrip"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) subtitles.onLoadFile(file);
                      e.target.value = "";
                    }}
                  />
                  {subtitles.loading && <p className="w-full text-sm text-muted">Loading the subtitle list…</p>}
                </Section>

                <Section title="Subtitle timing" hint="Later if the words come before the speech.">
                  <Stepper prefix="PS_SUBDELAY" value={subtitles.delay} onChange={subtitles.onDelay} steps={[1, 0.1]} format={signed} />
                </Section>

                <Section title="Subtitle size">
                  <Options
                    prefix="PS_SIZE_"
                    items={SUBTITLE_SIZES.map((s) => ({ id: s.value, label: s.label }))}
                    selected={subtitles.size}
                    onSelect={subtitles.onSize}
                  />
                </Section>

                {audio.tracks.length > 1 && (
                  <Section title="Audio" hint="Switches at once, from where you are.">
                    <Options
                      prefix="PS_AUDIO_"
                      items={audio.tracks}
                      selected={audio.tracks.find((t) => t.active)?.id}
                      onSelect={audio.onSelect}
                    />
                  </Section>
                )}

                <Section title="Audio timing" hint="Delay the sound if it comes before the picture.">
                  <Stepper
                    prefix="PS_AUDIODELAY"
                    value={audio.delay}
                    onChange={(v) => audio.onDelay(Math.max(0, v))}
                    steps={[0.5, 0.1]}
                    format={signed}
                    min={0}
                  />
                </Section>

                {versions.items.length > 1 && (
                  <Section title="Version" hint="Switches from where you are.">
                    <Options prefix="PS_VERSION_" items={versions.items} selected={versions.current} onSelect={versions.onSelect} />
                  </Section>
                )}
              </>
            )}
          </div>
        </div>
      </FocusContext.Provider>
    </div>
  );
}

const SEARCH_FOCUS_KEY = "PS_SUB_SEARCH";

function Section({ title, hint, children }) {
  return (
    <section className="py-5">
      <h3 className="text-xs font-semibold uppercase tracking-widest text-muted">{title}</h3>
      {hint && <p className="mt-1 text-xs text-muted/80">{hint}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">{children}</div>
    </section>
  );
}

function Options({ prefix, items, selected, onSelect }) {
  return items.map((item) => {
    const isSelected = (item.id || "") === (selected || "");
    return (
      <TvButton
        key={item.id || "off"}
        focusKey={`${prefix}${item.id || "off"}`}
        role="radio"
        aria-checked={isSelected}
        className={chip(isSelected)}
        onClick={() => onSelect(item.id)}
      >
        {item.label}
        {isSelected && <CheckIcon size={16} />}
      </TvButton>
    );
  });
}

// − and + buttons for each step size, the value in the middle, and Reset.
function Stepper({ prefix, value, onChange, steps, format, min = -Infinity }) {
  const round = (v) => Math.round(v * 10) / 10;
  return (
    <>
      {steps.map((s) => (
        <TvButton
          key={`-${s}`}
          focusKey={`${prefix}_-${s}`}
          className={chip(false)}
          disabled={value - s < min - 1e-9}
          onClick={() => onChange(round(value - s))}
        >
          −{s}
        </TvButton>
      ))}
      <span className="min-w-16 text-center text-base font-semibold tabular-nums text-white" aria-live="polite">
        {format(value)}
      </span>
      {[...steps].reverse().map((s) => (
        <TvButton key={`+${s}`} focusKey={`${prefix}_+${s}`} className={chip(false)} onClick={() => onChange(round(value + s))}>
          +{s}
        </TvButton>
      ))}
      <TvButton focusKey={`${prefix}_reset`} className={chip(false)} disabled={value === 0} onClick={() => onChange(0)}>
        Reset
      </TvButton>
    </>
  );
}

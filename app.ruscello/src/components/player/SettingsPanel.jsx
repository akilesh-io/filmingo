import { useEffect, useEffectEvent, useRef } from "react";
import { CheckIcon, UploadIcon, XIcon } from "@primer/octicons-react";
import { FocusContext, setFocus } from "@/tv/navigation";
import { getRemoteAction } from "@/tv/remoteKeys";
import TvButton from "@/tv/TvButton";
import useTvFocusable from "@/tv/useTvFocusable";

const SUBTITLE_SIZES = [
  { value: "small", label: "Small" },
  { value: "medium", label: "Medium" },
  { value: "large", label: "Large" },
];

const signed = (s) => `${s > 0 ? "+" : s < 0 ? "−" : ""}${Math.abs(s).toFixed(1)} s`;

// The player's settings: subtitles (track, file from the device, timing, size), sound
// (track, timing) and version. A panel on the right; a focus boundary, so the remote stays
// inside; Back or Close closes it.
//
// subtitles: { tracks: [{ id, label }], selected, loading, onSelect(id | ""), onLoadFile(File),
//              delay, onDelay(seconds), size, onSize(size) }
// audio:     { tracks: [{ id, label, active }], onSelect(id), delay, onDelay(seconds) }
// versions:  { items: [{ id, label }], current, onSelect(id) }
export default function SettingsPanel({ subtitles, audio, versions, onClose }) {
  const { ref, focusKey } = useTvFocusable({ focusKey: "PLAYER_SETTINGS", isFocusBoundary: true });
  const fileRef = useRef(null);

  const focusFirst = useEffectEvent(() => setFocus(`PS_SUB_${subtitles.selected || "off"}`));
  const onKey = useEffectEvent((e) => {
    if (getRemoteAction(e) !== "back") return;
    e.preventDefault();
    e.stopPropagation();
    onClose();
  });
  useEffect(() => {
    focusFirst();
    const listener = (e) => onKey(e);
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Player settings"
      className="absolute inset-y-0 right-0 z-30 flex w-full max-w-xl flex-col bg-ink-950/95 shadow-2xl backdrop-blur"
    >
      {/* On phones the panel is full width: start below the page's Back button. */}
      <div className="flex items-center justify-between px-6 pt-20 md:pt-6">
        <h2 className="text-2xl font-semibold text-white">Settings</h2>
      </div>
      <FocusContext.Provider value={focusKey}>
        {/* `relative`: the offset parent, so navigation accounts for this list's scroll. */}
        <div ref={ref} className="relative flex-1 space-y-7 overflow-y-auto px-6 pb-8 pt-4">
          <Section title="Subtitles">
            <Options
              prefix="PS_SUB_"
              items={[{ id: "", label: "Off" }, ...subtitles.tracks]}
              selected={subtitles.selected}
              onSelect={subtitles.onSelect}
            />
            <TvButton focusKey="PS_SUB_FILE" className={chip(false)} onClick={() => fileRef.current?.click()}>
              <UploadIcon size={16} /> From this device…
            </TvButton>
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

          <Section title="Subtitle timing" hint="Later if the words come before the speech, earlier if after.">
            <Stepper prefix="PS_SUBDELAY" value={subtitles.delay} onChange={subtitles.onDelay} steps={[1, 0.1]} format={signed} />
          </Section>

          <Section title="Subtitle size">
            <Options prefix="PS_SIZE_" items={SUBTITLE_SIZES.map((s) => ({ id: s.value, label: s.label }))} selected={subtitles.size} onSelect={subtitles.onSize} />
          </Section>

          {audio.tracks.length > 1 && (
            <Section title="Audio" hint="Switches at once, from where you are.">
              <Options prefix="PS_AUDIO_" items={audio.tracks} selected={audio.tracks.find((t) => t.active)?.id} onSelect={audio.onSelect} />
            </Section>
          )}

          <Section title="Audio timing" hint="If the sound comes before the picture, delay it. (Sound can't be played early.)">
            <Stepper prefix="PS_AUDIODELAY" value={audio.delay} onChange={(v) => audio.onDelay(Math.max(0, v))} steps={[0.5, 0.1]} format={signed} min={0} />
          </Section>

          {versions.items.length > 1 && (
            <Section title="Version" hint="Switches from where you are.">
              <Options prefix="PS_VERSION_" items={versions.items} selected={versions.current} onSelect={versions.onSelect} />
            </Section>
          )}

          <TvButton focusKey="PS_CLOSE" className={chip(false)} onClick={onClose}>
            <XIcon size={16} /> Close
          </TvButton>
        </div>
      </FocusContext.Provider>
    </div>
  );
}

const chip = (selected) =>
  `inline-flex items-center gap-2 rounded-md px-4 py-2.5 text-base ${
    selected ? "bg-accent font-semibold text-white" : "bg-ink-800 text-white/85 hover:bg-ink-700"
  }`;

function Section({ title, hint, children }) {
  return (
    <section>
      <h3 className="text-sm font-semibold uppercase tracking-widest text-muted">{title}</h3>
      {hint && <p className="mt-1 text-sm text-muted/80">{hint}</p>}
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
        <TvButton key={`-${s}`} focusKey={`${prefix}_-${s}`} className={chip(false)} disabled={value - s < min - 1e-9} onClick={() => onChange(round(value - s))}>
          −{s} s
        </TvButton>
      ))}
      <span className="min-w-20 text-center text-lg font-semibold tabular-nums text-white" aria-live="polite">
        {format(value)}
      </span>
      {[...steps].reverse().map((s) => (
        <TvButton key={`+${s}`} focusKey={`${prefix}_+${s}`} className={chip(false)} onClick={() => onChange(round(value + s))}>
          +{s} s
        </TvButton>
      ))}
      <TvButton focusKey={`${prefix}_reset`} className={chip(false)} disabled={value === 0} onClick={() => onChange(0)}>
        Reset
      </TvButton>
    </>
  );
}

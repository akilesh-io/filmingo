import { useEffect } from "react";
import { useNavigate } from "react-router";
import { CheckCircleFillIcon } from "@primer/octicons-react";
import { interfaceZoom, useInterfaceZoom } from "@/lib/interfaceSize";
import { deviceCapabilities } from "@/lib/playback";
import { setSetting, useSetting } from "@/lib/settings";
import { FocusContext, setFocus } from "@/tv/navigation";
import useTvFocusable from "@/tv/useTvFocusable";
import useBackKey from "@/tv/useBackKey";

const CARD_STYLES = [
  { value: "landscape", label: "Landscape thumbnails", hint: "16:9 stills, with the trailer on focus" },
  { value: "poster", label: "Vertical posters", hint: "2:3 posters" },
];

const percent = (zoom) => `${Math.round(zoom * 100)}%`;

// The "auto" hint says what auto picks on this screen.
const interfaceSizes = (autoZoom) => [
  { value: "auto", label: "Auto", hint: `Bigger on TVs and very large screens. Here: ${percent(autoZoom)}` },
  { value: "standard", label: "Standard", hint: "100%" },
  { value: "large", label: "Large", hint: "125%: for a TV across the room" },
  { value: "larger", label: "Larger", hint: "150%" },
];

// Value as a string for the option tiles ("true"/"false" for booleans).
const PREFER_4K = [
  { value: "false", label: "Full HD first", hint: "1080p, then 720p: quick to start from a swarm" },
  { value: "true", label: "4K first", hint: "2160p when this device can play it" },
];

// Display and playback settings (saved on this device). Back returns home.
export default function Settings() {
  const navigate = useNavigate();
  useBackKey(() => navigate("/"));
  const cardStyle = useSetting("cardStyle");
  const prefer4k = useSetting("prefer4k");
  const interfaceSize = useSetting("interfaceSize");
  useInterfaceZoom(); // re-render on resize, so the auto hint stays right
  const autoZoom = interfaceZoom("auto", window.innerWidth);
  const caps = deviceCapabilities();

  // Start on the current choice.
  useEffect(() => {
    setFocus(`SETTING_cardStyle_${cardStyle}`);
    // Only on arrival: choosing an option keeps focus where it is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="min-h-[calc(100vh/var(--ui-zoom,1))] bg-ink-950 px-6 pb-16 pt-28 text-white md:px-12">
      <h1 className="text-3xl font-bold md:text-4xl">Settings</h1>
      <p className="mt-2 text-muted">Saved on this device.</p>

      <section className="mt-10 max-w-3xl">
        <h2 className="text-sm font-semibold uppercase tracking-widest text-muted">Appearance</h2>
        <h3 className="mt-4 text-xl font-semibold">Movie cards</h3>
        <p className="mt-1 text-muted">
          How movies appear in rows and search results. A movie without the chosen image shows the other.
        </p>
        <OptionGroup
          name="cardStyle"
          label="Movie cards"
          options={CARD_STYLES}
          value={cardStyle}
          onChange={(v) => setSetting("cardStyle", v)}
        />

        <h3 className="mt-10 text-xl font-semibold">Interface size</h3>
        <p className="mt-1 text-muted">How big text, buttons and cards are drawn. The player keeps its own size.</p>
        <OptionGroup
          name="interfaceSize"
          label="Interface size"
          options={interfaceSizes(autoZoom)}
          value={interfaceSize}
          onChange={(v) => setSetting("interfaceSize", v)}
        />
      </section>

      <section className="mt-12 max-w-3xl">
        <h2 className="text-sm font-semibold uppercase tracking-widest text-muted">Playback</h2>
        <h3 className="mt-4 text-xl font-semibold">Default quality</h3>
        <p className="mt-1 text-muted">
          Which version Play starts. 4K needs a fast swarm. HDR files play in HDR when the screen supports it.
        </p>
        <p className="mt-2 text-sm text-muted/80">
          This device: 4K HEVC {caps.hevc4k ? "yes" : "no"} · 4K H.264 {caps.h264_4k ? "yes" : "no"} · HEVC {caps.hevc ? "yes" : "no"} · HDR
          screen {caps.hdrScreen ? "yes" : "no"}
        </p>
        <OptionGroup
          name="prefer4k"
          label="Default quality"
          options={PREFER_4K}
          value={String(prefer4k)}
          onChange={(v) => setSetting("prefer4k", v === "true")}
        />
      </section>
    </div>
  );
}

function OptionGroup({ name, label, options, value, onChange }) {
  const { ref, focusKey } = useTvFocusable({ focusKey: `SETTING_${name}`, saveLastFocusedChild: true });
  return (
    <FocusContext.Provider value={focusKey}>
      <div ref={ref} role="radiogroup" aria-label={label} className="mt-5 flex flex-wrap gap-5">
        {options.map((o) => (
          <Option key={o.value} name={name} option={o} selected={o.value === value} onSelect={() => onChange(o.value)} />
        ))}
      </div>
    </FocusContext.Provider>
  );
}

function Option({ name, option, selected, onSelect }) {
  const { ref } = useTvFocusable({ focusKey: `SETTING_${name}_${option.value}` });
  return (
    <button
      ref={ref}
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={`flex w-full flex-col gap-4 rounded-lg border-2 p-5 text-left transition-colors sm:w-64 ${
        selected ? "border-accent bg-accent/10" : "border-transparent bg-ink-800 hover:bg-ink-700"
      }`}
    >
      {/* For card styles, a small picture of the card shape. */}
      {name === "cardStyle" && (
        <div className="flex h-24 items-end gap-2" aria-hidden="true">
          {option.value === "poster"
            ? [0, 1, 2].map((i) => <div key={i} className="aspect-[2/3] h-full rounded bg-white/20" />)
            : [0, 1].map((i) => <div key={i} className="aspect-video h-14 rounded bg-white/20" />)}
        </div>
      )}
      <div className="flex items-start justify-between gap-3">
        <span>
          <span className="block font-semibold">{option.label}</span>
          <span className="block text-sm text-muted">{option.hint}</span>
        </span>
        {selected && <CheckCircleFillIcon size={20} className="mt-0.5 shrink-0 text-accent" />}
      </div>
    </button>
  );
}

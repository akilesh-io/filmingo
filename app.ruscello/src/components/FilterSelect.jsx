import { useEffect, useEffectEvent } from "react";
import { CheckIcon, TriangleDownIcon } from "@primer/octicons-react";
import { FocusContext, setFocus } from "@/tv/navigation";
import { getRemoteAction } from "@/tv/remoteKeys";
import TvButton from "@/tv/TvButton";
import useTvFocusable from "@/tv/useTvFocusable";

// A filter for remotes: a button showing the current value; Enter opens a dialog of options
// (a focus boundary, so arrows stay inside). Picking one, or Back, closes it and returns
// focus to the button. `options`: [{ value, label }]; "" is "Any".
export default function FilterSelect({ name, label, value, options, open, onOpen, onClose, onChange }) {
  const buttonKey = `FILTER_${name}`;
  const current = options.find((o) => o.value === value) ?? options[0];
  const close = () => {
    onClose();
    setFocus(buttonKey);
  };

  return (
    <>
      <TvButton
        focusKey={buttonKey}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`inline-flex items-center gap-2 rounded-md px-4 py-2.5 text-base ${
          value ? "bg-accent font-semibold text-white" : "bg-ink-800 text-white/85 hover:bg-ink-700"
        }`}
        onClick={onOpen}
      >
        <span className={value ? "text-white/75" : "text-muted/80"}>{label}:</span> {current.label}
        <TriangleDownIcon size={16} />
      </TvButton>
      {open && (
        <OptionsDialog
          name={name}
          label={label}
          value={value}
          options={options}
          onPick={(v) => {
            onChange(v);
            close();
          }}
          onClose={close}
        />
      )}
    </>
  );
}

function OptionsDialog({ name, label, value, options, onPick, onClose }) {
  const { ref, focusKey } = useTvFocusable({ focusKey: `DIALOG_${name}`, isFocusBoundary: true });
  const optionKey = (v) => `OPTION_${name}_${v || "any"}`;

  const focusSelected = useEffectEvent(() => setFocus(optionKey(value)));
  // Back closes the dialog (before the page's own Back handler, which skips handled keys).
  const onKey = useEffectEvent((e) => {
    if (getRemoteAction(e) !== "back") return;
    e.preventDefault();
    onClose();
  });
  useEffect(() => {
    focusSelected();
    const listener = (e) => onKey(e);
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-8" role="dialog" aria-modal="true" aria-label={label}>
      <div className="flex max-h-[calc(85vh/var(--ui-zoom,1))] w-full max-w-4xl flex-col rounded-xl border border-white/10 bg-ink-900 p-6 shadow-2xl">
        <h2 className="pb-4 text-2xl font-semibold text-white">{label}</h2>
        <FocusContext.Provider value={focusKey}>
          {/* `relative` makes this the options' offset parent, so navigation accounts for its scroll. */}
          <div ref={ref} className="relative grid grid-cols-2 gap-2 overflow-y-auto p-2 sm:grid-cols-3 lg:grid-cols-4">
            {options.map((o) => (
              <TvButton
                key={o.value || "any"}
                focusKey={optionKey(o.value)}
                className={`flex items-center justify-between gap-2 rounded-md px-4 py-3 text-left text-base ${
                  o.value === value ? "bg-accent font-semibold text-white" : "bg-ink-800 text-white/85 hover:bg-ink-700"
                }`}
                onClick={() => onPick(o.value)}
              >
                {o.label}
                {o.value === value && <CheckIcon size={16} />}
              </TvButton>
            ))}
          </div>
        </FocusContext.Provider>
      </div>
    </div>
  );
}

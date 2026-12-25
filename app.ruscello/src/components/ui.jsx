// Shared building blocks: remote-friendly button and text input, error boundary, rating,
// and the main button styles.
import { useEffect, useState } from "react";
import { ErrorBoundary as BaseErrorBoundary } from "react-error-boundary";
import { StarFillIcon } from "@primer/octicons-react";
import { clearFailedRequests } from "@/lib/api";
import { useTvFocusable, getRemoteAction } from "@/lib/tv";

// `onFocus` is the remote focus arriving (not the DOM's focus event).
export function TvButton({ focusKey, scrollOptions, onFocus, ...props }) {
  const { ref } = useTvFocusable({ focusKey, scrollOptions, onFocus });
  return <button ref={ref} type="button" {...props} />;
}

// A text input for TV remotes. Spatial navigation only highlights it; Enter starts editing
// (real DOM focus, which opens the TV's on-screen keyboard). While editing, Enter calls
// `onSubmit(value)` and Back/Esc stops editing, both returning control to the remote.
// An `onKeyDown` that calls `preventDefault()` handles that key itself.
export function TvTextInput({ focusKey, onSubmit, onKeyDown, ...inputProps }) {
  const { ref } = useTvFocusable({
    focusKey,
    onEnterPress: () => ref.current?.focus(),
  });

  const handleKeyDown = (e) => {
    onKeyDown?.(e);
    if (e.defaultPrevented) return;
    if (e.key === "Enter") {
      e.preventDefault();
      e.currentTarget.blur();
      onSubmit?.(e.currentTarget.value);
    } else if (getRemoteAction(e) === "back") {
      e.preventDefault();
      e.currentTarget.blur();
    }
  };

  return <input ref={ref} onKeyDown={handleKeyDown} {...inputProps} />;
}

// Catches a failed load (e.g. the movie API is down), says what failed and offers Retry.
// A temporary failure (no connection, a server error) is also retried by itself every
// AUTO_RETRY_SECONDS, and at once when the device comes back online; a 4xx (not found) isn't.
// `resetKeys`: when any of them changes, the boundary clears its error. Retrying (or a reset)
// clears failed API requests, so they are fetched again.
// (React only lets class components catch render errors, so the class lives in
// react-error-boundary and this stays a function component.)
// className adds to the fallback: page-level boundaries pass top padding to clear the nav bar.
// `actions`: more buttons to show beside Retry (e.g. Back on a full-screen page).
export function ErrorBoundary({ label = "Couldn't load this", resetKeys, className = "", actions = null, children }) {
  return (
    <BaseErrorBoundary
      resetKeys={resetKeys}
      onReset={clearFailedRequests}
      fallbackRender={({ error, resetErrorBoundary }) => (
        <ErrorMessage label={label} error={error} onRetry={resetErrorBoundary} className={className} actions={actions} />
      )}
    >
      {children}
    </BaseErrorBoundary>
  );
}

const AUTO_RETRY_SECONDS = 10;

function isTemporary(error) {
  return !error.status || error.status >= 500 || error.status === 429;
}

function ErrorMessage({ label, error, onRetry, className, actions }) {
  const autoRetry = isTemporary(error);
  const [secondsLeft, setSecondsLeft] = useState(AUTO_RETRY_SECONDS);

  useEffect(() => {
    if (!autoRetry) return;
    const timer = setInterval(() => setSecondsLeft((s) => s - 1), 1000);
    window.addEventListener("online", onRetry);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", onRetry);
    };
  }, [autoRetry, onRetry]);

  useEffect(() => {
    if (autoRetry && secondsLeft <= 0) onRetry();
  }, [autoRetry, secondsLeft, onRetry]);

  return (
    <div className={`flex flex-wrap items-center gap-4 px-6 py-6 md:px-12 ${className}`}>
      <span className="text-danger-soft">
        {label}: {error.message}
        {autoRetry && <span className="block text-sm text-muted">Trying again in {Math.max(secondsLeft, 0)} s</span>}
      </span>
      <TvButton
        className="rounded-md bg-accent px-4 py-2 font-semibold text-white hover:bg-accent-hover"
        onClick={onRetry}
      >
        {autoRetry ? "Retry now" : "Retry"}
      </TvButton>
      {actions}
    </div>
  );
}

// A grey pulsing block in the shape of what is loading; size it with `className`.
export function Skeleton({ className = "" }) {
  return <div aria-hidden="true" className={`animate-pulse rounded bg-white/10 ${className}`} />;
}

// A star icon and a value (e.g. 7.8 or "7+"). The icon scales with the surrounding text.
export function Rating({ value, className = "" }) {
  return (
    <span className={`inline-flex items-center gap-1 ${className}`}>
      <StarFillIcon aria-label="Rating" className="h-[0.9em] w-[0.9em]" />
      {value}
    </span>
  );
}

// Shared Tailwind classes for the main buttons.
export const primaryButton =
  "inline-flex items-center gap-2 rounded bg-accent px-7 py-3 text-base font-semibold uppercase tracking-wider text-white hover:bg-accent-hover";
export const secondaryButton =
  "inline-flex items-center gap-2 rounded bg-white/10 px-6 py-3 text-base font-semibold uppercase tracking-wider text-white hover:bg-white/20";

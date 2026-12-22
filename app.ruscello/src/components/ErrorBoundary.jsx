import { ErrorBoundary as BaseErrorBoundary } from "react-error-boundary";
import { clearFailedRequests } from "@/api/catalog";
import TvButton from "@/tv/TvButton";

// Catches a failed load (e.g. the movie API is down) and offers a retry.
// `resetKeys`: when any of them changes, the boundary clears its error. Retrying (or a reset)
// clears failed API requests, so they are fetched again.
// (React only lets class components catch render errors, so the class lives in
// react-error-boundary and this stays a function component.)
export default function ErrorBoundary({ label = "Couldn't load this", resetKeys, children }) {
  return (
    <BaseErrorBoundary
      resetKeys={resetKeys}
      onReset={clearFailedRequests}
      fallbackRender={({ error, resetErrorBoundary }) => (
        <div className="flex items-center gap-4 px-6 py-6 text-neutral-300 md:px-12">
          <span>
            {label}: {error.message}
          </span>
          <TvButton
            className="rounded-md bg-white/20 px-4 py-2 font-semibold text-white hover:bg-white/30"
            onClick={resetErrorBoundary}
          >
            Retry
          </TvButton>
        </div>
      )}
    >
      {children}
    </BaseErrorBoundary>
  );
}

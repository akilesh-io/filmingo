import { ErrorBoundary as BaseErrorBoundary } from "react-error-boundary";
import { clearFailedRequests } from "@/api/catalog";
import TvButton from "@/tv/TvButton";

// Catches a failed load (e.g. the movie API is down) and offers a retry.
// `resetKeys`: when any of them changes, the boundary clears its error. Retrying (or a reset)
// clears failed API requests, so they are fetched again.
// (React only lets class components catch render errors, so the class lives in
// react-error-boundary and this stays a function component.)
// className adds to the fallback: page-level boundaries pass top padding to clear the nav bar.
// `actions`: more buttons to show beside Retry (e.g. Back on a full-screen page).
export default function ErrorBoundary({ label = "Couldn't load this", resetKeys, className = "", actions = null, children }) {
  return (
    <BaseErrorBoundary
      resetKeys={resetKeys}
      onReset={clearFailedRequests}
      fallbackRender={({ error, resetErrorBoundary }) => (
        <div className={`flex items-center gap-4 px-6 py-6 text-danger-soft md:px-12 ${className}`}>
          <span>
            {label}: {error.message}
          </span>
          <TvButton
            className="rounded-md bg-accent px-4 py-2 font-semibold text-white hover:bg-accent-hover"
            onClick={resetErrorBoundary}
          >
            Retry
          </TvButton>
          {actions}
        </div>
      )}
    >
      {children}
    </BaseErrorBoundary>
  );
}

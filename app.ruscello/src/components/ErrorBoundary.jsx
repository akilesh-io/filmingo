import { Component } from "react";
import TvButton from "@/tv/TvButton";

// Catches a failed load (e.g. the movie API is down) and offers a retry.
// `resetKeys`: when any of them changes, the boundary clears its error.
export default class ErrorBoundary extends Component {
  state = { error: null, prevResetKeys: this.props.resetKeys };

  static getDerivedStateFromError(error) {
    return { error };
  }

  static getDerivedStateFromProps(props, state) {
    const changed = props.resetKeys?.some((k, i) => k !== state.prevResetKeys?.[i]);
    return changed ? { error: null, prevResetKeys: props.resetKeys } : null;
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex items-center gap-4 px-6 py-6 text-neutral-300 md:px-12">
        <span>{this.props.label ?? "Couldn't load this"}: {this.state.error.message}</span>
        <TvButton
          className="rounded-md bg-white/20 px-4 py-2 font-semibold text-white hover:bg-white/30"
          onClick={() => this.setState({ error: null })}
        >
          Retry
        </TvButton>
      </div>
    );
  }
}

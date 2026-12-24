// The sandbox for third-party iframes (trailers, and embed players unless their config says
// `sandbox: false`, for players like vidy that refuse to run sandboxed). They may run their own
// scripts and play video, but can't navigate or replace the app's page, open pop-ups
// (where embed ads usually go) or download files.
export const EMBED_SANDBOX = "allow-scripts allow-same-origin allow-presentation allow-forms";

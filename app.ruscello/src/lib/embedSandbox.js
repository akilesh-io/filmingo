// The sandbox for embed players' iframes, unless the API says the player refuses to run
// sandboxed (`stream.sandbox === false`, as vidy does). They may run their own
// scripts and play video, but can't navigate or replace the app's page, open pop-ups
// (where embed ads usually go) or download files.
export const EMBED_SANDBOX = "allow-scripts allow-same-origin allow-presentation allow-forms";

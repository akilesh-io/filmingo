// Finds out whether an embed player refuses to run in a sandboxed iframe, so players with
// `sandbox: "auto"` are sandboxed only when that works.
//
// A page can't tell from outside whether the player inside the iframe gave up: the player's
// page is another origin, and a refusing player (vidy) keeps sending its normal events while
// showing its warning. So we read the player's own code instead: its page and same-origin
// scripts are fetched and searched for a sandbox check (vidy's sets `document.domain`, which
// always throws in a sandbox, and shows "Iframe Sandbox Detected").

const TIMEOUT_MS = 15_000;
const MAX_SCRIPTS = 40;
const MAX_SCRIPT_BYTES = 5 * 1024 * 1024;
// Some player sites refuse requests that don't look like a browser.
const BROWSER_USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

// Signs of code that refuses to run sandboxed.
const REFUSAL_SIGNS = [
  /sandbox detected/i,
  /sandbox (attribute )?restrictions/i,
  /frameElement\)?[^;]{0,60}hasAttribute\(\s*["']sandbox["']\s*\)/,
];

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": BROWSER_USER_AGENT, Accept: "*/*" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const text = await res.text();
  return text.length > MAX_SCRIPT_BYTES ? text.slice(0, MAX_SCRIPT_BYTES) : text;
}

// The scripts a page loads from its own site.
function sameOriginScripts(html, pageUrl) {
  const origin = new URL(pageUrl).origin;
  const urls = new Set();
  for (const match of html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)) {
    try {
      const url = new URL(match[1], pageUrl);
      if (url.origin === origin) urls.add(url.href);
    } catch {
      // Not a URL: skip it.
    }
  }
  return [...urls].slice(0, MAX_SCRIPTS);
}

function hasRefusalSign(text) {
  return REFUSAL_SIGNS.some((sign) => sign.test(text));
}

// true: the player refuses sandboxing; false: no sign of it. Throws if the page can't be read.
async function refusesSandbox(pageUrl) {
  const html = await fetchText(pageUrl);
  if (hasRefusalSign(html)) return true;
  for (const scriptUrl of sameOriginScripts(html, pageUrl)) {
    const script = await fetchText(scriptUrl).catch(() => "");
    if (hasRefusalSign(script)) return true;
  }
  return false;
}

module.exports = { refusesSandbox };

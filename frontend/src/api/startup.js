// Dependency-free entry. It runs after runtime config, in parallel with the UI.
// The API client still handles status codes, permissions and response parsing.
const pending = new Map();
const maxAge = 10_000;
const startedAt = Date.now();

function start(url, authorization = "") {
  const headers = authorization ? { Authorization: authorization } : {};
  const response = fetch(url, {
    headers,
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  }).catch(() => null);
  pending.set(url, { authorization, response });
}

function begin() {
  const base = window.appConfig?.backendUrl;
  if (!base || !navigator.onLine || !globalThis.AbortSignal?.timeout) return;
  const api = new URL(base);
  if (api.origin !== location.origin && api.protocol !== "https:") return;
  if (base !== api.origin) return;
  const token = localStorage.getItem("admin_token");
  const now = Date.now();
  if (token) {
    start(base + "/api/test/admin-token", "Bearer " + token);
  } else if (!localStorage.getItem("api_key")) {
    const age = now - Number(localStorage.getItem("cloudpaste-guest-disabled:" + base));
    if (!(age >= 0 && age < 60_000)) start(base + "/api/public/guest-config");
  }

  const site = JSON.parse(localStorage.getItem("cloudpaste_site_config_v2") || "null");
  if (!site?.lastUpdated || now - site.lastUpdated >= 60_000) {
    start(base + "/api/admin/settings?group=4&metadata=false");
  }
}

try {
  begin();
} catch {
  // Disabled storage, a malformed cache or missing config uses the regular path.
}
if (pending.size) setTimeout(() => pending.clear(), maxAge);

export function takeStartupRequest(url, options) {
  if (!pending.size || options.method !== "GET" || options.signal || options.timeout) return;
  const entry = pending.get(url);
  if (!entry) return;
  pending.delete(url);
  const age = Date.now() - startedAt;
  if (age < 0 || age >= maxAge) return;
  if (entry.authorization && entry.authorization !== options.headers?.Authorization) return;
  if (url.endsWith("/guest-config") && options.headers?.Authorization) return;
  return entry.response;
}

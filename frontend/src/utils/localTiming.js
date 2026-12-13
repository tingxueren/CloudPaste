// Opt-in User Timing only. All labels are fixed, never derived from user input.
let enabled = false;
try {
  enabled = sessionStorage.getItem("cloudpaste:perf") === "1" && !!globalThis.performance?.measure;
} catch { /* Storage may be disabled. */ }

export function phase(name, start, bytes) {
  if (!enabled) return null;
  const key = "cloudpaste:" + name;
  const begin = start ?? performance.now();
  const size = bytes == null ? undefined : bytes < 1048576 ? "small" : bytes < 8388608 ? "medium" : "large";
  return (ok = true) => {
    try {
      performance.clearMeasures(key);
      performance.measure(key, { start: begin, detail: { ok, size, offline: !navigator.onLine } });
    } catch { /* Never interrupt real work on older browsers. */ }
  };
}

export async function timed(name, run, bytes) {
  const end = phase(name, undefined, bytes);
  try {
    const value = await run();
    end?.();
    return value;
  } catch (error) {
    end?.(false);
    throw error;
  }
}

if (enabled) {
  let resume;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) resume = phase("background");
    else resume?.();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) phase("restore")?.();
  });
}

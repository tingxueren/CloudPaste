import { ref } from "vue";

const workers = navigator.serviceWorker;
const retryKey = "cloudpaste:last-recovery";
const idleDelay = 5000;
const chunkError =
  /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|unable to preload css/i;
export const updateNotice = ref("");
let controller = workers?.controller;
let checking;
let pendingUpdate = false;
let navigating = false;
let recovery;
let idleTimer;
let lastActivity = Date.now();

function blocked() {
  return (
    document.querySelector('[data-update-blocked], .safe-dialog, [role="dialog"], dialog[open]') ||
    document.activeElement?.matches('textarea,input,select,[contenteditable="true"]') ||
    [...document.querySelectorAll("audio,video")].some((media) => !media.paused)
  );
}

function waitForActivation(worker, signal) {
  if (!worker || worker.state === "activated" || worker.state === "redundant") return;
  if (signal.aborted) return;
  return new Promise((resolve) => {
    const finish = () => {
      signal.removeEventListener("abort", finish);
      worker.removeEventListener("statechange", changed);
      resolve();
    };
    const changed = () => {
      if (worker.state === "activated" || worker.state === "redundant") finish();
    };
    signal.addEventListener("abort", finish, { once: true });
    worker.addEventListener("statechange", changed);
  });
}

function checkWorker() {
  if (!workers || !navigator.onLine) return;
  if (!checking) {
    const limit = new AbortController();
    const timer = setTimeout(() => limit.abort(), 10000);
    const timeout = new Promise((resolve) => limit.signal.addEventListener("abort", resolve, { once: true }));
    const update = workers.getRegistration().then(async (registration) => {
      if (!registration || limit.signal.aborted) return;
      if (!registration.installing && !registration.waiting) await registration.update();
      await waitForActivation(registration.installing || registration.waiting || registration.active, limit.signal);
    });
    checking = Promise.race([update, timeout])
      .catch(() => {})
      .finally(() => {
        clearTimeout(timer);
        checking = null;
      });
  }
  return checking;
}

function allowRecovery() {
  try {
    const last = Number(sessionStorage.getItem(retryKey));
    if (last && Date.now() - last < 60000) return false;
    sessionStorage.setItem(retryKey, String(Date.now()));
    return true;
  } catch {
    return false;
  }
}

function applyWhenIdle() {
  clearTimeout(idleTimer);
  if (navigating || document.hidden || !navigator.onLine) return;
  if (recovery ? !recovery.ready : !pendingUpdate) return;
  const remaining = recovery?.immediate ? 0 : lastActivity + idleDelay - Date.now();
  if (remaining > 0) {
    idleTimer = setTimeout(applyWhenIdle, remaining);
  } else if (blocked()) {
    if (recovery) recovery.immediate = false;
    updateNotice.value = "deferred";
    idleTimer = setTimeout(applyWhenIdle, idleDelay);
  } else if (recovery && !allowRecovery()) {
    pendingUpdate = false;
    recovery = null;
    updateNotice.value = "failed";
  } else {
    navigating = true;
    if (recovery && recovery.href !== location.href) location.assign(recovery.href);
    else location.reload();
  }
}

function controllerChanged() {
  const previous = controller;
  controller = workers.controller;
  if (!previous || !controller || previous === controller) return;
  pendingUpdate = true;
  applyWhenIdle();
}

function resume() {
  if (document.hidden || !navigator.onLine) return;
  if (workers) controllerChanged();
  checkWorker();
  applyWhenIdle();
}

export function cancelRecovery() {
  clearTimeout(idleTimer);
  recovery = null;
  updateNotice.value = "";
  if (pendingUpdate) {
    lastActivity = Date.now();
    applyWhenIdle();
  }
}

export async function recoverPage(error, path = location.href) {
  if (!chunkError.test(error?.message) || !navigator.onLine || navigating) return;
  const target = new URL(path, location.href);
  if (target.origin !== location.origin) return;
  const attempt = { href: target.href, ready: false, immediate: true };
  recovery = attempt;
  await checkWorker();
  if (recovery !== attempt || navigating) return;
  attempt.ready = true;
  applyWhenIdle();
}

export function watchUpdates() {
  window.addEventListener("vite:preloadError", checkWorker);
  const activity = () => { lastActivity = Date.now(); };
  for (const event of ["pointerdown", "keydown", "input", "scroll"]) {
    window.addEventListener(event, activity, { passive: true, capture: true });
  }
  workers?.addEventListener("controllerchange", controllerChanged);
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    navigating = false;
    cancelRecovery();
    resume();
  });
  window.addEventListener("online", resume);
  if (!workers) return;
  setInterval(resume, 30 * 60 * 1000);
  if (controller) {
    if (document.readyState === "complete") resume();
    else window.addEventListener("load", resume, { once: true });
  }
}

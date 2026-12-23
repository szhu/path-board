import { constants } from "../../constants.ts";

const listeners = new AbortController();
let registration: ServiceWorkerRegistration | undefined;
let activationRequested = false;

export function stopAppUpdates() {
  listeners.abort();
}

// Preserve: Apply pending updates at startup or on returning to the app. An
// update discovered during a session only interrupts it if the release itself
// is at least a day old. Do not schedule a timer to interrupt a session when
// that age is reached.
async function activateWaiting(worker: ServiceWorker) {
  try {
    worker.postMessage("activate");
    activationRequested = true;
    // The controllerchange handler normally reloads the page before this wait
    // finishes. Let the old app resume if activation fails.
    await new Promise((resolve) => setTimeout(resolve, 1000));
  } catch {
    // The waiting worker may have been replaced.
  }
  return !listeners.signal.aborted;
}

export async function resumeAppUpdates() {
  if (listeners.signal.aborted) return false;
  if (registration?.waiting) return activateWaiting(registration.waiting);
  if (registration) void registration.update().catch(() => {});
  return true;
}

function watchRegistration(current: ServiceWorkerRegistration) {
  if (listeners.signal.aborted) return;
  registration = current;
  const listener = { signal: listeners.signal };

  function checkAge(worker: ServiceWorker) {
    worker.postMessage({
      activateIfReleasedBy: Date.now() - constants.pendingUpdateMaxAgeMs,
    });
  }

  function watchInstallation() {
    const installing = current.installing;
    if (!installing) return;
    installing.addEventListener(
      "statechange",
      () => {
        if (installing.state === "installed") checkAge(installing);
      },
      listener,
    );
  }

  current.addEventListener("updatefound", watchInstallation, listener);
  watchInstallation();
  if (current.waiting) checkAge(current.waiting);
}

export async function initializeAppUpdates() {
  if (!("serviceWorker" in navigator)) return true;
  const workers = navigator.serviceWorker;
  const scriptUrl = new URL("./sw.js", document.baseURI).href;
  let wasControlled = workers.controller?.scriptURL === scriptUrl;

  workers.addEventListener(
    "controllerchange",
    () => {
      if (
        workers.controller?.scriptURL === scriptUrl &&
        (wasControlled || activationRequested)
      ) {
        stopAppUpdates();
        window.location.reload();
      }
      wasControlled = workers.controller?.scriptURL === scriptUrl;
    },
    { signal: listeners.signal },
  );

  try {
    const existing = await workers.getRegistration();
    if (existing?.scope === new URL(".", scriptUrl).href) {
      if (existing.waiting && !(await activateWaiting(existing.waiting)))
        return false;
      watchRegistration(existing);
      void existing.update().catch(() => {});
    } else {
      // Failure to register should not prevent online use.
      void workers
        .register("./sw.js")
        .then(watchRegistration)
        .catch(() => {});
    }
  } catch {
    // Continue if service worker access is unavailable.
  }
  return !listeners.signal.aborted;
}

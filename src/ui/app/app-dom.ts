import { constants } from "../../constants.ts";
import { clearFeedCache } from "../../queries/feed-cache.ts";
import { waitForInitialData } from "../../queries/feeds.ts";
import { resumeAppUpdates, stopAppUpdates } from "./app-updates.ts";
import { bindPageScroll } from "./scroll.ts";

declare global {
  interface Window {
    pathInitialThemePreference: "auto" | "light" | "dark";
    pathStorage: Pick<Storage, "getItem" | "setItem" | "removeItem"> & {
      clearExcept: (protectedKeys: string[]) => void;
    };
  }
}

export function bindAppDom(options: {
  main: HTMLElement;
  onVisibility: (visible: boolean) => void;
  statusBarSurface: HTMLElement;
}) {
  const controller = new AbortController();
  const signal = controller.signal;
  const listener = { signal };
  const iosStandalone =
    navigator.standalone === true ||
    (matchMedia("(display-mode: standalone)").matches &&
      CSS.supports("-webkit-touch-callout", "none"));
  document.documentElement.toggleAttribute(
    "data-ios-standalone",
    iosStandalone,
  );
  let statusBarFrame = 0;
  // Preserve: The status bar fade is mostly an iOS quirk, but do something on
  // window refocus that attempts to clear it.
  function resampleStatusBar() {
    if (document.hidden || !iosStandalone) return;
    cancelAnimationFrame(statusBarFrame);
    statusBarFrame = requestAnimationFrame(() =>
      options.statusBarSurface.toggleAttribute("data-resample"),
    );
  }
  document.addEventListener("themechange", resampleStatusBar, listener);
  window.addEventListener("focus", resampleStatusBar, listener);
  window.addEventListener("pageshow", resampleStatusBar, listener);
  document.addEventListener(
    "pointerdown",
    (event) =>
      document.documentElement.toggleAttribute(
        "data-touch",
        event.pointerType === "touch",
      ),
    { capture: true, signal },
  );
  document.addEventListener(
    "keydown",
    () => document.documentElement.removeAttribute("data-touch"),
    { capture: true, signal },
  );

  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) {
        options.onVisibility(false);
        return;
      }
      resampleStatusBar();
      // Give the waiting worker priority over new requests from the old app.
      void resumeAppUpdates().then((canResume) => {
        if (canResume && !signal.aborted && !document.hidden)
          options.onVisibility(true);
      });
    },
    listener,
  );

  const unbindPageScroll = bindPageScroll(options.main, window, signal);

  return () => {
    controller.abort();
    cancelAnimationFrame(statusBarFrame);
    unbindPageScroll();
  };
}

// Preserve: Long-press reload should wipe the app's code and data caches and
// all disposable preferences, keeping From, To and theme. Always reset even
// offline, when the page may not be able to reload.
async function resetAppStorage() {
  const scope = new URL(".", document.baseURI).href;
  try {
    window.pathStorage.clearExcept([
      "path-station-view",
      "path-station-path",
      "path-to-path",
      "path-filter-heading",
      "path-filter-station",
      "path-destination-filter",
      "path-filter-mode",
      "path-theme",
    ]);
  } catch {
    // A browser that blocks storage should still be able to reload.
  }

  if ("serviceWorker" in navigator) {
    try {
      const registration = await navigator.serviceWorker.getRegistration(scope);
      if (registration?.scope === scope) await registration.unregister();
    } catch {
      // Continue resetting the available storage.
    }
  }
  await Promise.allSettled([
    clearFeedCache(),
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith("path-board:app:" + scope + ":"))
          await caches.delete(name);
    })(),
  ]);
}

// Preserve: If I press and hold the refresh icon, reload the whole page. Fade
// the page out while doing so, otherwise there is no feedback in PWA mode that
// a refresh is happening.
//
// Preserve: Don’t change the status label to say Reloading page. These things
// cause layout shift that we need to re-audit.
export async function fadeAndReload(
  main: HTMLElement,
  isDisposed: () => boolean,
) {
  stopAppUpdates();
  const animation = main.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 0
      : constants.pageFadeMs,
    easing: "ease-out",
    fill: "forwards",
  });
  await Promise.all([animation.finished, resetAppStorage()]);
  await new Promise<number>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  );
  if (!isDisposed()) window.location.reload();
}

export function revealApp(
  initialRequests: Promise<unknown>[],
  canReveal: () => boolean,
) {
  // Preserve: For the app when loading, start faded out and only fade in after
  // initializing and loading all non-network things like what the previously
  // selected station is.
  //
  // Preserve: Wait up to 0.5s for the data to load before fading in the app.
  void waitForInitialData(initialRequests).then(() => {
    if (canReveal()) document.documentElement.classList.add("ready");
  });
}

import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type { AppInput, AppModel, Filter } from "./app-model.ts";
import type { Departure } from "./departure-types.ts";
import {
  filtersByDirection,
  matchesFilter,
  normalizeFilter,
  updateApp,
} from "./app-model.ts";
import { AppView } from "./app-view.tsx";
import { captureBoards, finishBoards, rowMotion } from "./board-motion.ts";
import { setupBoardRuntime } from "./board-runtime.ts";
import { required } from "./invariants.ts";
import { persistFilter, persistSelection } from "./preferences.ts";
import { validStationPath } from "./stations.ts";

export function BoardRoot(props: {
  initial: AppModel;
  initiallyVisible: boolean;
}) {
  const [model, setModel] = useState(props.initial);
  // Preserve: Tapping the PATH logo should always switch between light and
  // dark. Follow the system when the new appearance matches it; otherwise keep
  // a fixed theme until the next tap.
  const [themePreference, setThemePreference] = useState(
    window.pathInitialThemePreference,
  );

  useLayoutEffect(() => {
    const root = document.documentElement;
    const system = matchMedia("(prefers-color-scheme: dark)");
    function applyTheme() {
      root.dataset["theme"] =
        themePreference === "auto"
          ? system.matches
            ? "dark"
            : "light"
          : themePreference;
      const color = getComputedStyle(root)
        .getPropertyValue("--bg-target")
        .trim();
      for (const meta of document.querySelectorAll<HTMLMetaElement>(
        'meta[name="theme-color"]',
      ))
        meta.content = color;
      document.dispatchEvent(new Event("themechange"));
    }
    applyTheme();
    system.addEventListener("change", applyTheme);
    return () => system.removeEventListener("change", applyTheme);
  }, [themePreference]);

  function toggleTheme() {
    const systemTheme = matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
    const next =
      themePreference === "auto" || themePreference === systemTheme
        ? systemTheme === "dark"
          ? "light"
          : "dark"
        : "auto";
    setThemePreference(next);
    try {
      window.pathStorage.setItem("path-theme", next);
    } catch {
      // Appearance still changes when storage is unavailable.
    }
  }

  const mainRef = useRef<HTMLElement>(null);
  const statusBarRef = useRef<HTMLDivElement>(null);
  const filterSlotRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(props.initiallyVisible);
  const runtime = useRef<ReturnType<typeof setupBoardRuntime> | null>(null);
  const pending = useRef<
    | {
        previousFilter?: (train: Departure) => boolean;
        snapshots: ReturnType<typeof captureBoards>;
      }
    | undefined
  >(undefined);

  function commit(
    patch: Partial<AppInput>,
    sync = false,
    previousFilter?: (train: Departure) => boolean,
  ) {
    if (runtime.current?.isReloading()) return;
    if (!pending.current)
      pending.current = {
        previousFilter,
        snapshots: captureBoards(
          required(mainRef.current),
          model,
          runtime.current?.canAnimate() ?? false,
        ),
      };
    else if (previousFilter) pending.current.previousFilter = previousFilter;
    const now = runtime.current?.now() ?? patch.now ?? Date.now();
    const update = () =>
      setModel((previous) => updateApp(previous, { ...patch, now }));
    if (sync) flushSync(update);
    else update();
  }

  useLayoutEffect(() => {
    const motion = pending.current;
    pending.current = undefined;
    if (motion)
      finishBoards(
        required(mainRef.current),
        motion.snapshots,
        model,
        motion.previousFilter,
      );
  }, [model]);

  const onPatch = useEffectEvent((patch: Partial<AppInput>) => commit(patch));

  function select(codes: string[]) {
    if (!validStationPath(codes)) return;
    const selection = model.input.selection;
    const same =
      selection.length === codes.length &&
      selection.every((code) => codes.includes(code));
    // Preserve: The terminal stop filter should clear when selecting a new set
    // of stations!
    const filter = same
      ? model.input.filter
      : normalizeFilter("", "", "", model.input.filter.mode);
    persistSelection(codes, !same);
    commit({ filter, selection: codes }, true);
  }

  useEffect(() => {
    const handle = setupBoardRuntime({
      main: required(mainRef.current),
      onPatch,
      onVisibility: setVisible,
      statusBarSurface: required(statusBarRef.current),
    });
    runtime.current = handle;
    return () => {
      handle.dispose();
      runtime.current = null;
    };
  }, []);

  const countdown = useEffectEvent(() => commit({}));

  useEffect(() => {
    if (!visible || !Number.isFinite(model.nextChangeAt)) return;
    const current = runtime.current?.now() ?? Date.now();
    const timer = setTimeout(
      countdown,
      Math.max(0, model.nextChangeAt - current),
    );
    return () => clearTimeout(timer);
  }, [model.nextChangeAt, model.input.now, visible]);

  // Preserve: Instead of flashing the entire set of charts when toggling the
  // filter, just animate the lines. Animate the boards moving down to
  // accommodate the filter UI.
  function applyFilter(
    code: string | null,
    heading: string | undefined,
    anchor: string,
    mode?: Filter["mode"],
  ) {
    const previous = model.input.filter;
    const filter = normalizeFilter(
      code,
      heading,
      anchor,
      mode ?? previous.mode,
    );
    const slot = required(filterSlotRef.current);
    const oldHeight = slot.getBoundingClientRect().height;
    for (const animation of slot.getAnimations()) animation.cancel();
    persistFilter(filter);
    commit(
      { filter },
      true,
      (train) => !previous.terminal || matchesFilter(previous, train),
    );
    const height = slot.getBoundingClientRect().height;
    if (runtime.current?.canAnimate() && oldHeight !== height)
      slot.animate(
        [
          { height: oldHeight + "px", overflow: "clip" },
          { height: height + "px", overflow: "clip" },
        ],
        rowMotion,
      );
    return filter;
  }

  function changeDestination(
    code: string | null,
    heading: string | undefined,
    anchor: string,
    fromKeyboard: boolean,
  ) {
    const previous = model.input.filter.terminal;
    const filter = applyFilter(code, heading, anchor);
    if (fromKeyboard) {
      const focus = filter.terminal
        ? required(
            mainRef.current?.querySelector<HTMLElement>("#clear-destination"),
          )
        : (mainRef.current?.querySelector<HTMLElement>(
            '.destination[data-target="' + CSS.escape(previous) + '"]',
          ) ??
          required(mainRef.current?.querySelector<HTMLElement>("#primary")));
      focus.focus({ preventScroll: true });
    }
  }

  function setAlertsOpen(open: boolean) {
    commit({ openAlerts: open }, true);
    if (open) runtime.current?.refreshAlertsIfNeeded();
  }

  return (
    <AppView
      model={model}
      mainRef={mainRef}
      statusBarRef={statusBarRef}
      filterSlotRef={filterSlotRef}
      themeOverridden={themePreference !== "auto"}
      actions={{
        changeDestination,
        clearFilter(fromKeyboard) {
          changeDestination("", "", "", fromKeyboard);
        },
        refresh() {
          runtime.current?.refresh();
        },
        reload() {
          void runtime.current?.reloadPage();
        },
        revealAlerts() {
          setAlertsOpen(true);
        },
        select(codes, animate) {
          const handle = runtime.current;
          if (handle) handle.animateBoardChange(() => select(codes), animate);
          else select(codes);
        },
        skipBoardTransition() {
          runtime.current?.skipBoardTransition();
        },
        switchFilter() {
          const filter = model.input.filter;
          applyFilter(
            filter.terminal,
            filter.heading,
            filter.anchor,
            filtersByDirection(filter) ? "terminal" : "direction",
          );
        },
        toggleAlerts() {
          setAlertsOpen(!model.input.openAlerts);
        },
        toggleTheme,
      }}
    />
  );
}

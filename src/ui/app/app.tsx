import { useEffect, useEffectEvent, useReducer, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Departure } from "../../transit/departures.ts";
import type { Filter } from "../boards/filter.ts";
import type { AppInput, AppState } from "./app-state.ts";
import { required } from "../../extends/typescript.ts";
import { createQueryClient } from "../../queries/client.ts";
import { validStationPath } from "../../transit/stations.ts";
import { AlertsPanel, useAlertsPanel } from "../alerts/panel.tsx";
import {
  animateFilterChange,
  createBoardTransition,
  useBoardMotion,
} from "../boards/board-motion.ts";
import { DepartureBoard } from "../boards/board.tsx";
import {
  FilterControls,
  restoreFilterFocus,
} from "../boards/filter-controls.tsx";
import {
  filtersByDirection,
  matchesFilter,
  normalizeFilter,
} from "../boards/filter.ts";
import { MapView } from "../map/map.tsx";
import { StationPicker, useStationPicker } from "../map/station-picker.tsx";
import { bindAppDom, fadeAndReload, revealApp } from "./app-dom.ts";
import { reduceAppState } from "./app-state.ts";
import { persistFilter, persistSelection } from "./preferences.ts";
import { RefreshButton } from "./refresh-button.tsx";
import { useTheme } from "./theme.ts";

export function App(props: { initial: AppState; initiallyVisible: boolean }) {
  const [state, dispatch] = useReducer(reduceAppState, props.initial);
  const { themeOverridden, toggleTheme } = useTheme();

  const mainRef = useRef<HTMLElement>(null);
  const statusBarRef = useRef<HTMLDivElement>(null);
  const filterSlotRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(props.initiallyVisible);
  const queries = useRef<ReturnType<typeof createQueryClient> | null>(null);
  const reloading = useRef(false);
  const [transition] = useState(createBoardTransition);
  const beforeBoardUpdate = useBoardMotion(mainRef, state.boards);

  function commit(
    patch: Partial<AppInput>,
    sync = false,
    previousFilter?: (train: Departure) => boolean,
  ) {
    if (reloading.current) return;
    beforeBoardUpdate(
      queries.current !== null && transition.canAnimate(),
      previousFilter,
    );
    const now = queries.current?.now() ?? patch.now ?? Date.now();
    const update = () => dispatch({ ...patch, now });
    if (sync) flushSync(update);
    else update();
  }

  const onPatch = useEffectEvent((patch: Partial<AppInput>) => commit(patch));

  function select(codes: string[]) {
    if (!validStationPath(codes)) return;
    const selection = state.input.selection;
    const same =
      selection.length === codes.length &&
      selection.every((code) => codes.includes(code));
    // Preserve: The terminal stop filter should clear when selecting a new set
    // of stations!
    const filter = same
      ? state.input.filter
      : normalizeFilter("", "", "", state.input.filter.mode);
    persistSelection(codes, !same);
    commit({ filter, selection: codes }, true);
  }

  useEffect(() => {
    const client = createQueryClient({
      onPatch,
      visible: !document.hidden,
    });
    const unbind = bindAppDom({
      main: required(mainRef.current),
      onVisibility(next) {
        setVisible(next);
        client.setVisible(next);
      },
      statusBarSurface: required(statusBarRef.current),
    });
    // Initial network callbacks may run synchronously, before mounting the
    // client handle, so the first board update remains unanimated.
    const initialRequests = client.start();
    queries.current = client;
    revealApp(
      initialRequests,
      () => queries.current === client && !reloading.current,
    );
    return () => {
      client.dispose();
      transition.skip();
      unbind();
      queries.current = null;
    };
  }, [transition]);

  const countdown = useEffectEvent(() => commit({}));

  useEffect(() => {
    if (!visible || !Number.isFinite(state.nextChangeAt)) return;
    const current = queries.current?.now() ?? Date.now();
    const timer = setTimeout(
      countdown,
      Math.max(0, state.nextChangeAt - current),
    );
    return () => clearTimeout(timer);
  }, [state.nextChangeAt, state.input.now, visible]);

  // Preserve: Instead of flashing the entire set of charts when toggling the
  // filter, just animate the lines. Animate the boards moving down to
  // accommodate the filter UI.
  function applyFilter(
    code: string | null,
    heading: string | undefined,
    anchor: string,
    mode?: Filter["mode"],
  ) {
    const previous = state.input.filter;
    const filter = normalizeFilter(
      code,
      heading,
      anchor,
      mode ?? previous.mode,
    );
    animateFilterChange(
      required(filterSlotRef.current),
      () => {
        persistFilter(filter);
        commit(
          { filter },
          true,
          (train) => !previous.terminal || matchesFilter(previous, train),
        );
      },
      () =>
        queries.current !== null &&
        !reloading.current &&
        transition.canAnimate(),
    );
    return filter;
  }

  function changeDestination(
    code: string | null,
    heading: string | undefined,
    anchor: string,
    fromKeyboard: boolean,
  ) {
    const previous = state.input.filter.terminal;
    const filter = applyFilter(code, heading, anchor);
    if (fromKeyboard)
      restoreFilterFocus(required(mainRef.current), filter.terminal, previous);
  }

  function setAlertsOpen(open: boolean) {
    commit({ openAlerts: open }, true);
    if (open) queries.current?.refreshAlertsIfNeeded();
  }

  function refresh() {
    queries.current?.refresh();
  }

  function reload() {
    const client = queries.current;
    if (!client || reloading.current) return;
    commit({ reloading: true });
    reloading.current = true;
    client.dispose();
    void fadeAndReload(
      required(mainRef.current),
      () => queries.current !== client,
    );
  }

  function clearFilter(fromKeyboard: boolean) {
    changeDestination("", "", "", fromKeyboard);
  }

  function switchFilter() {
    const filter = state.input.filter;
    applyFilter(
      filter.terminal,
      filter.heading,
      filter.anchor,
      filtersByDirection(filter) ? "terminal" : "direction",
    );
  }

  function toggleAlerts() {
    setAlertsOpen(!state.input.openAlerts);
  }

  function selectStations(codes: string[], animate: boolean) {
    if (queries.current) transition.run(() => select(codes), animate);
    else select(codes);
  }

  const { input, filter } = state;
  const { map, triggerRef, openMap, closeMap } = useStationPicker(
    transition.skip,
  );
  const { panelRef, toggleRef, reveal } = useAlertsPanel();

  // Preserve: For lines mentioned in service alerts, show a small uncolored
  // caution badge next to the circle. When you click it, open service alerts,
  // smooth scrolling to show all of them.
  function revealAlerts() {
    setAlertsOpen(true);
    void reveal();
  }

  return (
    <>
      <div ref={statusBarRef} className="status-bar-color" aria-hidden="true" />
      <main ref={mainRef} className="shell" inert={map.open}>
        <header className="masthead">
          <h1>
            <button
              className="wordmark"
              type="button"
              aria-description="Switch between light and dark; pressed when using a fixed theme"
              aria-pressed={themeOverridden}
              onClick={toggleTheme}
            >
              <span className="wordmark-path">PATH</span> Board
            </button>
          </h1>
          <RefreshButton input={input} onRefresh={refresh} onReload={reload} />
        </header>
        <StationPicker
          selection={input.selection}
          triggerRef={triggerRef}
          onOpen={openMap}
        />
        <FilterControls
          active={Boolean(input.filter.terminal)}
          filter={filter}
          slotRef={filterSlotRef}
          onSwitch={switchFilter}
          onClear={clearFilter}
        />
        <div className="station-boards">
          {state.boards.map((board) => (
            <DepartureBoard
              key={board.code}
              board={board}
              actions={{
                changeDestination,
                revealAlerts,
              }}
              alertLevel={state.targets.stations.get(board.code)}
              filterActive={Boolean(input.filter.terminal)}
              matchesFilter={filter.matches}
            />
          ))}
        </div>
        <AlertsPanel
          alerts={input.alerts}
          failed={input.alertsFailed}
          open={input.openAlerts}
          onToggle={toggleAlerts}
          panelRef={panelRef}
          toggleRef={toggleRef}
        />
        <p className="app-note">
          This is an unofficial app. Times may be inaccurate.{" "}
          <span className="official-links">
            Official links:{" "}
            <a href="https://www.panynj.gov/path/en/index.html">
              live departures
            </a>{" "}
            ·{" "}
            <a href="https://www.panynj.gov/path/en/alerts.html">
              service alerts
            </a>
          </span>
          <span id="prediction-note" hidden={!state.predictionNote}>
            {state.predictionNote}
          </span>
        </p>
      </main>
      <MapView
        key={map.session}
        open={map.open}
        onClose={closeMap}
        onSelect={selectStations}
        selection={input.selection}
      />
    </>
  );
}

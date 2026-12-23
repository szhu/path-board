import type { RefObject } from "react";
import type { filterDetails } from "./filter.ts";
import { required } from "../../extends/typescript.ts";

export function FilterControls(props: {
  active: boolean;
  filter: ReturnType<typeof filterDetails>;
  onClear: (fromKeyboard: boolean) => void;
  onSwitch: () => void;
  slotRef: RefObject<HTMLDivElement | null>;
}) {
  const { slotRef } = props;
  return (
    <div ref={slotRef} className="filter-slot">
      <div id="destination-filter" hidden={!props.active}>
        <div className="destination-filter-choice">
          <span id="destination-filter-label" role="status">
            {props.filter.label}
          </span>
          <button
            id="switch-destination-mode"
            onClick={props.onSwitch}
            type="button"
            aria-label={
              props.filter.byDirection
                ? "Filter by terminal"
                : "Filter by direction"
            }
            hidden={!props.filter.switchable}
          >
            <svg
              viewBox="0 0 20 16"
              width="18"
              height="15"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M2 5h15l-3-3M18 11H3l3 3" />
            </svg>
          </button>
        </div>
        <button
          id="clear-destination"
          onClick={(event) => props.onClear(!event.detail)}
          type="button"
          aria-label="Clear destination filter"
        >
          Clear ×
        </button>
      </div>
    </div>
  );
}

export function restoreFilterFocus(
  main: HTMLElement,
  terminal: string,
  previous: string,
) {
  const focus = terminal
    ? required(main.querySelector<HTMLElement>("#clear-destination"))
    : (main.querySelector<HTMLElement>(
        '.destination[data-target="' + CSS.escape(previous) + '"]',
      ) ?? required(main.querySelector<HTMLElement>("#primary")));
  focus.focus({ preventScroll: true });
}

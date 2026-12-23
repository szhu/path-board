import { constants } from "./constants.ts";

export function bindRefreshPress(
  button: HTMLButtonElement,
  options: {
    isReloading: () => boolean;
    onRefresh: () => void;
    onReload: () => void;
  },
) {
  let press:
    | { id: number; inside: boolean; timer: ReturnType<typeof setTimeout> }
    | undefined;

  function inside(event: PointerEvent) {
    const { left, right, top, bottom } = button.getBoundingClientRect();
    return (
      event.clientX >= left &&
      event.clientX < right &&
      event.clientY >= top &&
      event.clientY < bottom
    );
  }

  button.addEventListener("pointerdown", (event) => {
    if (
      options.isReloading() ||
      press ||
      !event.isPrimary ||
      event.button !== 0
    )
      return;
    button.setPointerCapture(event.pointerId);
    button.setAttribute("data-pointer-press", "inside");
    press = {
      id: event.pointerId,
      inside: true,
      // Preserve: If we miss the deadline because our finger is out, that’s our
      // only chance until the next press.
      timer: setTimeout(() => {
        if (press?.inside && !options.isReloading()) options.onReload();
      }, constants.longPressMs),
    };
  });

  button.addEventListener("pointermove", (event) => {
    if (event.pointerId !== press?.id) return;
    press.inside = inside(event);
    button.setAttribute(
      "data-pointer-press",
      press.inside ? "inside" : "outside",
    );
  });

  // Preserve: Whether the press happens should be based on whether the finger
  // is inside the button when leaving. Also the button state should reflect
  // that.
  function finish(event: PointerEvent) {
    if (event.pointerId !== press?.id) return;
    clearTimeout(press.timer);
    press = undefined;
    button.removeAttribute("data-pointer-press");
    if (event.type === "pointerup" && inside(event) && !options.isReloading())
      options.onRefresh();
  }

  for (const type of [
    "pointerup",
    "pointercancel",
    "lostpointercapture",
  ] as const)
    button.addEventListener(type, finish);

  button.addEventListener("contextmenu", (event) => event.preventDefault());
  // Pointer activation is handled above; keyboard and assistive clicks remain
  // native.
  button.addEventListener("click", (event) => {
    if (
      !event.detail &&
      !("pointerType" in event && event.pointerType) &&
      !options.isReloading()
    )
      options.onRefresh();
  });
}

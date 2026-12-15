import { constants } from "./constants.js";

export function bindRefreshPress(button, { onRefresh, onReload, isReloading }) {
  let press;

  function inside(event) {
    const { left, right, top, bottom } = button.getBoundingClientRect();
    return (
      event.clientX >= left &&
      event.clientX < right &&
      event.clientY >= top &&
      event.clientY < bottom
    );
  }

  button.addEventListener("pointerdown", (event) => {
    if (isReloading() || press || !event.isPrimary || event.button !== 0)
      return;
    button.setPointerCapture(event.pointerId);
    button.setAttribute("data-pointer-press", "inside");
    press = {
      id: event.pointerId,
      inside: true,
      timer: setTimeout(() => {
        if (press?.inside && !isReloading()) onReload();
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

  function finish(event) {
    if (event.pointerId !== press?.id) return;
    clearTimeout(press.timer);
    press = undefined;
    button.removeAttribute("data-pointer-press");
    if (event.type === "pointerup" && inside(event) && !isReloading())
      onRefresh();
  }

  for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
    button.addEventListener(type, finish);

  button.addEventListener("contextmenu", (event) => event.preventDefault());
  // Pointer activation is handled above; keyboard and assistive clicks remain native.
  button.addEventListener("click", (event) => {
    if (!event.detail && !event.pointerType && !isReloading()) onRefresh();
  });
}

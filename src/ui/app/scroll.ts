export function bindPageScroll(
  main: HTMLElement,
  viewport = window,
  signal?: AbortSignal,
) {
  const document = main.ownerDocument;
  const root = document.documentElement;
  const motion = viewport.matchMedia("(prefers-reduced-motion: reduce)");
  let returningToTop = false;

  function fits() {
    return root.scrollHeight <= root.clientHeight;
  }

  // Preserve: When there is no content to scroll on the main page, disable
  // rubber band scrolling.
  // - If no scrollable content but not at the top, scroll to the top.
  // - If no scrollable content and at the top, lock.
  // This can be activated on resize, scrollend, and on content change.
  function sync() {
    const atTop = viewport.scrollY === 0;
    const contentFits = fits();
    root.toggleAttribute("data-fits-screen", contentFits && atTop);

    if (!contentFits) {
      if (returningToTop)
        viewport.scrollTo({ behavior: "instant", top: viewport.scrollY });
      returningToTop = false;
    } else if (atTop) {
      returningToTop = false;
    } else if (!returningToTop) {
      returningToTop = true;
      viewport.scrollTo({
        behavior: motion.matches ? "instant" : "smooth",
        left: 0,
        top: 0,
      });
      // There is no scrollend if the scroll position doesn't change.
      if (viewport.scrollY === 0) sync();
    }
  }

  document.addEventListener(
    "scrollend",
    () => {
      returningToTop = false;
      sync();
    },
    { signal },
  );
  // Older browsers can still lock once the scroll reaches the top.
  if (!Reflect.has(document, "onscrollend"))
    document.addEventListener(
      "scroll",
      () => {
        if (viewport.scrollY === 0) sync();
      },
      { signal },
    );

  sync();
  const observer = new viewport.ResizeObserver(sync);
  observer.observe(main);
  viewport.addEventListener("resize", sync, { signal });
  return () => observer.disconnect();
}

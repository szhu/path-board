export function bindPageScroll(main) {
  const root = main.ownerDocument.documentElement;
  // Preserve: When there is no content to scroll on the main page, disable
  // rubber band scrolling.
  function sync() {
    root.toggleAttribute(
      "data-fits-screen",
      root.scrollHeight <= root.clientHeight,
    );
  }

  sync();
  new ResizeObserver(sync).observe(main);
  window.addEventListener("resize", sync);
}

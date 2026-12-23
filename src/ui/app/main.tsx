import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { constants } from "../../constants.ts";
import { required } from "../../extends/typescript.ts";
import { readTimeOffset } from "../../queries/clock.ts";
import { createAppState, emptyInput } from "./app-state.ts";
import { initializeAppUpdates } from "./app-updates.ts";
import { App } from "./app.tsx";
import { readPreferences } from "./preferences.ts";

document.documentElement.style.setProperty(
  "--board-animation-duration",
  constants.boardAnimationMs + "ms",
);
document.documentElement.style.setProperty(
  "--page-fade-duration",
  constants.pageFadeMs + "ms",
);
document.documentElement.style.setProperty(
  "--interaction-feedback-duration",
  constants.interactionFeedbackMs + "ms",
);
if (await initializeAppUpdates()) {
  const initial = createAppState({
    ...emptyInput(Date.now() + readTimeOffset()),
    ...readPreferences(),
  });
  const root = createRoot(required(document.querySelector("#app")));
  flushSync(() =>
    root.render(<App initial={initial} initiallyVisible={!document.hidden} />),
  );
}

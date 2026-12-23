import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { constants } from "../../constants.ts";
import { required } from "../../extends/typescript.ts";
import { createAppState, emptyInput } from "./app-state.ts";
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
const initial = createAppState({
  ...emptyInput(Date.now()),
  ...readPreferences(),
});
const root = createRoot(required(document.querySelector("#app")));
flushSync(() =>
  root.render(<App initial={initial} initiallyVisible={!document.hidden} />),
);

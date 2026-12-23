import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { emptyInput, projectApp } from "./app-model.ts";
import { BoardRoot } from "./board-root.tsx";
import { constants } from "./constants.ts";
import { required } from "./invariants.ts";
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
const initial = projectApp({ ...emptyInput(Date.now()), ...readPreferences() });
const root = createRoot(required(document.querySelector("#app")));
flushSync(() =>
  root.render(
    <BoardRoot initial={initial} initiallyVisible={!document.hidden} />,
  ),
);

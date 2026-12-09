// Preserve: Keep all constants like this in a single file, each with a comment
// of what it stores and if the number was reviewed and the YYYY-MM of when it
// was chosen or reviewed. If a constant is local to a file and also
// unopinionated, then it’s OK to put it in that file instead of the shared one.
export const constants = {
  // Interval between live departure refreshes. Reviewed 2026-12.
  departuresRefreshMs: 20_000,
  // Pointer movement that changes a press into a drag. Unreviewed; chosen
  // 2026-12.
  dragThresholdPx: 9,
  // Duration of feedback transitions directly following user input. Reviewed
  // 2026-12.
  interactionFeedbackMs: 150,
  // Time required to recognize a refresh-button long press. Reviewed 2026-12.
  longPressMs: 500,
  // Duration of the page fade before a full reload. Reviewed 2026-12.
  pageFadeMs: 300,
  // Time required to recognize a station hold. Unreviewed; chosen 2026-12.
  stationHoldMs: 520,
};

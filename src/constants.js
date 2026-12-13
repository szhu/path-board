// Preserve: Keep all constants like this in a single file, each with a comment
// of what it stores and if the number was reviewed and the YYYY-MM of when it
// was chosen or reviewed. If a constant is local to a file and also
// unopinionated, then it’s OK to put it in that file instead of the shared one.
export const constants = {
  // How often to fetch alerts, including when opening the alerts panel.
  // Reviewed 2026-12.
  alertsRefreshMs: 60_000,
  // Maximum difference in predicted departure times when matching displayed
  // rows without a shared timetable trip ID. Reviewed 2026-12.
  arrivalMatchToleranceMs: 60_000,
  // Duration of departure board and train row transitions. Reviewed 2026-12.
  boardAnimationMs: 300,
  // Interval between clock-aligned live departure refreshes. Reviewed 2026-12.
  departuresRefreshMs: 20_000,
  // Pointer movement that changes a map press into a drag. Unreviewed; chosen
  // 2026-12.
  dragThresholdPx: 9,
  // Maximum time to wait for initial data before revealing the app. Reviewed
  // 2026-12.
  initialDataWaitMs: 500,
  // Duration of feedback transitions directly following user input. Reviewed
  // 2026-12.
  interactionFeedbackMs: 150,
  // Time required to recognize a refresh-button long press. Reviewed 2026-12.
  longPressMs: 500,
  // Distance from a station dot within which it is selected directly.
  // Unreviewed; chosen 2026-12.
  mapDotHitRadiusPx: 20,
  // Extra hit area around a station label. Unreviewed; chosen 2026-12.
  mapLabelHitPaddingPx: 8,
  // Maximum distance from a route for snapping to it. Unreviewed; chosen
  // 2026-12.
  mapRouteSnapDistancePx: 19,
  // Maximum distance from a station dot when snapping along a route.
  // Unreviewed; chosen 2026-12.
  mapRouteSnapStationRadiusPx: 28,
  // Duration of the page fade in and out. Reviewed 2026-12.
  pageFadeMs: 300,
  // Relevance period after a prediction update or predicted departure. Reviewed
  // 2026-12.
  predictionRelevanceMs: 5 * 60_000,
  // Maximum duration of a same-origin proxy upstream request. Reviewed 2026-12.
  proxyRequestTimeoutMs: 60_000,
  // How often to check whether the timetable needs to be refreshed. Reviewed
  // 2026-12.
  scheduleCheckMs: 60_000,
  // Requested minimum number of rows when scheduled departures are available.
  // Reviewed 2026-12.
  scheduledRowMinimum: 4,
  // Maximum matching window around a scheduled departure, also bounded by
  // neighboring trip midpoints. Reviewed 2026-12.
  scheduleMatchMs: 30 * 60_000,
  // How long to keep a successfully loaded timetable before refreshing it.
  // Reviewed 2026-12.
  scheduleRefreshMs: 60 * 60_000,
  // Time required to recognize a station hold. Unreviewed; chosen 2026-12.
  stationHoldMs: 520,
};

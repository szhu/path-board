// Preserve: Keep all constants like this in a single file, each with a comment
// of what it stores and if the number was reviewed and the YYYY-MM of when it
// was chosen or reviewed. If a constant is local to a file and also
// unopinionated, then it’s OK to put it in that file instead of the shared one.
export const constants = {
  // Interval between live departure refreshes. Reviewed 2026-12.
  departuresRefreshMs: 20_000,
};

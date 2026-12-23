const key = "path-time-offset";

export function readTimeOffset() {
  try {
    const offset = Number(window.pathStorage.getItem(key));
    if (Number.isFinite(offset)) return offset;
  } catch {
    // Fall back to the device clock when storage is inaccessible.
  }
  return 0;
}

export function persistTimeOffset(offset: number) {
  try {
    window.pathStorage.setItem(key, String(offset));
  } catch {
    // Continue using the in-memory offset.
  }
}

export function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error("Missing required application value");
  return value;
}

export function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

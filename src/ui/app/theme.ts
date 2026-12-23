import { useLayoutEffect, useState } from "react";

export function useTheme() {
  // Preserve: Tapping the PATH logo should always switch between light and
  // dark. Follow the system when the new appearance matches it; otherwise keep
  // a fixed theme until the next tap.
  const [themePreference, setThemePreference] = useState(
    window.pathInitialThemePreference,
  );

  useLayoutEffect(() => {
    const root = document.documentElement;
    const system = matchMedia("(prefers-color-scheme: dark)");
    function applyTheme() {
      root.dataset["theme"] =
        themePreference === "auto"
          ? system.matches
            ? "dark"
            : "light"
          : themePreference;
      const color = getComputedStyle(root)
        .getPropertyValue("--bg-target")
        .trim();
      for (const meta of document.querySelectorAll<HTMLMetaElement>(
        'meta[name="theme-color"]',
      ))
        meta.content = color;
      document.dispatchEvent(new Event("themechange"));
    }
    applyTheme();
    system.addEventListener("change", applyTheme);
    return () => system.removeEventListener("change", applyTheme);
  }, [themePreference]);

  function toggleTheme() {
    const systemTheme = matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
    const next =
      themePreference === "auto" || themePreference === systemTheme
        ? systemTheme === "dark"
          ? "light"
          : "dark"
        : "auto";
    setThemePreference(next);
    try {
      window.pathStorage.setItem("path-theme", next);
    } catch {
      // Appearance still changes when storage is unavailable.
    }
  }

  return { themeOverridden: themePreference !== "auto", toggleTheme };
}

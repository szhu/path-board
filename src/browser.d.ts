interface Window {
  pathInitialThemePreference: "auto" | "light" | "dark";
  pathStorage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
}
interface Navigator {
  standalone?: boolean;
}

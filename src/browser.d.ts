interface Window {
  pathStorage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
}
interface Navigator {
  standalone?: boolean;
}

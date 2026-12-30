
import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

export const HEADER_ACTIONS_ID = "header-actions";

const subscribe = () => () => {};
const Target = createContext(HEADER_ACTIONS_ID);

/** Points the HeaderActions below at another header, such as the settings panel's over a page that keeps its own. */
export function HeaderActionsTarget({ id, children }: { id: string; children: ReactNode }) {
  return <Target.Provider value={id}>{children}</Target.Provider>;
}

/** Renders page actions into the right side of the site header. */
export function HeaderActions({ children }: { children: ReactNode }) {
  const id = useContext(Target);
  // The header mounts in the same commit as the page; React re-reads the snapshot after commit.
  const target = useSyncExternalStore(subscribe, () => document.getElementById(id), () => null);
  return target ? createPortal(children, target) : null;
}

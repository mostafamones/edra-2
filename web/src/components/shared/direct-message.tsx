import { createContext, useContext } from "react";

export type DirectMessagePerson = {
  userId: string;
  name: string | null;
  avatarUrl?: string;
};

export type DirectMessageContextValue = {
  userId: string;
  startDirect: (person: DirectMessagePerson) => void;
};

export const DirectMessageContext = createContext<DirectMessageContextValue | null>(null);

/** Returns the active user's ID and direct-chat starter when inside an academy layout. */
export function useDirectMessage() {
  return useContext(DirectMessageContext);
}

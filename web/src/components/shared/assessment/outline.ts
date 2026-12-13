import { createContext } from "react";

export const OutlineContext = createContext<{
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  mobile: boolean;
  setMobile: (open: boolean) => void;
  targetId?: string | null;
  active: number;
  question: number;
  select: (part: number, question: number) => void;
  rows: HTMLDivElement | null;
  mountRows: (node: HTMLDivElement | null) => void;
  tools: HTMLDivElement | null;
  mountTools: (node: HTMLDivElement | null) => void;
} | null>(null);

export function questionLocation(parts: { questions?: { id?: string }[] }[], id: string | null) {
  if (id) {
    for (const [part, item] of parts.entries()) {
      const question = item.questions?.findIndex(q => q.id === id) ?? -1;
      if (question >= 0) return { part, question };
    }
  }
  return { part: 0, question: 0 };
}

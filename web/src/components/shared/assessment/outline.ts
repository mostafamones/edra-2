import { createContext } from "react";

export const OutlineContext = createContext<{
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  mobile: boolean;
  setMobile: (open: boolean) => void;
  active: number;
  question: number;
  select: (part: number, question: number) => void;
  rows: HTMLDivElement | null;
  mountRows: (node: HTMLDivElement | null) => void;
  tools: HTMLDivElement | null;
  mountTools: (node: HTMLDivElement | null) => void;
} | null>(null);

import type { CSSProperties } from "react";

/** Place in a .rise-in / .rise-children entrance sequence; each step is 70ms later. */
export const rise = (step: number) => ({ "--rise": step }) as CSSProperties;

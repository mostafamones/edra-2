/** Bootstrap light and true-black dark appearances. Not a design system; replace when one is approved. */
export type Appearance = Readonly<{ background: string; foreground: string }>;

export function appearance(scheme: string | null | undefined): Appearance {
  return scheme === "dark"
    ? { background: "#000000", foreground: "#FFFFFF" }
    : { background: "#FFFFFF", foreground: "#000000" };
}

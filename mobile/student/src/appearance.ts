import { colorsForScheme, resolveColorScheme } from "./design/tokens/colors.ts";

/** Bootstrap light and true-black dark appearances backed by semantic design tokens. */
export type Appearance = Readonly<{ background: string; foreground: string }>;

export function appearance(scheme: string | null | undefined): Appearance {
  const colors = colorsForScheme(resolveColorScheme("system", scheme));
  return { background: colors.background, foreground: colors.foreground };
}

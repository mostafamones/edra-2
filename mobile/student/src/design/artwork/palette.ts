// Primary-driven OKLCH artwork palette, ported from `web/src/lib/artwork/palette.ts`.
// Changing the primary recomputes every role so banner gradients and accents stay coordinated.

export const ARTWORK_ROLES: Record<string, readonly [number, number, number]> = {
  "bg-from": [0.21, 0.05, 0],
  "bg-to": [0.33, 0.09, 0],
  ink: [0.975, 0.02, 0],
  accent: [0.93, 0.055, 0],
  light: [0.87, 0.1, 0],
  mid: [0.76, 0.14, 0],
  base: [0.63, 0.16, 0],
  deep: [0.48, 0.14, 0],
  shade: [0.34, 0.1, 0],
};

const HEX = /^#[0-9a-f]{6}$/i;

export function normalizeHex(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let v = value.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(v)) {
    v = "#" + [...v.slice(1)].map((c) => c + c).join("");
  }
  return HEX.test(v) ? v : null;
}

function toLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function fromLinear(c: number): number {
  return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
}

export function hexToOklch(hex: string): [number, number, number] {
  const n = normalizeHex(hex);
  if (!n) throw new Error(`Invalid color: ${hex}`);
  const [r, g, b] = [1, 3, 5].map((i) => toLinear(parseInt(n.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363323128 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360];
}

function oklchToLinearRgb(L: number, C: number, h: number): [number, number, number] {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const inGamut = (rgb: readonly number[]) => rgb.every((c) => c >= -1e-4 && c <= 1 + 1e-4);

export function oklchToHex(L: number, C: number, h: number): string {
  let rgb = oklchToLinearRgb(L, C, h);
  if (!inGamut(rgb)) {
    let lo = 0;
    let hi = C;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklchToLinearRgb(L, mid, h))) lo = mid;
      else hi = mid;
    }
    rgb = oklchToLinearRgb(L, lo, h);
  }
  return (
    "#" +
    rgb
      .map((c) =>
        Math.round(Math.min(1, Math.max(0, fromLinear(c))) * 255)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

export type ArtworkPalette = Readonly<{
  bgFrom: string;
  bgTo: string;
  ink: string;
  accent: string;
  light: string;
  mid: string;
  base: string;
  deep: string;
  shade: string;
}>;

export function artworkPalette(primary: string): ArtworkPalette {
  const [, c0, h] = hexToOklch(primary);
  const k = Math.min(c0 / 0.13, 1.2);
  const role = (key: keyof typeof ARTWORK_ROLES) => {
    const [L, C, dh] = ARTWORK_ROLES[key]!;
    return oklchToHex(L, C * k, (h + dh + 360) % 360);
  };
  return {
    bgFrom: role("bg-from"),
    bgTo: role("bg-to"),
    ink: role("ink"),
    accent: role("accent"),
    light: role("light"),
    mid: role("mid"),
    base: role("base"),
    deep: role("deep"),
    shade: role("shade"),
  };
}

/**
 * Egyptian mobile numbers, matching the web's `normalizeEgyptianPhone` (`web/src/lib/phone.ts`) so the app
 * signs in with the same E.164 identity the web created. Accepts Arabic-Indic and Persian digits, spaces,
 * dots, dashes and parentheses, and the `+20`, `0020`, `20` or leading `0` forms.
 */

const EGYPTIAN_MOBILE_PATTERN = /^\+201[0125]\d{8}$/;

/** Arabic-Indic (٠-٩) and Persian (۰-۹) digits as ASCII digits; other characters unchanged. */
export function westernDigits(value: string): string {
  return value
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0));
}

/** `+201XXXXXXXXX`, or `null` when the value isn't an Egyptian mobile number. */
export function normalizeEgyptianPhone(value: string): string | null {
  const compact = westernDigits(value).trim().replace(/[\s().-]/g, "");

  let national = compact;
  if (national.startsWith("0020")) national = national.slice(4);
  else if (national.startsWith("+20")) national = national.slice(3);
  else if (national.startsWith("20")) national = national.slice(2);

  if (national.startsWith("0")) national = national.slice(1);

  const normalized = `+20${national}`;
  return EGYPTIAN_MOBILE_PATTERN.test(normalized) ? normalized : null;
}

/** Keep the hint for national digits without duplicating a pasted country code or local trunk prefix. */
export function egyptianPhonePrefix(value: string): string | undefined {
  return /^[+02]/.test(westernDigits(value).replace(/[\s().-]/g, "")) ? undefined : "+20";
}

/** `+201001234567` as `+20 100 123 4567` for display; other values unchanged. */
export function formatEgyptianPhone(normalized: string): string {
  const match = /^\+20(\d{3})(\d{3})(\d{4})$/.exec(normalized);
  return match ? `+20 ${match[1]} ${match[2]} ${match[3]}` : normalized;
}

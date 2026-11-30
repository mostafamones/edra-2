import { z } from "zod";

const EGYPTIAN_MOBILE_PATTERN = /^\+201[0125]\d{8}$/;

/** Arabic-Indic (٠-٩) and Persian (۰-۹) digits as ASCII digits; other characters unchanged. */
export function westernDigits(value: string) {
  return value.replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0));
}

export function normalizeEgyptianPhone(value: string) {
  const compact = westernDigits(value).trim().replace(/[\s().-]/g, "");

  let national = compact;
  if (national.startsWith("0020")) national = national.slice(4);
  else if (national.startsWith("+20")) national = national.slice(3);
  else if (national.startsWith("20")) national = national.slice(2);

  if (national.startsWith("0")) national = national.slice(1);

  const normalized = `+20${national}`;
  return EGYPTIAN_MOBILE_PATTERN.test(normalized) ? normalized : null;
}

export const phoneSchema = z
  .string()
  .trim()
  .min(1, "Phone number is required")
  .transform((value, context) => {
    const normalized = normalizeEgyptianPhone(value);
    if (!normalized) {
      context.addIssue({
        code: "custom",
        message: "Enter a valid Egyptian mobile number",
      });
      return z.NEVER;
    }
    return normalized;
  });

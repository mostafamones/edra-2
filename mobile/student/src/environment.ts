/**
 * Public Edra Student environment. Every value here is embedded in the app binary or bundle,
 * so only public Supabase/API values are accepted. Leaving all of them empty is valid: the
 * bootstrap launches without a backend. A partial or unsafe configuration is rejected.
 *
 * Pure TypeScript with no React Native imports: `app.config.ts`, the app and Node tests share it.
 */
export const SUPABASE_URL_KEY = "EXPO_PUBLIC_EDRA_SUPABASE_URL";
export const PUBLISHABLE_KEY_KEY = "EXPO_PUBLIC_EDRA_SUPABASE_PUBLISHABLE_KEY";
export const API_ORIGIN_KEY = "EXPO_PUBLIC_EDRA_API_ORIGIN";

export const ENVIRONMENT_KEYS = [SUPABASE_URL_KEY, PUBLISHABLE_KEY_KEY, API_ORIGIN_KEY] as const;

export type PublicConfiguration = Readonly<{ supabaseUrl: string; publishableKey: string; apiOrigin: string }>;

export type EnvironmentResult =
  | { status: "unconfigured" }
  | { status: "configured"; configuration: PublicConfiguration }
  | { status: "invalid"; issues: string[] };

type Values = Readonly<Record<string, string | undefined>>;

// Accept only http(s)://host[:port][/path]. React Native's URL class lacks most accessors.
const URL_PATTERN = /^(https?):\/\/([^/?#:@\s]+)(?::\d+)?(?:[/?#]\S*)?$/i;

export function validateEnvironment(values: Values): EnvironmentResult {
  const present = ENVIRONMENT_KEYS.filter((key) => values[key]?.trim());
  if (present.length === 0) return { status: "unconfigured" };

  const issues: string[] = [];
  for (const key of ENVIRONMENT_KEYS) {
    if (!values[key]?.trim()) issues.push(`${key} is not set; set all public values or none`);
  }

  const httpsUrl = (key: string) => {
    const raw = values[key]?.trim();
    if (!raw) return;
    const match = URL_PATTERN.exec(raw);
    if (!match) issues.push(`${key} is not a valid URL`);
    else if (match[1]!.toLowerCase() !== "https") issues.push(`${key} must use https`);
  };
  httpsUrl(SUPABASE_URL_KEY);
  httpsUrl(API_ORIGIN_KEY);

  const key = values[PUBLISHABLE_KEY_KEY]?.trim();
  if (key && isPrivilegedKey(key)) {
    issues.push(`${PUBLISHABLE_KEY_KEY} must be a publishable or anon key, never a secret or service-role key`);
  }

  if (issues.length) return { status: "invalid", issues };
  return {
    status: "configured",
    configuration: {
      supabaseUrl: values[SUPABASE_URL_KEY]!.trim(),
      publishableKey: key!,
      apiOrigin: values[API_ORIGIN_KEY]!.trim(),
    },
  };
}

/** Supabase secret keys (`sb_secret_…`) and legacy JWT keys whose role is `service_role`. */
export function isPrivilegedKey(key: string): boolean {
  if (key.startsWith("sb_secret_")) return true;
  const parts = key.split(".");
  if (parts.length !== 3) return false;
  try {
    const base64 = parts[1]!.replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")));
    return payload?.role === "service_role";
  } catch {
    return false;
  }
}

/** Throws with every issue so prebuild, export and dev builds stop on unsafe configuration. */
export function assertEnvironment(values: Values): EnvironmentResult {
  const result = validateEnvironment(values);
  if (result.status === "invalid") {
    throw new Error(`Invalid Edra Student environment:\n- ${result.issues.join("\n- ")}`);
  }
  return result;
}

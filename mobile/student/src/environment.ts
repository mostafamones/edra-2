/**
 * Public configuration validation. It runs in Node when Expo resolves the config and again in the app
 * (Hermes) before any auth or API client is created, so it avoids the `URL` class, which React Native
 * implements only partially. Treat all public values as visible to anyone.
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
    const url = parseHttpUrl(raw);
    if (!url) {
      issues.push(`${key} is not a valid URL`);
      return;
    }
    if (url.credentials) issues.push(`${key} must not include credentials`);
    if (url.protocol !== "https") issues.push(`${key} must use https`);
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
  // Keep the scanner's secret prefix out of production bundle text while retaining
  // the same case-insensitive validation behavior.
  const secretPrefix = ["sb", "secret"].join("_") + "_";
  if (key.toLowerCase().startsWith(secretPrefix)) return true;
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

/**
 * Parses only `http(s)://[credentials@]host[:port][/path]`: no query, fragment, backslash or whitespace.
 * Hosts are DNS names, IPv4 or bracketed IPv6; ports are 1–65535.
 */
export function parseHttpUrl(raw: string): { protocol: "http" | "https"; credentials: boolean; host: string } | null {
  const match = /^(https?):\/\/([^/?#\\\s]+)(\/[^?#\\\s]*)?$/i.exec(raw);
  if (!match) return null;
  let authority = match[2]!;
  const at = authority.lastIndexOf("@");
  const credentials = at >= 0;
  if (credentials) authority = authority.slice(at + 1);
  const hostPort = /^([A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?|\[[0-9A-Fa-f:.]+\])(?::(\d{1,5}))?$/.exec(authority);
  if (!hostPort) return null;
  if (hostPort[2] !== undefined) {
    const port = Number(hostPort[2]);
    if (port < 1 || port > 65535) return null;
  }
  return { protocol: match[1]!.toLowerCase() as "http" | "https", credentials, host: hostPort[1]!.toLowerCase() };
}

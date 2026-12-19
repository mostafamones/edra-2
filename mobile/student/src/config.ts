import {
  API_ORIGIN_KEY,
  PUBLISHABLE_KEY_KEY,
  SUPABASE_URL_KEY,
  validateEnvironment,
  type EnvironmentResult,
} from "./environment.ts";

/**
 * The public configuration embedded in this bundle. Metro inlines static `process.env.EXPO_PUBLIC_*`
 * member reads at bundle time, so keep them literal. Config resolution already rejected invalid values;
 * this re-validates at runtime before any auth or API client exists.
 */
export function bundledConfiguration(): EnvironmentResult {
  return validateEnvironment({
    [SUPABASE_URL_KEY]: process.env.EXPO_PUBLIC_EDRA_SUPABASE_URL,
    [PUBLISHABLE_KEY_KEY]: process.env.EXPO_PUBLIC_EDRA_SUPABASE_PUBLISHABLE_KEY,
    [API_ORIGIN_KEY]: process.env.EXPO_PUBLIC_EDRA_API_ORIGIN,
  });
}

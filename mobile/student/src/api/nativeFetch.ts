import { fetch as expoFetch } from "expo/fetch";

// Apply the policy in the native HTTP stack, before a redirect can forward credentials or request bodies.
export const nativeFetch: typeof fetch = (input, init) =>
  expoFetch(input, { ...init, credentials: "omit", redirect: "error" });

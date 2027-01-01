import { expect, it } from "vitest";
import { callbackLabel, callbackMatches, callbackSource, callbackUrl } from "./redirect";

it("accepts HTTPS, loopback HTTP and private app schemes, and nothing that could run code", () => {
  for (const ok of ["https://gemini.example/cb", "http://127.0.0.1:4100/cb", "http://localhost/cb", "http://[::1]:9/cb", "cursor://anysphere.cursor-retrieval/oauth/callback", "com.example.app:/oauth"]) {
    expect(callbackUrl(ok), ok).not.toBeNull();
  }
  for (const bad of ["javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", "http://evil.example/cb", "https://u:p@x.example/cb", "https://x.example/cb#f", "HTTPS://X.example/cb", "", "x".repeat(600)]) {
    expect(callbackUrl(bad), bad).toBeNull();
  }
});

it("matches loopback callbacks on any port and everything else exactly", () => {
  expect(callbackMatches("http://127.0.0.1:4100/cb", "http://127.0.0.1:5555/cb")).toBe(true);
  expect(callbackMatches("http://127.0.0.1:4100/cb", "http://localhost:4100/cb")).toBe(false);
  expect(callbackMatches("http://127.0.0.1:4100/cb", "http://127.0.0.1:4100/other")).toBe(false);
  expect(callbackMatches("https://a.example/cb", "https://a.example:8443/cb")).toBe(false);
});

it("produces a header-safe form-action source", () => {
  expect(callbackSource("https://claude.ai/api/mcp/auth_callback")).toBe("https://claude.ai");
  expect(callbackSource("http://127.0.0.1:4100/cb")).toBe("http://127.0.0.1:*");
  expect(callbackSource("cursor://anysphere/cb")).toBe("cursor:");
  expect(callbackSource("https://a.example/cb; script-src *")).toBeNull();
  expect(callbackSource("javascript:alert(1)")).toBeNull();
  expect(callbackLabel("http://127.0.0.1:4100/cb")).toBe("an app on this device");
});

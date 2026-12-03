import { expect, it } from "vitest";
import { issueReportPrompt } from "./report-prompt";

it("includes every captured error and the no-fix guard for connection problems", () => {
  const text = issueReportPrompt({
    created_at: "2026-12-03T10:00:00Z",
    route: "/app/$academySlug/students",
    source: "query-content",
    message: "Couldn’t load students Internal Server Error",
    client_error: "Internal Server Error",
    server_error: "Error: Couldn’t load students.\nCaused by Error: permission denied\n  code: 42501",
    online: false,
  });
  expect(text).toContain("Route: /app/$academySlug/students");
  expect(text).toContain("Browser online: no");
  expect(text).toContain("code: 42501");
  expect(text).toMatch(/Do not change code if the cause could be a connection/);
});

it("marks missing fields instead of leaving them blank", () => {
  const text = issueReportPrompt({ created_at: "x", route: "/", source: "s", message: null, client_error: "", server_error: null, online: null });
  expect(text).toContain("Browser online: unknown");
  expect(text).toContain("Browser error: not captured");
});

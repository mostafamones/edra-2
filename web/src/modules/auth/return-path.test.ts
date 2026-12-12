import { describe, expect, it } from "vitest";

import { safeNextPath } from "./return-path";

describe("safeNextPath", () => {
  it("keeps a student onboarding destination through signup", () => {
    expect(safeNextPath("/onboarding/student?from=invite")).toBe("/onboarding/student?from=invite");
    expect(safeNextPath("/learn")).toBe("/learn");
  });

  it("preserves explicit academy URLs and rejects encoded bypasses", () => {
    expect(safeNextPath("/magd/students?student=42")).toBe("/magd/students?student=42");
    for (const path of ["/%2f%2fevil.example", "/%252f%252fevil.example", "/%61uth/login", "/bad%ZZ"]) expect(safeNextPath(path)).toBe("/");
    expect(safeNextPath("http://learn.edra.localhost:3000/profile")).toBe("http://learn.edra.localhost:3000/profile");
    expect(safeNextPath("http://user@learn.edra.localhost:3000/profile")).toBe("/");
  });

  it("rejects external and authentication-loop destinations", () => {
    expect(safeNextPath("//evil.example/learn")).toBe("/");
    expect(safeNextPath("/\\evil.example/learn")).toBe("/");
    expect(safeNextPath("https://evil.example/learn")).toBe("/");
    expect(safeNextPath("/auth/login?next=/auth/login")).toBe("/");
    expect(safeNextPath("/auth/signup?next=/")).toBe("/");
  });

  it("returns to developer consent pages after sign-in", () => {
    const consent = "/auth/dev-agent?response_type=code&redirect_uri=http%3A%2F%2F127.0.0.1%3A51235%2Fcallback&state=abc";
    expect(safeNextPath(consent)).toBe(consent);
    expect(safeNextPath("/auth/dev-cli?response_type=code")).toBe("/auth/dev-cli?response_type=code");
    expect(safeNextPath("/auth/dev-agent/extra")).toBe("/");
  });
});

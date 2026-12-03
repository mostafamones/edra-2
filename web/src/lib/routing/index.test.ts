import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock('@/lib/env/public', () => ({ publicEnv: {
  get marketingOrigin() { return process.env.VITE_EDRA_MARKETING_ORIGIN },
  get appOrigin() { return process.env.VITE_EDRA_APP_ORIGIN },
  get learnOrigin() { return process.env.VITE_EDRA_LEARN_ORIGIN },
  get adminOrigin() { return process.env.VITE_EDRA_ADMIN_ORIGIN },
} }));
import { adminHref, classifyHost, describeRoute, internalStaffPath, internalStudentPath, platformOrigins, publicHref, safeRelativePath, staffAcademyHref, validateReturnDestination } from "./index";

afterEach(() => vi.unstubAllEnvs());
function local() {
  vi.stubEnv("NODE_ENV", "development");
  for (const key of ["EDRA_DEV_TUNNEL_HOST", "EDRA_APP_ORIGIN", "EDRA_LEARN_ORIGIN", "EDRA_MARKETING_ORIGIN", "EDRA_ADMIN_ORIGIN", "VITE_EDRA_APP_ORIGIN", "VITE_EDRA_LEARN_ORIGIN", "VITE_EDRA_MARKETING_ORIGIN", "VITE_EDRA_ADMIN_ORIGIN"]) vi.stubEnv(key, "");
}
describe("trusted platform routes", () => {
  it("classifies exact hosts including ports without substring or suffix trust", () => {
    local();
    expect(classifyHost("app.edra.localhost:3000")).toBe("staff");
    expect(classifyHost("learn.edra.localhost:3000")).toBe("student");
    expect(classifyHost("edra.localhost:3000")).toBe("marketing");
    expect(classifyHost("admin.edra.localhost:3000")).toBe("admin");
    for (const host of ["app.edra.localhost.attacker:3000", "admin.edra.localhost.attacker:3000", "app.edra.localhost:4000", "evil-app.edra.localhost:3000", "preview.vercel.app", "app.edra.localhost:3000@evil.test"]) expect(classifyHost(host)).toBeNull();
  });
  it.each([3000, 3001, 3002, 3003, 3004])("accepts local platform origins on port %s", port => {
    local();
    expect(classifyHost(`edra.localhost:${port}`)).toBe("marketing");
    expect(classifyHost(`app.edra.localhost:${port}`)).toBe("staff");
    expect(classifyHost(`learn.edra.localhost:${port}`)).toBe("student");
    expect(classifyHost(`admin.edra.localhost:${port}`)).toBe("admin");
    expect(validateReturnDestination(`http://learn.edra.localhost:${port}/profile`)).toEqual({ platform: "student", path: "/profile" });
    expect(validateReturnDestination(`http://admin.edra.localhost:${port}/customers`, "admin")).toEqual({ platform: "admin", path: "/customers" });
    expect(classifyHost(`app.edra.localhost.evil:${port}`)).toBeNull();
  });
  it("rejects ports outside the development range", () => {
    local();
    for (const port of [2999, 3005, 30000]) {
      expect(classifyHost(`app.edra.localhost:${port}`)).toBeNull();
      expect(validateReturnDestination(`http://learn.edra.localhost:${port}/profile`)).toBeNull();
    }
  });
  it("accepts no development tunnel unless one exact host is configured", () => {
    local();
    expect(classifyHost("mones.ddns.net:3000")).toBeNull();
    vi.stubEnv("EDRA_DEV_TUNNEL_HOST", "Tunnel.Example.net:3000");
    expect(classifyHost("tunnel.example.net:3000")).toBe("staff");
    expect(classifyHost("TUNNEL.example.NET:3000")).toBe("staff");
    for (const host of ["tunnel.example.net", "tunnel.example.net:3001", "evil.tunnel.example.net:3000", "tunnel.example.net.evil:3000", "tunnel.example.net:30000", "mones.ddns.net:3000"]) expect(classifyHost(host)).toBeNull();
  });
  it("ignores malformed development tunnel values", () => {
    local();
    for (const value of ["http://tunnel.example.net:3000", "tunnel.example.net:3000/path", "user@tunnel.example.net:3000", "*.example.net:3000", "tunnel.example.net:3000\n", " tunnel.example.net:3000", "tunnel.example.net:port"]) {
      vi.stubEnv("EDRA_DEV_TUNNEL_HOST", value);
      for (const host of [value, "tunnel.example.net:3000"]) expect(classifyHost(host)).toBeNull();
    }
  });
  it("ignores a populated development tunnel in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EDRA_MARKETING_ORIGIN", "https://edra.example"); vi.stubEnv("VITE_EDRA_MARKETING_ORIGIN", "https://edra.example");
    vi.stubEnv("EDRA_APP_ORIGIN", "https://app.edra.example"); vi.stubEnv("VITE_EDRA_APP_ORIGIN", "https://app.edra.example");
    vi.stubEnv("EDRA_LEARN_ORIGIN", "https://learn.edra.example"); vi.stubEnv("VITE_EDRA_LEARN_ORIGIN", "https://learn.edra.example");
    vi.stubEnv("EDRA_ADMIN_ORIGIN", "https://admin.edra.example"); vi.stubEnv("VITE_EDRA_ADMIN_ORIGIN", "https://admin.edra.example");
    vi.stubEnv("EDRA_DEV_TUNNEL_HOST", "tunnel.example.net:3000");
    expect(classifyHost("app.edra.example")).toBe("staff");
    expect(classifyHost("admin.edra.example")).toBe("admin");
    expect(classifyHost("tunnel.example.net:3000")).toBeNull();
  });
  it("routes roots, staff academy links, globals, admin and unavailable scoped learning separately", () => {
    local();
    expect(describeRoute("staff", "/").internalPath).toBe("/app");
    expect(describeRoute("student", "/").internalPath).toBe("/learn");
    expect(describeRoute("marketing", "/").internalPath).toBe("/");
    expect(describeRoute("admin", "/").internalPath).toBe("/admin");
    expect(describeRoute("admin", "/customers/123?tab=billing").internalPath).toBe("/admin/customers/123");
    expect(adminHref("/api-health")).toBe("http://admin.edra.localhost:3000/api-health");
    expect(publicHref("/admin/customers")).toBe("http://admin.edra.localhost:3000/customers");
    expect(describeRoute("staff", "/magd/students?name=a%20b")).toMatchObject({ academySlug: "magd", scope: "academy", internalPath: "/app/magd/students", canonical: "http://app.edra.localhost:3000/magd/students?name=a%20b" });
    expect(describeRoute("staff", "/account")).toMatchObject({ scope: "global", internalPath: "/account" });
    expect(describeRoute("student", "/profile")).toMatchObject({ scope: "global", internalPath: "/learn/profile" });
    expect(describeRoute("student", "/magd/content")).toMatchObject({ scope: "academy", internalPath: "/learn/academy/magd/content" });
    for (const platform of ["staff", "student"] as const) for (const path of ["/api/student-records", "/auth/verify", "/onboarding/student", "/invite/staff/token", "/_next/static/chunk.js"]) expect(describeRoute(platform, path).internalPath).toBe(path);
  });
  it("keeps manifest identifiers separate from hrefs and matches public or rewritten pathnames", () => {
    local();
    expect(publicHref("/app/students/new", "magd")).toBe("http://app.edra.localhost:3000/magd/students/new");
    expect(publicHref("/app/manage/account", "magd")).toBe("http://app.edra.localhost:3000/magd/manage/account");
    expect(publicHref("/app/manage/account")).toBe("http://app.edra.localhost:3000/account");
    expect(publicHref("/learn/profile")).toBe("http://learn.edra.localhost:3000/profile");
    expect(internalStaffPath("/magd/students", "magd")).toBe("/app/students");
    expect(internalStaffPath("/app/magd/students", "magd")).toBe("/app/students");
    expect(internalStudentPath("/profile")).toBe("/learn/profile");
    expect(() => staffAcademyHref("profile")).toThrow();
  });
  it("rejects conflicting browser/server configuration and duplicate platforms", () => {
    local(); vi.stubEnv("EDRA_APP_ORIGIN", "http://app.edra.localhost:3000"); vi.stubEnv("VITE_EDRA_APP_ORIGIN", "http://wrong.edra.localhost:3000");
    expect(() => platformOrigins()).toThrow(/must match/);
    vi.stubEnv("VITE_EDRA_APP_ORIGIN", "http://app.edra.localhost:3000"); vi.stubEnv("EDRA_LEARN_ORIGIN", "http://app.edra.localhost:3000");
    expect(() => platformOrigins()).toThrow(/distinct/);
  });
  it("requires explicit production origins and HTTPS", () => {
    local(); vi.stubEnv("NODE_ENV", "production");
    expect(() => platformOrigins()).toThrow();
    vi.stubEnv("EDRA_MARKETING_ORIGIN", "http://edra.test");
    expect(() => platformOrigins()).toThrow(/HTTPS/);
  });
});
describe("return destination safety", () => {
  it("allows configured platform origins and academy deep links only", () => {
    local();
    expect(validateReturnDestination("http://learn.edra.localhost:3000/profile?tab=parent")).toEqual({ platform: "student", path: "/profile?tab=parent" });
    expect(validateReturnDestination("/magd/students?group=123")).toEqual({ platform: "staff", path: "/magd/students?group=123" });
  });
  it.each(["//evil.test", "/%2f%2fevil.test", "/%252f%252fevil.test", "/%5cevil.test", "/magd/%00", "/magd/%zz", "https://evil.test/profile", "http://user:pass@app.edra.localhost:3000/magd", "/auth/login", "/api/students", "/_next/static/x", "/invite/staff/token", "/magd#access_token=secret"])("rejects %s", value => {
    local(); expect(validateReturnDestination(value)).toBeNull();
  });
  it("rejects decoded control characters and URL authority bypasses", () => {
    expect(safeRelativePath("/\\evil.test")).toBeNull();
    expect(safeRelativePath("/magd\n")).toBeNull();
  });
});

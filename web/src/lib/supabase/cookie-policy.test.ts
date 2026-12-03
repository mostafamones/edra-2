import { afterEach, describe, expect, it, vi } from "vitest";
import { publicEnv } from "@/lib/env/public";
import { AUTH_COOKIE_NAME, authCookieOptions, isLegacyAuthCookie } from "./cookie-policy";

const initial = { ...publicEnv };
afterEach(() => { vi.unstubAllEnvs(); Object.assign(publicEnv, initial); });
describe("shared auth cookie policy", () => {
  it("shares cookies across the edra.localhost platform hosts", () => {
    publicEnv.appOrigin = "http://app.edra.localhost:3000";
    publicEnv.learnOrigin = "http://learn.edra.localhost:3000";
    publicEnv.adminOrigin = "http://admin.edra.localhost:3000";
    publicEnv.marketingOrigin = "http://edra.localhost:3000";
    vi.stubEnv("EDRA_APP_ORIGIN", "http://app.edra.localhost:3000");
    vi.stubEnv("EDRA_LEARN_ORIGIN", "http://learn.edra.localhost:3000");
    vi.stubEnv("EDRA_ADMIN_ORIGIN", "http://admin.edra.localhost:3000");
    vi.stubEnv("EDRA_MARKETING_ORIGIN", "http://edra.localhost:3000");
    expect(authCookieOptions()).toMatchObject({ name: AUTH_COOKIE_NAME, domain: "edra.localhost", path: "/", sameSite: "lax", secure: false });
  });
  it("rejects unrelated hosts and shared provider domains", () => {
    publicEnv.cookieDomain = "example.com";
    publicEnv.appOrigin = "https://app.example.com";
    publicEnv.learnOrigin = "https://learn.foreign.com";
    publicEnv.adminOrigin = "https://admin.example.com";
    publicEnv.marketingOrigin = "https://example.com";
    vi.stubEnv("EDRA_APP_ORIGIN", "https://app.example.com");
    vi.stubEnv("EDRA_LEARN_ORIGIN", "https://learn.foreign.com");
    vi.stubEnv("EDRA_ADMIN_ORIGIN", "https://admin.example.com");
    vi.stubEnv("EDRA_MARKETING_ORIGIN", "https://example.com");
    expect(() => authCookieOptions()).toThrow(/all configured platform/);
    publicEnv.cookieDomain = "vercel.app";
    expect(() => authCookieOptions()).toThrow(/owned parent domain/);
  });
  it("keeps shared parent cookies for owned production hosts", () => {
    vi.stubEnv("NODE_ENV", "production");
    publicEnv.cookieDomain = "example.com";
    publicEnv.appOrigin = "https://app.example.com";
    publicEnv.learnOrigin = "https://learn.example.com";
    publicEnv.marketingOrigin = "https://example.com";
    publicEnv.adminOrigin = "https://admin.example.com";
    vi.stubEnv("EDRA_APP_ORIGIN", "https://app.example.com");
    vi.stubEnv("EDRA_LEARN_ORIGIN", "https://learn.example.com");
    vi.stubEnv("EDRA_MARKETING_ORIGIN", "https://example.com");
    vi.stubEnv("EDRA_ADMIN_ORIGIN", "https://admin.example.com");
    expect(authCookieOptions()).toMatchObject({ domain: "example.com", secure: true });
    publicEnv.cookieDomain = "localhost";
    expect(() => authCookieOptions()).toThrow(/owned parent domain/);
  });
  it("identifies only this project's old namespace and chunks", () => {
    publicEnv.supabaseUrl = "https://project.supabase.co";
    expect(isLegacyAuthCookie("sb-project-auth-token.1")).toBe(true);
    expect(isLegacyAuthCookie("sb-other-auth-token.0")).toBe(false);
    expect(isLegacyAuthCookie(AUTH_COOKIE_NAME)).toBe(false);
  });
});

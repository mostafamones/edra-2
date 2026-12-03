import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  headers: new Headers(),
  cookies: new Map<string, string>(),
  request: new Request("http://admin.edra.localhost:3000/"),
  accessCheck: { ok: true } as { ok: true } | { ok: false; status: number; reason: string },
  authority: null as null | { userId: string; db: { rpc: ReturnType<typeof vi.fn> } },
}));

vi.mock("@tanstack/react-start/server-only", () => ({}));
vi.mock("@/lib/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
}));
vi.mock("@/lib/cloudflare/access.server", () => ({
  verifyCloudflareAccessRequest: vi.fn(async () => state.accessCheck),
}));
vi.mock("@/lib/server/request", () => ({
  headers: vi.fn(async () => state.headers),
  cookies: vi.fn(async () => ({
    get: (name: string) => {
      const value = state.cookies.get(name);
      return value !== undefined ? { value } : undefined;
    },
  })),
  getRequest: vi.fn(() => state.request),
}));
vi.mock("@/lib/supabase/authority", () => ({
  cookieAuthority: vi.fn(async () => state.authority),
}));

import {
  AdminAuthError,
  loadAdminShellServer,
  requireAdminAccessManager,
  requireAdminBillingEdit,
  requireAdminRead,
} from "./auth.server";

const USER_ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  state.headers = new Headers({
    host: "admin.edra.localhost:3000",
    origin: "http://admin.edra.localhost:3000",
  });
  state.cookies = new Map();
  state.accessCheck = { ok: true };
  state.authority = {
    userId: USER_ID,
    db: {
      rpc: vi.fn().mockResolvedValue({
        data: {
          authorized: true,
          userId: USER_ID,
          role: "developer",
          canEditCustomersBilling: true,
          canManageAccess: true,
        },
        error: null,
      }),
    },
  };
});

describe("admin auth guards", () => {
  it("rejects non-admin hosts even when the user has a valid session", async () => {
    state.headers.set("host", "app.edra.localhost:3000");
    await expect(requireAdminRead()).rejects.toMatchObject({ code: "forbidden" });
    await expect(loadAdminShellServer("/")).rejects.toThrow("NOT_FOUND");
  });

  it("rejects requests when Cloudflare Access edge verification fails", async () => {
    state.accessCheck = { ok: false, status: 403, reason: "invalid" };
    await expect(requireAdminRead()).rejects.toMatchObject({ code: "forbidden" });
    const shell = await loadAdminShellServer("/");
    expect(shell.status).toBe("denied");
  });

  it("redirects unauthenticated users from admin shell and throws unauthenticated on reads", async () => {
    state.authority = null;
    await expect(requireAdminRead()).rejects.toMatchObject({ code: "unauthenticated" });
    await expect(loadAdminShellServer("/customers")).rejects.toThrow("REDIRECT:/auth/login?next=%2Fcustomers");
  });

  it("rejects ordinary academy users without a platform registry entry", async () => {
    state.authority!.db.rpc.mockResolvedValue({ data: { authorized: false }, error: null });
    await expect(requireAdminRead()).rejects.toMatchObject({ code: "forbidden" });
    const shell = await loadAdminShellServer("/");
    expect(shell).toMatchObject({ status: "denied", userId: USER_ID });
  });

  it("enforces exact admin origin and sec-fetch-site on mutations", async () => {
    state.headers.set("origin", "http://app.edra.localhost:3000");
    await expect(requireAdminBillingEdit()).rejects.toBeInstanceOf(AdminAuthError);

    state.headers.set("origin", "http://admin.edra.localhost:3000");
    state.headers.set("sec-fetch-site", "cross-site");
    await expect(requireAdminBillingEdit()).rejects.toMatchObject({ code: "forbidden" });
  });

  it("separates read access from customer/billing edits and access management", async () => {
    state.authority!.db.rpc.mockResolvedValue({
      data: {
        authorized: true,
        userId: USER_ID,
        role: "product_manager",
        canEditCustomersBilling: false,
        canManageAccess: false,
      },
      error: null,
    });
    const read = await requireAdminRead();
    expect(read.access.role).toBe("product_manager");
    await expect(requireAdminBillingEdit()).rejects.toMatchObject({ code: "forbidden" });
    await expect(requireAdminAccessManager()).rejects.toMatchObject({ code: "forbidden" });
  });
});

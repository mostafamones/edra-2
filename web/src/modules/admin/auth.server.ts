import "@tanstack/react-start/server-only";
import { notFound, redirect } from "@/lib/navigation";
import { classifyHost, platformOrigin } from "@/lib/routing";
import { verifyCloudflareAccessRequest } from "@/lib/cloudflare/access.server";
import { cookies, getRequest, headers } from "@/lib/server/request";
import { cookieAuthority, type Authority } from "@/lib/supabase/authority";
import { adminAccessContextSchema, type AdminErrorCode, type AuthorizedAdmin } from "./types";

export class AdminAuthError extends Error {
  constructor(readonly code: AdminErrorCode, message: string) {
    super(message);
  }
}

export function isAdminAuthError(error: unknown): error is AdminAuthError {
  return error instanceof AdminAuthError;
}

export function adminErrorCodeFromDb(message: string | undefined): AdminErrorCode {
  if (!message) return "unavailable";
  if (message.includes("forbidden")) return "forbidden";
  if (message.includes("unauthenticated")) return "unauthenticated";
  if (message.includes("not_found")) return "not_found";
  if (message.includes("last_access_manager")) return "last_access_manager";
  if (message.includes("validation")) return "validation";
  return "unavailable";
}

async function assertAdminHost(mode: "read" | "write") {
  const hdrs = await headers();
  const host = hdrs.get("host") ?? "";
  if (classifyHost(host) !== "admin") {
    throw new AdminAuthError("forbidden", "Admin workspace is only available on the configured admin host.");
  }
  const accessCheck = await verifyCloudflareAccessRequest(getRequest());
  if (!accessCheck.ok) {
    throw new AdminAuthError("forbidden", "Cloudflare Access edge verification is required.");
  }
  if (mode === "write") {
    const origin = hdrs.get("origin");
    const fetchSite = hdrs.get("sec-fetch-site");
    if (origin !== platformOrigin("admin") || fetchSite === "cross-site") {
      throw new AdminAuthError("forbidden", "Write rejected: exact admin origin required.");
    }
  }
}

export async function requireAdminRead(): Promise<Authority & { access: AuthorizedAdmin }> {
  await assertAdminHost("read");
  const authority = await cookieAuthority();
  if (!authority) {
    throw new AdminAuthError("unauthenticated", "Sign in to continue.");
  }
  const { data, error } = await authority.db.rpc("admin_access_context");
  if (error) {
    throw new AdminAuthError(adminErrorCodeFromDb(error.message), "Unable to verify platform admin access.");
  }
  const parsed = adminAccessContextSchema.safeParse(data);
  if (!parsed.success || !parsed.data.authorized) {
    throw new AdminAuthError("forbidden", "Platform admin access is required.");
  }
  return { ...authority, access: parsed.data };
}

export async function requireAdminBillingEdit(): Promise<Authority & { access: AuthorizedAdmin }> {
  await assertAdminHost("write");
  const authority = await cookieAuthority();
  if (!authority) {
    throw new AdminAuthError("unauthenticated", "Sign in to continue.");
  }
  const { data, error } = await authority.db.rpc("admin_access_context");
  if (error) {
    throw new AdminAuthError(adminErrorCodeFromDb(error.message), "Unable to verify platform admin access.");
  }
  const parsed = adminAccessContextSchema.safeParse(data);
  if (!parsed.success || !parsed.data.authorized || !parsed.data.canEditCustomersBilling) {
    throw new AdminAuthError("forbidden", "Customer and billing edit permission is required.");
  }
  return { ...authority, access: parsed.data };
}

export async function requireAdminAccessManager(): Promise<Authority & { access: AuthorizedAdmin }> {
  await assertAdminHost("write");
  const authority = await cookieAuthority();
  if (!authority) {
    throw new AdminAuthError("unauthenticated", "Sign in to continue.");
  }
  const { data, error } = await authority.db.rpc("admin_access_context");
  if (error) {
    throw new AdminAuthError(adminErrorCodeFromDb(error.message), "Unable to verify platform admin access.");
  }
  const parsed = adminAccessContextSchema.safeParse(data);
  if (!parsed.success || !parsed.data.authorized || !parsed.data.canManageAccess) {
    throw new AdminAuthError("forbidden", "Platform access management permission is required.");
  }
  return { ...authority, access: parsed.data };
}

export async function loadAdminShellServer(publicPath: string) {
  const host = (await headers()).get("host") ?? "";
  if (classifyHost(host) !== "admin") notFound();

  const accessCheck = await verifyCloudflareAccessRequest(getRequest());
  if (!accessCheck.ok) {
    return { status: "denied" as const, userId: null, reason: "Cloudflare Access edge verification is required." };
  }

  const authority = await cookieAuthority();
  if (!authority) {
    redirect(`/auth/login?next=${encodeURIComponent(publicPath || "/")}`);
  }

  const { data, error } = await authority.db.rpc("admin_access_context");
  const parsed = error ? null : adminAccessContextSchema.safeParse(data);
  if (!parsed?.success || !parsed.data.authorized) {
    return {
      status: "denied" as const,
      userId: authority.userId,
      reason: "Your account does not have platform admin access.",
    };
  }
  const defaultOpen = (await cookies()).get("sidebar_state")?.value !== "false";
  return { status: "authorized" as const, access: parsed.data, defaultOpen };
}

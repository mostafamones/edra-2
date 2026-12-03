import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import {
  adminAccessRegistryOptions,
  adminApiHealthOptions,
  adminCustomerDetailOptions,
  adminCustomersOptions,
  adminLiveUsersOptions,
  adminOverviewOptions,
  adminRootKey,
  clearAdminQueryCache,
  isAdminDeniedError,
} from "./queries";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const ACADEMY_ID = "33333333-3333-4333-8333-333333333333";

describe("admin query caching", () => {
  it("scopes all query keys to the verified user ID", () => {
    expect(adminOverviewOptions(USER_A, null).queryKey).not.toEqual(
      adminOverviewOptions(USER_B, null).queryKey,
    );
    expect(adminCustomersOptions(USER_A, { search: "", status: "all", plan: "all", limit: 25, offset: 0 }).queryKey).toContain(USER_A);
    expect(adminCustomerDetailOptions(USER_A, ACADEMY_ID, null).queryKey[1]).toBe(USER_A);
    expect(adminAccessRegistryOptions(USER_A).queryKey[1]).toBe(USER_A);
    expect(adminApiHealthOptions(USER_A, {
      days: 7,
      academyScope: "all",
      environment: "all",
      trafficType: "all",
      routeGroup: "all",
    }).queryKey[1]).toBe(USER_A);
  });

  it("keeps live-users key independent of historical range and refreshes every 30s", () => {
    const liveKey = adminLiveUsersOptions(USER_A, ACADEMY_ID);
    const overview = adminOverviewOptions(USER_A, ACADEMY_ID);
    expect(liveKey.refetchInterval).toBe(30_000);
    expect(liveKey.queryKey).not.toEqual(overview.queryKey);
    // One fetch serves every range; only the academy changes the key.
    expect(overview.queryKey).not.toEqual(adminOverviewOptions(USER_A, null).queryKey);
  });

  it("clears cached admin payloads on logout, identity change, or denial", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(adminRootKey(USER_A).concat("overview"), { hello: "a" });
    queryClient.setQueryData(["staff", "unrelated"], { keep: true });

    clearAdminQueryCache(queryClient);

    expect(queryClient.getQueryData(adminRootKey(USER_A).concat("overview"))).toBeUndefined();
    expect(queryClient.getQueryData(["staff", "unrelated"])).toEqual({ keep: true });
  });

  it("detects platform admin denial errors from server calls", () => {
    expect(isAdminDeniedError(new Error("Platform admin access is required."))).toBe(true);
    expect(isAdminDeniedError(new Error("Cloudflare Access edge verification is required."))).toBe(true);
    expect(isAdminDeniedError(new Error("Sign in to continue."))).toBe(true);
    expect(isAdminDeniedError(new Error("Network timeout"))).toBe(false);
  });
});

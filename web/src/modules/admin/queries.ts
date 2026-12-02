import { queryOptions, type QueryClient } from "@tanstack/react-query";
import type { ApiHealthQueryInput } from "@/lib/cloudflare/analytics.server";
import {
  getAdminAccessRegistryFn,
  getAdminAccessStatusFn,
  getAdminApiHealthFn,
  getAdminCustomerDetailFn,
  getAdminCustomersFn,
  getAdminLiveUsersFn,
  getAdminOverviewFn,
  getAdminReportsFn,
} from "./reads";

export const adminRootKey = (userId: string) => ["admin", userId] as const;

export function clearAdminQueryCache(queryClient: QueryClient) {
  void queryClient.cancelQueries({ queryKey: ["admin"] });
  queryClient.removeQueries({ queryKey: ["admin"] });
}

export function isAdminDeniedError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return /forbidden|unauthenticated|sign in|access is required|cloudflare access/i.test(error.message);
}

export const adminAccessOptions = (userId: string) => queryOptions({
  queryKey: [...adminRootKey(userId), "access-status"] as const,
  staleTime: 15_000,
  refetchInterval: 30_000,
  queryFn: () => getAdminAccessStatusFn(),
});

export const adminLiveUsersOptions = (userId: string, academyId: string | null) => queryOptions({
  queryKey: [...adminRootKey(userId), "live-users", academyId ?? "all"] as const,
  staleTime: 15_000,
  refetchInterval: 30_000,
  queryFn: () => getAdminLiveUsersFn({ data: { academyId } }),
});

export const adminOverviewOptions = (userId: string, academyId: string | null, days: 7 | 30 | 90) => queryOptions({
  queryKey: [...adminRootKey(userId), "overview", academyId ?? "all", days] as const,
  staleTime: 30_000,
  queryFn: () => getAdminOverviewFn({ data: { academyId, days } }),
});

export const adminApiHealthOptions = (userId: string, input: ApiHealthQueryInput) => queryOptions({
  queryKey: [...adminRootKey(userId), "api-health", input] as const,
  staleTime: 30_000,
  queryFn: () => getAdminApiHealthFn({ data: input }),
});

export const adminCustomersOptions = (
  userId: string,
  filters: {
    search: string;
    status: "all" | "prospect" | "trial" | "active" | "paused" | "churned";
    plan: "all" | "flat_monthly" | "per_student_monthly" | "combined_monthly" | "none" | "missing_quantity";
    limit: number;
    offset: number;
  },
) => queryOptions({
  queryKey: [...adminRootKey(userId), "customers", filters] as const,
  staleTime: 15_000,
  queryFn: () => getAdminCustomersFn({ data: filters }),
});

export const adminCustomerDetailOptions = (userId: string, academyId: string, asOfDate: string | null) => queryOptions({
  queryKey: [...adminRootKey(userId), "customer", academyId, asOfDate ?? "today"] as const,
  staleTime: 15_000,
  queryFn: () => getAdminCustomerDetailFn({ data: { academyId, asOfDate } }),
});

export const adminAccessRegistryOptions = (userId: string) => queryOptions({
  queryKey: [...adminRootKey(userId), "access-registry"] as const,
  staleTime: 15_000,
  queryFn: () => getAdminAccessRegistryFn(),
});

export const adminReportsOptions = (userId: string, offset: number, limit: number) => queryOptions({
  queryKey: [...adminRootKey(userId), "reports", offset, limit] as const,
  queryFn: () => getAdminReportsFn({ data: { offset, limit } }),
});

// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { AuthorizedAdmin, AdminApiHealthData, AdminCustomerDetail, AdminCustomerList, AdminLiveUsers, AdminOverview, AdminAccessList } from "./types";

const mocks = vi.hoisted(() => ({
  pathname: "/",
  academies: [] as { id: string; platformTeam?: boolean }[],
  authUser: { id: "11111111-1111-4111-8111-111111111111" } as { id: string } | null,
  getAdminAccessStatusFn: vi.fn(),
  getAdminLiveUsersFn: vi.fn(),
  getAdminOverviewFn: vi.fn(),
  getAdminReportsFn: vi.fn(),
  getAdminApiHealthFn: vi.fn(),
  getAdminCustomersFn: vi.fn(),
  getAdminCustomerDetailFn: vi.fn(),
  getAdminAccessRegistryFn: vi.fn(),
  updateCustomerDetails: vi.fn(),
  addCustomerNote: vi.fn(),
  completeCustomerFollowUp: vi.fn(),
  recordBillingTerm: vi.fn(),
  recordBillingCharge: vi.fn(),
  confirmBillingQuantity: vi.fn(),
  grantPlatformAccess: vi.fn(),
  revokePlatformAccess: vi.fn(),
}));

vi.mock("@/lib/navigation", () => ({
  usePathname: () => mocks.pathname,
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/components/shared/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode } & Record<string, unknown>) => (
    <a href={href} {...props}>{children}</a>
  ),
}));
vi.mock("@/components/shared/header-actions", () => ({
  HEADER_ACTIONS_ID: "test-header-actions",
  HeaderActions: ({ children }: { children: ReactNode }) => <div data-testid="header-actions">{children}</div>,
}));
vi.mock("@/modules/auth", () => ({
  useAuth: () => ({ user: mocks.authUser, loading: false, academies: mocks.academies }),
}));
vi.mock("@/modules/account", () => ({
  useAccountProfile: () => ({ name: "Dev Admin", avatarUrl: undefined }),
}));
vi.mock("@/modules/concerns", () => ({
  ConcernPanelProvider: ({ children }: { children: ReactNode }) => children,
  ConcernLauncher: () => <button type="button">Open concerns</button>,
}));
vi.mock("@/components/ui/chart", () => ({
  ChartContainer: ({ children, role, "aria-label": ariaLabel }: { children: ReactNode; role?: string; "aria-label"?: string }) => (
    <div data-testid="chart" role={role} aria-label={ariaLabel}>{children}</div>
  ),
  ChartTooltip: () => null,
  ChartLegend: () => null,
  ChartLegendContent: () => null,
}));
vi.mock("recharts", () => ({
  AreaChart: ({ children }: { children?: ReactNode }) => <div data-testid="area-chart">{children}</div>,
  Area: () => null,
  CartesianGrid: () => null,
  XAxis: () => null,
  YAxis: () => null,
}));
vi.mock("./reads", () => ({
  getAdminAccessStatusFn: (...args: unknown[]) => mocks.getAdminAccessStatusFn(...args),
  getAdminLiveUsersFn: (...args: unknown[]) => mocks.getAdminLiveUsersFn(...args),
  getAdminOverviewFn: (...args: unknown[]) => mocks.getAdminOverviewFn(...args),
  getAdminReportsFn: (...args: unknown[]) => mocks.getAdminReportsFn(...args),
  getAdminApiHealthFn: (...args: unknown[]) => mocks.getAdminApiHealthFn(...args),
  getAdminCustomersFn: (...args: unknown[]) => mocks.getAdminCustomersFn(...args),
  getAdminCustomerDetailFn: (...args: unknown[]) => mocks.getAdminCustomerDetailFn(...args),
  getAdminAccessRegistryFn: (...args: unknown[]) => mocks.getAdminAccessRegistryFn(...args),
}));
vi.mock("./actions", () => ({
  updateCustomerDetails: (...args: unknown[]) => mocks.updateCustomerDetails(...args),
  addCustomerNote: (...args: unknown[]) => mocks.addCustomerNote(...args),
  completeCustomerFollowUp: (...args: unknown[]) => mocks.completeCustomerFollowUp(...args),
  recordBillingTerm: (...args: unknown[]) => mocks.recordBillingTerm(...args),
  recordBillingCharge: (...args: unknown[]) => mocks.recordBillingCharge(...args),
  confirmBillingQuantity: (...args: unknown[]) => mocks.confirmBillingQuantity(...args),
  grantPlatformAccess: (...args: unknown[]) => mocks.grantPlatformAccess(...args),
  revokePlatformAccess: (...args: unknown[]) => mocks.revokePlatformAccess(...args),
}));

import {
  AdminAccessDeniedView,
  AdminAccessView,
  AdminApiHealthView,
  AdminCustomerDetailView,
  AdminCustomersView,
  AdminOverviewView,
  AdminReportsView,
  AdminShell,
} from "./index";

const ADMIN_USER = "11111111-1111-4111-8111-111111111111";
const ACADEMY_ID = "22222222-2222-4222-8222-222222222222";

const FULL_ADMIN: AuthorizedAdmin = {
  authorized: true,
  userId: ADMIN_USER,
  role: "developer",
  canEditCustomersBilling: true,
  canManageAccess: true,
};

const READ_ONLY_ADMIN: AuthorizedAdmin = {
  authorized: true,
  userId: ADMIN_USER,
  role: "product_manager",
  canEditCustomersBilling: false,
  canManageAccess: false,
};

function makeOverview(overrides?: Partial<AdminOverview>): AdminOverview {
  return {
    rangeDays: 30,
    timezone: "Africa/Cairo",
    periodStartDate: "2026-11-03",
    periodEndDate: "2026-12-02",
    previousStartDate: "2026-10-04",
    previousEndDate: "2026-11-02",
    asOf: "2026-12-02T15:00:00.000Z",
    academiesList: [{ id: ACADEMY_ID, name: "Noor Academy", slug: "noor" }],
    accounts: { scope: "platform", currentTotal: 140, periodNew: 18, previousNew: 12, studentLinks: null, staffAccounts: null },
    studentRecords: { currentTotal: 420, periodNew: 45, previousNew: 30 },
    staff: { currentTotal: 22, roleBreakdown: null },
    academies: { currentTotal: 6, periodNew: 2, previousNew: 1 },
    sessions: { periodTotal: 88, live: 3, ended: 85, previousTotal: 70 },
    assessments: {
      total: 41,
      exams: { total: 25, draft: 4, published: 21 },
      assignments: { total: 16, draft: 2, published: 14 },
      periodNew: 9,
      previousNew: 6,
    },
    hoursWatched: {
      trackingStartedAt: "2026-12-01T00:00:00Z",
      trackingStartDateCairo: "2026-12-01",
      trackingStatus: "partial",
      periodHours: 36.5,
      previousHours: null,
      coverage: {
        totalVideoAssets: 12,
        trackedMuxAssets: 8,
        trackedYoutubeAssets: 3,
        untrackedYoutubeAssets: 1,
        otherUntrackedAssets: 0,
      },
    },
    dailyTrend: [
      { date: "2026-12-01", academies: 1, accounts: 4, studentRecords: 10, sessions: 5, hoursWatched: 14.2 },
      { date: "2026-12-02", academies: 0, accounts: 2, studentRecords: 8, sessions: 6, hoursWatched: 22.3 },
    ],
    attention: [
      { kind: "missing_billing_quantity", academyId: ACADEMY_ID, academyName: "Noor Academy", detail: "Per-student plan requires confirmed quantity" },
    ],
    series: {
      asOf: "2026-12-02T15:00:00.000Z",
      today: "2026-12-02",
      // One session a day and one an hour, so each range's total equals its length.
      daily: Array.from({ length: 180 }, (_, index) => ({
        date: new Date(Date.UTC(2026, 11, 2 - 179 + index)).toISOString().slice(0, 10),
        accounts: 0, academies: 0, studentRecords: 0, sessions: 1, assessments: 0, hoursWatched: 0,
      })),
      hourly: Array.from({ length: 48 }, (_, index) => ({
        hour: new Date(Date.UTC(2026, 11, 2, 15) - (47 - index) * 3_600_000).toISOString(),
        accounts: 0, academies: 0, studentRecords: 0, sessions: 1, assessments: 0,
      })),
      activeAccounts: { d1: 3, d7: 9, d30: 27, d90: 60, total: 140 },
      mrr: [{ currency: "EGP", now: 1_250_000, d1: 1_250_000, d7: 1_000_000, d30: 1_000_000, d90: 500_000, academies: 3 }],
    },
    academyActivity: [{
      academyId: ACADEMY_ID,
      name: "Noor Academy",
      students: 120,
      staff: 6,
      sessions: { d1: 2, d7: 11, d30: 40, d90: 95 },
      hours: { d1: 1.5, d7: 12.25, d30: 48, d90: 110.5 },
      lastSessionAt: "2026-12-02T10:00:00Z",
    }],
    ...overrides,
  };
}

function makeApiHealth(overrides?: Partial<AdminApiHealthData>): AdminApiHealthData {
  return {
    state: "ok",
    sampled: true,
    maxSampleInterval: 4,
    retentionDays: 90,
    truncatedByRetention: false,
    note: "Sampling applied up to 4x.",
    headline: {
      requestCount: 1250,
      errors4xx: 20,
      errors5xx: 5,
      errorRate: 0.02,
      p50Ms: 38,
      p95Ms: 145,
      attributedRequests: 900,
      unattributedRequests: 350,
    },
    previousHeadline: { requestCount: 1000, errorRate: 0.01, p95Ms: 120 },
    series: [{ date: "2026-12-02", requests: 1250, errors4xx: 20, errors5xx: 5, errorRate: 0.02, p50Ms: 38, p95Ms: 145 }],
    routes: [
      { routeGroup: "/api/v1/sessions", trafficType: "public_api", requests: 900, errors4xx: 5, errors5xx: 1, errorRate: 6 / 900, p50Ms: 25, p95Ms: 90 },
      { routeGroup: "fn:save-progress", trafficType: "server_fn", requests: 350, errors4xx: 15, errors5xx: 4, errorRate: 19 / 350, p50Ms: 65, p95Ms: 280 },
    ],
    availableEnvironments: ["production"],
    availableRouteGroups: ["/api/v1/sessions", "fn:save-progress"],
    workerContext: {
      state: "ok",
      invocations: 1400,
      errors: 3,
      subrequests: 2800,
      cpuP50Us: 1500,
      cpuP95Us: 4200,
      cpuP99Us: 8900,
      durationP50Ms: 42,
      durationP95Ms: 165,
      sampled: false,
      note: null,
    },
    academiesList: [{ id: ACADEMY_ID, name: "Noor Academy", slug: "noor" }],
    ...overrides,
  };
}

function makeCustomersList(overrides?: Partial<AdminCustomerList>): AdminCustomerList {
  return {
    total: 1,
    asOfDate: "2026-12-02",
    currencyTotals: [{ currency: "EGP", totalMonthlyMinor: 400000, estimatedAcademyCount: 1, missingQuantityCount: 1, billedStudentCount: 160, billedStudentMonthlyMinor: 400000 }],
    items: [
      {
        academyId: ACADEMY_ID,
        name: "Noor Academy",
        slug: "noor",
        createdAt: "2026-09-01T10:00:00Z",
        customerStatus: "active",
        businessContactName: "Omar Hassan",
        followUpAt: null,
        activeStudents: 95,
        activeStaff: 6,
        estimate: {
          asOfDate: "2026-12-02",
          status: "unavailable",
          reason: "missing_confirmed_quantity",
          currency: "EGP",
          monthlyMinor: null,
          term: { id: "33333333-3333-4333-8333-333333333333", planKind: "per_student_monthly", currency: "EGP", amountMinor: 5000, effectiveDate: "2026-12-01" },
          quantity: null,
        },
      },
    ],
    ...overrides,
  };
}

function makeCustomerDetail(overrides?: Partial<AdminCustomerDetail>): AdminCustomerDetail {
  return {
    academy: { id: ACADEMY_ID, name: "Noor Academy", slug: "noor", icon: "school", subject: "Physics", createdAt: "2026-09-01T10:00:00Z" },
    customer: { status: "active", businessContactName: "Omar Hassan", businessContactPhone: "+201000000001", businessContactEmail: "omar@example.com", followUpAt: null, followUpNote: null, updatedAt: null },
    usage: { activeStudents: 95, linkedStudents: 80, staffCount: 6, openAcademicYearStart: 2026, sessions30d: 40, assessmentsTotal: 12, hoursWatched30d: 21.5 },
    currentEstimate: {
      asOfDate: "2026-12-02",
      status: "unavailable",
      reason: "missing_confirmed_quantity",
      currency: "EGP",
      monthlyMinor: null,
      term: { id: "33333333-3333-4333-8333-333333333333", planKind: "per_student_monthly", currency: "EGP", amountMinor: 5000, effectiveDate: "2026-12-01" },
      quantity: null,
    },
    historicalEstimate: {
      asOfDate: "2026-11-15",
      status: "available",
      reason: "ok",
      currency: "EGP",
      monthlyMinor: 300000,
      term: { id: "44444444-4444-4444-8444-444444444444", planKind: "flat_monthly", currency: "EGP", amountMinor: 300000, effectiveDate: "2026-10-01" },
      quantity: null,
    },
    terms: [],
    quantities: [],
    notes: [],
    history: [],
    todayCairo: "2026-12-02",
    ...overrides,
  };
}

function renderWithShell(ui: ReactNode, access: AuthorizedAdmin = FULL_ADMIN) {
  mocks.getAdminAccessStatusFn.mockResolvedValue(access);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <AdminShell access={access} defaultOpen={true}>{ui}</AdminShell>
        </TooltipProvider>
      </QueryClientProvider>,
    ),
  };
}

class FakeResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  vi.clearAllMocks();
  globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
  mocks.pathname = "/";
  mocks.academies = [];
  mocks.authUser = { id: ADMIN_USER };
  mocks.getAdminAccessStatusFn.mockResolvedValue(FULL_ADMIN);
  mocks.getAdminLiveUsersFn.mockResolvedValue({ total: 14, staff: 3, student: 11, windowSeconds: 120, asOf: "2026-12-02T15:00:00Z" } satisfies AdminLiveUsers);
  mocks.getAdminOverviewFn.mockResolvedValue(makeOverview());
  mocks.getAdminApiHealthFn.mockResolvedValue(makeApiHealth());
  mocks.getAdminCustomersFn.mockResolvedValue(makeCustomersList());
  mocks.getAdminCustomerDetailFn.mockResolvedValue(makeCustomerDetail());
  mocks.getAdminAccessRegistryFn.mockResolvedValue({ admins: [], events: [] } satisfies AdminAccessList);

  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

afterEach(() => {
  cleanup();
});

it("links to the reports inbox and replaces its table when there are no reports", async () => {
  mocks.pathname = "/reports";
  mocks.getAdminReportsFn.mockResolvedValue({ status: "ok", rows: [] });
  renderWithShell(<AdminReportsView />);

  expect(screen.getAllByRole("link", { name: "Reports" }).find((link) => link.hasAttribute("href"))?.getAttribute("href")).toBe("/reports");
  await screen.findByText("No reports");
  expect(screen.queryByRole("table", { name: "Issue reports" })).toBeNull();
});

it("shows submitted report metadata to a platform admin", async () => {
  mocks.getAdminReportsFn.mockResolvedValue({ status: "ok", rows: [{
    id: "33333333-3333-4333-8333-333333333333",
    route: "/app/students",
    source: "students/list",
    created_at: "2026-12-02T15:00:00Z",
  }] });
  renderWithShell(<AdminReportsView />, READ_ONLY_ADMIN);

  await screen.findByRole("table", { name: "Issue reports" });
  expect(screen.getByRole("cell", { name: "students/list" })).toBeTruthy();
});

describe("Admin UI components", () => {
  it("goes back from the denial screen without submitting the sign-out form", () => {
    const historyLength = vi.spyOn(window.history, "length", "get").mockReturnValue(2);
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    const signOut = vi.fn();
    try {
      render(<AdminAccessDeniedView reason="Platform access is required." onSignOut={signOut} />);
      fireEvent.click(screen.getByRole("button", { name: "Back" }));
      expect(back).toHaveBeenCalledOnce();
      expect(signOut).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Sign out" }).closest("form")?.getAttribute("action")).toBe("/auth/signout");
    } finally {
      historyLength.mockRestore();
      back.mockRestore();
    }
  });

  it("renders Overview metrics, hours watched coverage/not-started distinction, and independent live errors", async () => {
    mocks.getAdminLiveUsersFn.mockRejectedValueOnce(new Error("RPC timeout"));
    mocks.getAdminOverviewFn.mockResolvedValueOnce(makeOverview({
      hoursWatched: {
        trackingStartedAt: "2026-12-05T00:00:00Z",
        trackingStartDateCairo: "2026-12-05",
        trackingStatus: "not_started",
        periodHours: 0,
        previousHours: null,
        coverage: { totalVideoAssets: 4, trackedMuxAssets: 4, trackedYoutubeAssets: 0, untrackedYoutubeAssets: 0, otherUntrackedAssets: 0 },
      },
    }));

    renderWithShell(<AdminOverviewView />);

    expect(await screen.findByText("Platform overview")).toBeTruthy();
    expect(await screen.findByText("Unavailable")).toBeTruthy();
    expect(screen.getAllByText(/^(Tracking )?[Ss]tarts /).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Noor Academy").length).toBeGreaterThan(0);
  });

  it("switches the overview range from the one fetch without requesting again", async () => {
    renderWithShell(<AdminOverviewView />);
    const sessionsFor = async () => {
      const table = await screen.findByRole("table", { name: "Most active academies" });
      return within(table).getAllByRole("cell")[1].textContent;
    };
    expect(await sessionsFor()).toBe("40");
    expect(screen.getByText("EGP 12,500.00")).toBeTruthy();
    expect(screen.getByText("+EGP 2,500.00")).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: "7d" }));
    expect(await sessionsFor()).toBe("11");

    fireEvent.click(screen.getByRole("radio", { name: "24h" }));
    expect(await sessionsFor()).toBe("2");
    expect(screen.getByText("+EGP 0.00")).toBeTruthy();
    expect(mocks.getAdminOverviewFn).toHaveBeenCalledTimes(1);
  });

  it("handles API Health sampled warning, sorting, and empty-table full replacement", async () => {
    mocks.pathname = "/api-health";
    mocks.getAdminApiHealthFn.mockResolvedValueOnce(makeApiHealth());

    renderWithShell(<AdminApiHealthView />);

    expect(await screen.findByText("Sampled dataset (up to 4x)")).toBeTruthy();
    expect(screen.getAllByText("/api/v1/sessions").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: /p95/i }));

    mocks.getAdminApiHealthFn.mockResolvedValueOnce(makeApiHealth({ state: "ok", sampled: false, note: null, routes: [], series: [] }));
    cleanup();
    renderWithShell(<AdminApiHealthView />);

    expect(await screen.findByText("No route telemetry recorded")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows Unavailable · Missing quantity, replaces empty customer tables, and enforces edit permissions in UI", async () => {
    mocks.pathname = "/customers";
    renderWithShell(<AdminCustomersView />, READ_ONLY_ADMIN);
    expect((await screen.findAllByText("Unavailable · Missing quantity")).length).toBeGreaterThan(0);
    expect(screen.getByText(/EGP\s*4,000\.00/)).toBeTruthy();
    expect(screen.getByText("160")).toBeTruthy();
    expect(screen.getByText(/EGP\s*25\.00 avg \/ student/)).toBeTruthy();

    mocks.getAdminCustomersFn.mockResolvedValueOnce({ total: 0, asOfDate: "2026-12-02", currencyTotals: [], items: [] });
    cleanup();
    renderWithShell(<AdminCustomersView />, READ_ONLY_ADMIN);
    expect(await screen.findByText("No academies yet")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();

    mocks.pathname = `/customers/${ACADEMY_ID}`;
    cleanup();
    renderWithShell(<AdminCustomerDetailView academyId={ACADEMY_ID} />, READ_ONLY_ADMIN);
    await waitFor(() => {
      const mainText = document.querySelector("main")?.textContent ?? "";
      expect(mainText).toContain("Noor Academy");
      expect(mainText).toMatch(/EGP\s*3,000\.00/);
    });
    expect(screen.getByText("Read-only access")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /edit customer/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /confirm quantity/i })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add charge" })).toBeNull();

    cleanup();
    renderWithShell(<AdminCustomerDetailView academyId={ACADEMY_ID} />, FULL_ADMIN);
    expect(await screen.findByRole("button", { name: /confirm quantity/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add charge" })).toBeTruthy();
  });

  it("gates Access management actions by canManageAccess and clears cache on live revocation", async () => {
    mocks.pathname = "/access";
    const { client } = renderWithShell(<AdminAccessView />, READ_ONLY_ADMIN);
    expect(await screen.findByText("No platform admins registered")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /grant or update access/i })).toBeNull();

    client.setQueryData(["admin", ADMIN_USER, "sensitive"], { secret: true });
    mocks.getAdminAccessStatusFn.mockResolvedValue({ authorized: false });
    await client.invalidateQueries({ queryKey: ["admin", ADMIN_USER, "access-status"] });

    cleanup();
    const { rerender } = render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <AdminShell access={FULL_ADMIN} defaultOpen={true}><AdminAccessView /></AdminShell>
        </TooltipProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Platform access denied")).toBeTruthy();
    });
    expect(client.getQueryData(["admin", ADMIN_USER, "sensitive"])).toBeUndefined();

    mocks.authUser = { id: "99999999-9999-4999-8999-999999999999" };
    rerender(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <AdminShell access={FULL_ADMIN} defaultOpen={true}><AdminAccessView /></AdminShell>
        </TooltipProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByText("Platform access denied")).toBeTruthy();
  });

  it("offers Back to staff only with a real academy membership, not the internal Edra Team", async () => {
    mocks.academies = [{ id: "team", platformTeam: true }];
    renderWithShell(<AdminAccessView />);
    expect(screen.getByRole("button", { name: "Open concerns" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Back to staff" })).toBeNull();

    cleanup();
    mocks.academies = [{ id: "team", platformTeam: true }, { id: "real", platformTeam: false }];
    renderWithShell(<AdminAccessView />);
    expect(screen.getByRole("link", { name: "Back to staff" })).toBeTruthy();
  });
});

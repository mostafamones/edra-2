// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const clipboard = vi.hoisted(() => ({ copyText: vi.fn() }));
vi.mock("@/lib/clipboard", () => clipboard);
const mocks = vi.hoisted(() => ({
  loadCouponOptions: vi.fn(), loadCouponBatches: vi.fn(), loadCouponStock: vi.fn(), createCouponType: vi.fn(), generateCoupons: vi.fn(),
  changeCouponPrefix: vi.fn(), renameCouponType: vi.fn(), deleteCouponType: vi.fn(), setCouponTypeColor: vi.fn(), issueCoupon: vi.fn(),
}));
vi.mock("./actions", () => mocks);
vi.mock("@/modules/auth", () => ({ useAuth: () => ({ user: { id: "staff" } }), AcademyGate: ({ children }: { children: (academy: { id: string; name: string }) => React.ReactNode }) => children({ id: "academy", name: "Edra Academy" }) }));
import { TooltipProvider } from "@/components/ui/tooltip";
import { CouponsPage } from "./page";
const scope = { id: "scope", yearId: "year", year: 2026, closed: false, levelId: "grade", level: "Grade", trackId: "science", track: "Science" };
const batch = { id: "batch", created_at: "2026-10-24T10:00:00Z", prefix: "REG", quantity: 1, type_name: "Revision", level: "Grade", track: "Science", created_by_name: "Staff", closed: false, redeemed: 0, revoked: 0 };
function open() { if (!document.getElementById("header-actions")) document.body.insertAdjacentHTML("afterbegin", "<div id=\"header-actions\"></div>"); render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><TooltipProvider><CouponsPage /></TooltipProvider></QueryClientProvider>); }
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  Element.prototype.scrollIntoView = () => {};
  clipboard.copyText.mockResolvedValue(undefined);
  mocks.loadCouponOptions.mockResolvedValue({ ok: true, value: { userId: "staff", programs: [scope], types: [] } });
  mocks.loadCouponBatches.mockResolvedValue({ ok: true, value: { userId: "staff", manager: true, batches: [], hasMore: false } });
  mocks.loadCouponStock.mockResolvedValue({ ok: true, value: { userId: "staff", stock: [] } });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const revision = { id: "type", programId: null, yearId: "year", levelId: null, trackId: null, name: "Revision", prefix: "REVS", isDefault: false, allTracks: true };
const academyPass = { id: "pass", programId: null, yearId: "year", levelId: null, trackId: null, name: "Pass", prefix: "PAS", isDefault: false, allTracks: true };
function withTypes(types: unknown[]) { mocks.loadCouponOptions.mockResolvedValue({ ok: true, value: { userId: "staff", programs: [scope], types } }); }
async function openGenerate() {
  await waitFor(() => expect((screen.getByRole("button", { name: "New batch" }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "New batch" })); return within(await screen.findByRole("dialog"));
}
async function openManage() {
  fireEvent.click(await screen.findByRole("button", { name: "Manage" }));
  return within(await screen.findByRole("dialog", { name: "Coupon types" }));
}

it("shows a retryable loading error and recovers the coupon settings", async () => {
  mocks.loadCouponOptions.mockResolvedValueOnce({ ok: false, message: "Could not load coupon settings. Refresh and try again." });
  open();
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByText("Coupon types")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("button", { name: /^Regular, 0 of 0 left/ })).toBeTruthy();
});
it("shows each type as a ticket with its stock and copies the next code from the shared rotation", async () => {
  withTypes([revision]);
  mocks.loadCouponStock.mockResolvedValue({ ok: true, value: { userId: "staff", stock: [{ type_id: "type", unused: 3, available: 2 }] } });
  mocks.issueCoupon.mockResolvedValue({ ok: true, value: { reuseRequired: false, couponId: "c1", batchId: "batch", label: "REVS-AB7K-9M3R", reused: false } });
  open();
  // The academy Regular has not been created yet, so its ticket cannot copy.
  expect(((await screen.findByRole("button", { name: /^Regular, 0 of 0 left, No unused codes/ })) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Revision, 2 of 3 left, Copy next" }));
  await waitFor(() => expect(mocks.issueCoupon).toHaveBeenCalledWith(expect.objectContaining({ academyId: "academy", typeId: "type", reuse: false })));
  await waitFor(() => expect(clipboard.copyText).toHaveBeenCalledWith("REVS-AB7K-9M3R", expect.anything()));
  expect(await screen.findByText("REVS-AB7K-9M3R")).toBeTruthy();
  expect(screen.getByText("Last copied")).toBeTruthy();
  expect(mocks.loadCouponStock).toHaveBeenCalledWith({ academyId: "academy", yearId: "year" });
});
it("asks before reusing a code once every unused code was copied this round", async () => {
  withTypes([revision]);
  mocks.loadCouponStock.mockResolvedValue({ ok: true, value: { userId: "staff", stock: [{ type_id: "type", unused: 2, available: 0 }] } });
  mocks.issueCoupon.mockResolvedValueOnce({ ok: true, value: { reuseRequired: true, unused: 2 } })
    .mockResolvedValueOnce({ ok: true, value: { reuseRequired: false, couponId: "c1", batchId: "batch", label: "REVS-AB7K-9M3R", reused: true } });
  open(); fireEvent.click(await screen.findByRole("button", { name: "Revision, 0 of 2 left, Review reuse" }));
  const confirm = within(await screen.findByRole("alertdialog"));
  expect(confirm.getByText("All codes copied")).toBeTruthy();
  expect(clipboard.copyText).not.toHaveBeenCalled();
  fireEvent.click(confirm.getByRole("button", { name: "Copy first code again" }));
  await waitFor(() => expect(mocks.issueCoupon).toHaveBeenLastCalledWith(expect.objectContaining({ typeId: "type", reuse: true })));
  await waitFor(() => expect(clipboard.copyText).toHaveBeenCalledWith("REVS-AB7K-9M3R", expect.anything()));
});
it("generates from a ticket's stub with its type chosen and refreshes the batches", async () => {
  withTypes([revision]);
  mocks.generateCoupons.mockResolvedValue({ ok: true, value: { batchId: "new", codes: [{ id: "c1", code: "AB7K9M3R", prefix: "REG" }] } });
  open(); fireEvent.click(await screen.findByRole("button", { name: "Generate Revision coupons" }));
  const dialog = within(await screen.findByRole("dialog"));
  expect((dialog.getByRole("radio", { name: "Revision · REVS" }) as HTMLElement).getAttribute("aria-checked")).toBe("true");
  fireEvent.click(dialog.getByRole("button", { name: "Generate" }));
  await waitFor(() => expect(mocks.generateCoupons).toHaveBeenCalledWith(expect.objectContaining({ levelId: null, trackId: null, typeId: "type" })));
  await waitFor(() => expect(mocks.loadCouponBatches).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole("dialog")).toBeNull();
});
it("defaults New batch to the whole academy's Regular and retries with the same request", async () => {
  mocks.generateCoupons.mockResolvedValue({ ok: false, message: "Retry generation." });
  open(); const dialog = await openGenerate();
  expect((dialog.getByRole("radio", { name: "Regular · REG" }) as HTMLElement).getAttribute("aria-checked")).toBe("true");
  expect((dialog.getByLabelText("Number of coupons") as HTMLInputElement).value).toBe("10");
  fireEvent.click(dialog.getByRole("button", { name: "Generate" }));
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Retry generation."));
  fireEvent.click(dialog.getByRole("button", { name: "Generate" }));
  await waitFor(() => expect(mocks.generateCoupons).toHaveBeenCalledTimes(2));
  expect(mocks.generateCoupons.mock.calls[0][0]).toEqual(mocks.generateCoupons.mock.calls[1][0]);
  expect(mocks.generateCoupons.mock.calls[0][0]).toMatchObject({ academyId: "academy", yearId: "year", levelId: null, typeId: null, quantity: 10 });
});
it("steps the coupon count by five, or by one with Shift, and allows retyping", async () => {
  open(); const dialog = await openGenerate(); const input = dialog.getByLabelText("Number of coupons") as HTMLInputElement;
  fireEvent.click(dialog.getByRole("button", { name: "Increase" })); expect(input.value).toBe("15");
  fireEvent.click(dialog.getByRole("button", { name: "Decrease" }), { shiftKey: true }); expect(input.value).toBe("14");
  fireEvent.change(input, { target: { value: "" } }); expect(input.value).toBe("");
  fireEvent.change(input, { target: { value: "25x" } }); expect(input.value).toBe("25");
});
it("replaces the batch list with an empty state", async () => {
  open(); expect(await screen.findByText("No coupons")).toBeTruthy();
  expect(screen.queryByRole("list", { name: "Coupon batches" })).toBeNull();
});
it("creates a type from the Manage sheet with the next palette color", async () => {
  mocks.createCouponType.mockResolvedValue({ ok: true, value: { id: "pass" } });
  mocks.setCouponTypeColor.mockResolvedValue({ ok: true, value: undefined });
  open(); const sheet = await openManage();
  fireEvent.click(sheet.getByRole("button", { name: "New type" }));
  fireEvent.change(sheet.getByLabelText("Name"), { target: { value: "Pass" } });
  fireEvent.change(sheet.getByLabelText("Prefix"), { target: { value: "pas" } });
  fireEvent.click(sheet.getByRole("button", { name: "Create type" }));
  await waitFor(() => expect(mocks.createCouponType).toHaveBeenCalledWith(expect.objectContaining({ yearId: "year", name: "Pass", prefix: "PAS" })));
  await waitFor(() => expect(mocks.setCouponTypeColor).toHaveBeenCalledWith(expect.objectContaining({ typeId: "pass", color: "lilac" })));
});
it("edits the academy Regular prefix and color, and cannot delete it", async () => {
  mocks.changeCouponPrefix.mockResolvedValue({ ok: true, value: undefined });
  mocks.setCouponTypeColor.mockResolvedValue({ ok: true, value: undefined });
  open(); const sheet = await openManage();
  fireEvent.click(sheet.getByRole("button", { name: /Regular/ }));
  expect((sheet.getByLabelText("Name") as HTMLInputElement).disabled).toBe(true);
  expect(sheet.queryByRole("button", { name: "Delete type" })).toBeNull();
  fireEvent.change(sheet.getByLabelText("Prefix"), { target: { value: "GEN" } });
  fireEvent.click(sheet.getByRole("radio", { name: "Teal" }));
  fireEvent.click(sheet.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(mocks.changeCouponPrefix).toHaveBeenCalledWith(expect.objectContaining({ levelId: null, typeId: null, prefix: "GEN" })));
  await waitFor(() => expect(mocks.setCouponTypeColor).toHaveBeenCalledWith(expect.objectContaining({ typeId: null, color: "teal" })));
});
it("renames and deletes a custom type", async () => {
  withTypes([academyPass]);
  mocks.renameCouponType.mockResolvedValue({ ok: true, value: undefined });
  mocks.deleteCouponType.mockResolvedValue({ ok: true, value: undefined });
  open(); let sheet = await openManage();
  fireEvent.click(sheet.getByRole("button", { name: /Pass/ }));
  fireEvent.change(sheet.getByLabelText("Name"), { target: { value: "Finals" } });
  fireEvent.click(sheet.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(mocks.renameCouponType).toHaveBeenCalledWith(expect.objectContaining({ academyId: "academy", typeId: "pass", name: "Finals" })));
  sheet = within(screen.getByRole("dialog", { name: "Coupon types" }));
  fireEvent.click(await sheet.findByRole("button", { name: /Pass/ }));
  fireEvent.click(sheet.getByRole("button", { name: "Delete type" }));
  fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete type" }));
  await waitFor(() => expect(mocks.deleteCouponType).toHaveBeenCalledWith(expect.objectContaining({ academyId: "academy", typeId: "pass" })));
});
it("does not display batches returned for a different account", async () => {
  mocks.loadCouponBatches.mockResolvedValue({ ok: true, value: { userId: "other", manager: true, hasMore: false, batches: [batch] } });
  open(); expect((await screen.findByRole("alert")).textContent).toContain("Your account changed. Reload this page.");
  expect(screen.queryByRole("list", { name: "Coupon batches" })).toBeNull();
});
it("lets instructors copy and generate existing types without managing them", async () => {
  withTypes([academyPass]);
  mocks.loadCouponBatches.mockResolvedValue({ ok: true, value: { userId: "staff", manager: false, batches: [], hasMore: false } });
  open(); await screen.findByRole("button", { name: /^Pass, / });
  expect(screen.queryByRole("button", { name: "Manage" })).toBeNull();
  expect((await openGenerate()).getByRole("button", { name: "Generate" })).toBeTruthy();
});
it("has no tickets or New batch without an open year", async () => {
  mocks.loadCouponOptions.mockResolvedValue({ ok: true, value: { userId: "staff", programs: [{ ...scope, closed: true }], types: [] } });
  open(); expect(await screen.findByText("No open academic year")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Manage" })).toBeNull();
  expect((screen.getByRole("button", { name: "New batch" }) as HTMLButtonElement).disabled).toBe(true);
});
it("lists batches as plain rows without search or a batch sheet", async () => {
  mocks.loadCouponBatches.mockResolvedValue({ ok: true, value: { userId: "staff", manager: true, hasMore: false, batches: [batch, { ...batch, id: "academy-batch", level: null, track: null }] } });
  open(); const list = await screen.findByRole("list", { name: "Coupon batches" });
  expect(within(list).getAllByText("Revision · 1").length).toBe(2);
  expect(within(list).queryAllByRole("button")).toHaveLength(0);
  expect(screen.queryByRole("searchbox")).toBeNull();
  expect(mocks.loadCouponBatches).toHaveBeenCalledWith(expect.objectContaining({ search: "", prefix: null, academyWide: true }));
});

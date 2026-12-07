// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BreadcrumbTitleProvider, rememberCrumb, useBreadcrumbOverride, useBreadcrumbTitle } from "./breadcrumb-title";

vi.mock("@/lib/navigation", () => ({ usePathname: () => "/academy/assignments/a1" }));

function Shown() { return <p>{useBreadcrumbOverride() ?? "none"}</p>; }
function Page({ title, loading }: { title: string; loading?: boolean }) { useBreadcrumbTitle(title, undefined, loading); return null; }

describe("breadcrumb title", () => {
  it("names a clicked list item while its page loads, then the page's own title wins", () => {
    rememberCrumb("/academy/assignments/a1?from=list", "Algebra homework");
    const { rerender } = render(<BreadcrumbTitleProvider><Shown /></BreadcrumbTitleProvider>);
    expect(screen.getByText("Algebra homework")).toBeTruthy();
    rerender(<BreadcrumbTitleProvider><Shown /><Page title="Assignment" loading /></BreadcrumbTitleProvider>);
    expect(screen.getByText("Algebra homework")).toBeTruthy();
    rerender(<BreadcrumbTitleProvider><Shown /><Page title="Algebra homework (renamed)" /></BreadcrumbTitleProvider>);
    expect(screen.getByText("Algebra homework (renamed)")).toBeTruthy();
  });
});

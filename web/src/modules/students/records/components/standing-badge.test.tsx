// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import type { StudentStanding } from "../standing";
import { StandingBadge } from "./standing-badge";

const standing = (change: Partial<StudentStanding> = {}): StudentStanding => ({
  tier: "B",
  previousTier: "C",
  trend: "up",
  score: 77,
  previousScore: 70,
  resultCount: 4,
  ...change,
});

describe("StandingBadge", () => {
  afterEach(cleanup);

  it("renders a single chevron inside the badge when rising and double chevrons when rising fast", () => {
    const { rerender } = render(<StandingBadge standing={standing({ tier: "B", previousTier: "C", trend: "up" })} />);
    const upBadge = screen.getByRole("img", { name: "B Student, rising from C Student" });
    expect(upBadge.tagName).toBe("SPAN");
    expect(upBadge.textContent).toContain("B Student");
    const upSvg = upBadge.querySelectorAll("svg");
    expect(upSvg).toHaveLength(1);
    const singleUpHtml = upSvg[0].innerHTML;

    rerender(<StandingBadge standing={standing({ tier: "B", previousTier: "D", trend: "up_fast" })} />);
    const fastBadge = screen.getByRole("img", { name: "B Student, rising fast from D Student" });
    const fastSvg = fastBadge.querySelectorAll("svg");
    expect(fastSvg).toHaveLength(1);
    expect(fastSvg[0].innerHTML).not.toBe(singleUpHtml);
  });

  it("renders downward chevrons inside the badge when falling or falling fast", () => {
    const { rerender } = render(
      <StandingBadge standing={standing({ tier: "B", previousTier: "A", trend: "down", score: 82, previousScore: 90 })} />,
    );
    const downBadge = screen.getByRole("img", { name: "B Student, falling from A Student" });
    const downSvg = downBadge.querySelectorAll("svg");
    expect(downSvg).toHaveLength(1);
    const singleDownHtml = downSvg[0].innerHTML;

    rerender(<StandingBadge standing={standing({ tier: "B", previousTier: "A+", trend: "down_fast", score: 78, previousScore: 96 })} />);
    const fastBadge = screen.getByRole("img", { name: "B Student, falling fast from A+ Student" });
    const fastSvg = fastBadge.querySelectorAll("svg");
    expect(fastSvg).toHaveLength(1);
    expect(fastSvg[0].innerHTML).not.toBe(singleDownHtml);
  });

  it("omits trend chevrons when steady", () => {
    render(
      <StandingBadge standing={standing({ tier: "A+", previousTier: "A+", trend: "steady", score: 97, previousScore: 96, resultCount: 5 })} />,
    );
    const badge = screen.getByRole("img", { name: "A+ Student" });
    expect(badge.textContent).toContain("A+ Student");
    expect(badge.querySelectorAll("svg")).toHaveLength(0);
  });

  it("shows an In progress badge without tier or arrows when fewer than 4 results exist", () => {
    render(
      <StandingBadge standing={standing({ tier: null, previousTier: null, trend: "steady", score: null, previousScore: null, resultCount: 2 })} />,
    );
    const badge = screen.getByRole("img", { name: "Standing in progress, 2 of 4 results" });
    expect(badge.textContent).toBe("In progress");
    expect(badge.querySelectorAll("svg")).toHaveLength(0);
  });
});

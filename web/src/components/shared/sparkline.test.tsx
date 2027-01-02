// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Sparkline } from "./sparkline";

afterEach(cleanup);

it("renders nothing when fewer than two finite points are provided", () => {
  expect(render(<Sparkline values={[]} />).container.firstChild).toBeNull();
  expect(render(<Sparkline values={[42, null]} />).container.firstChild).toBeNull();
});

it("renders a monotone SVG area and stroke path without Recharts or style tags", () => {
  const { container } = render(<Sparkline values={[20, 50, 35, 80, 70]} />);
  expect(container.querySelector("svg")).toBeTruthy();
  expect(container.querySelector("style")).toBeNull();
  const paths = container.querySelectorAll("path");
  expect(paths).toHaveLength(2);
  expect(paths[1].getAttribute("d")).toContain("C");
  expect(paths[1].getAttribute("vector-effect")).toBe("non-scaling-stroke");
});

it("splits null gaps into separate runs when connectNulls is false", () => {
  const { container } = render(<Sparkline values={[40, 60, null, 30, 50]} domain={[0, 100]} connectNulls={false} />);
  expect(container.querySelectorAll("path")).toHaveLength(4);
});

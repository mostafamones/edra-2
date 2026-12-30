// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FluidAreaChart, FluidBarChart, niceIntegerTicks, pickTickIndices } from "./fluid-charts";

afterEach(cleanup);

it("generates clean integer ticks covering the data max", () => {
  expect(niceIntegerTicks(0)).toEqual([0, 1, 2, 3, 4]);
  expect(niceIntegerTicks(8)).toEqual([0, 2, 4, 6, 8]);
  expect(niceIntegerTicks(195)).toEqual([0, 50, 100, 150, 200]);
});

it("thins dense X-axis labels evenly without crowding the end", () => {
  expect(pickTickIndices(8, 8)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  expect(pickTickIndices(30, 7)).toEqual([0, 5, 10, 15, 20, 25, 29]);
  expect(pickTickIndices(12, 7)).toEqual([0, 2, 4, 6, 8, 10]);
});

it("renders FluidAreaChart with monotone paths, legend, and zero style tags", () => {
  const data = [
    { label: "Sep 1", present: 20, absent: 2 },
    { label: "Sep 8", present: 24, absent: 1 },
    { label: "Sep 15", present: 22, absent: 3 },
  ];
  const { container } = render(
    <FluidAreaChart
      data={data}
      label={(item) => item.label}
      showLegend
      ariaLabel="Weekly attendance"
      series={[
        { key: "present", label: "Present", color: "var(--chart-2)", value: (item) => item.present },
        { key: "absent", label: "Absent", color: "var(--destructive)", value: (item) => item.absent },
      ]}
    />,
  );
  expect(screen.getByRole("img", { name: "Weekly attendance" })).toBeTruthy();
  expect(screen.getByText("Present")).toBeTruthy();
  expect(screen.getByText("Absent")).toBeTruthy();
  expect(container.querySelector("style")).toBeNull();
  expect(container.querySelectorAll("svg path")).toHaveLength(4);
});

it("supports clickable bars and tooltips in FluidBarChart", () => {
  const onSelect = vi.fn();
  const data = [
    { id: "q1", label: "Q1", percent: 40 },
    { id: "q2", label: "Q2", percent: 85 },
  ];
  render(
    <FluidBarChart
      data={data}
      itemKey={(item) => item.id}
      label={(item) => item.label}
      value={(item) => item.percent}
      color={(item) => (item.percent < 50 ? "var(--destructive)" : "var(--chart-2)")}
      yTicks={[0, 50, 100]}
      yDomain={[0, 100]}
      onSelect={onSelect}
      barAriaLabel={(item) => `${item.label}: ${item.percent}%`}
      renderTooltip={(item) => <div>Tooltip {item.label}</div>}
    />,
  );
  const q1 = screen.getByRole("button", { name: "Q1: 40%" });
  fireEvent.pointerEnter(q1);
  expect(screen.getByText("Tooltip Q1")).toBeTruthy();
  fireEvent.click(q1);
  expect(onSelect).toHaveBeenCalledWith(data[0], 0);
});

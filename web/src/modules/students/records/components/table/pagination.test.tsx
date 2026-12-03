// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StudentsPagination } from "./pagination";

afterEach(cleanup);

it("jumps to a typed page, clamps past the last page and snaps back on invalid input", () => {
  const onPageChange = vi.fn();
  render(<StudentsPagination pageIndex={0} pageSize={30} total={930} onPageChange={onPageChange} onPageSizeChange={vi.fn()} />);
  const input = screen.getByRole("textbox", { name: "Page" }) as HTMLInputElement;
  fireEvent.change(input, { target: { value: "12" } });
  fireEvent.keyDown(input, { key: "Enter" });
  fireEvent.blur(input);
  expect(onPageChange).toHaveBeenLastCalledWith(11);
  fireEvent.change(input, { target: { value: "99" } });
  fireEvent.blur(input);
  expect(onPageChange).toHaveBeenLastCalledWith(30);
  fireEvent.change(input, { target: { value: "abc" } });
  fireEvent.blur(input);
  expect(onPageChange).toHaveBeenCalledTimes(2);
  expect(input.value).toBe("1");
});

// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { TimeSelect } from "./time-select";

afterEach(cleanup);

function Form({ initial = "" }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <TimeSelect id="t" aria-label="Time" value={value} onChange={setValue} />
      <output aria-label="Value">{value}</output>
      <button type="button" disabled={!value}>Save</button>
    </>
  );
}

const field = () => screen.getByRole("textbox", { name: "Time" }) as HTMLInputElement;
const saved = () => screen.getByLabelText("Value").textContent;
const save = () => screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;

it("hands a parseable time to the form while still typing, before blur or Enter", () => {
  render(<Form />);
  fireEvent.change(field(), { target: { value: "4:30 pm" } });
  expect(saved()).toBe("16:30");
  expect(save().disabled).toBe(false);
  expect(field().value).toBe("4:30 pm");
  fireEvent.blur(field());
  expect(field().value).toBe("4:30 PM");
});

it("falls back to the value from before typing for unparseable text and shows it again on blur", () => {
  render(<Form initial="09:00" />);
  fireEvent.change(field(), { target: { value: "4:30 pm" } });
  fireEvent.change(field(), { target: { value: "4:30 pmx" } });
  expect(saved()).toBe("09:00");
  fireEvent.blur(field());
  expect(field().value).toBe("9:00 AM");
});

it("clears on empty text and settles the display on Enter", () => {
  render(<Form initial="09:00" />);
  fireEvent.change(field(), { target: { value: "" } });
  expect(saved()).toBe("");
  expect(save().disabled).toBe(true);
  fireEvent.change(field(), { target: { value: "1630" } });
  fireEvent.keyDown(field(), { key: "Enter" });
  expect(saved()).toBe("16:30");
  expect(field().value).toBe("4:30 PM");
});

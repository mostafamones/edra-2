// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { FormProvider, useForm } from "react-hook-form";
import { TooltipProvider } from "@/components/ui/tooltip";
import { afterEach, expect, it, vi } from "vitest";
import { IconPlus } from "@/components/shared/icons";
import { sheetParts } from "./sheet/config";
import { OutlineContext } from "./outline";
import { PartFrame } from "./part-frame";
import { PartsList } from "./parts-list";

afterEach(cleanup);

const config = sheetParts({
  kindLabels: { question_sheet: "Questions", written_work: "Essay" },
  kindHints: { question_sheet: "", written_work: "" },
  maxQuestions: 20, maxChoices: 4,
});

function Editor({ manual = false } = {}) {
  const part = (position: number) => ({ title: "Part " + position, kind: "question_sheet", instructions: "", questions: [] });
  const form = useForm({ defaultValues: { parts: [{ ...part(1), kind: manual ? "file_upload" : "question_sheet", questions: [{ prompt: "One", maxScore: "1", choices: [] }] }] } });
  const [active, select] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  return (
    <FormProvider {...form}>
      <OutlineContext.Provider value={{ active, select, settingsOpen, setSettingsOpen, question: 0, mobile: false,
        setMobile: vi.fn(), rows: null, mountRows: vi.fn(), tools: null, mountTools: vi.fn() }}>
        <PartsList config={manual ? { ...config, kinds: [{ ...config.kinds[0], value: "file_upload", layout: "ranges" }, ...config.kinds] } : config} locked={false} onEdit={select} maxParts={4} minParts={1} create={part} detach={(p) => p}
          summarize={(p) => ({ title: p.title, subtitle: "", unfinished: false, max: "1", icon: IconPlus })} total={() => "1"} />
        <PartFrame key={active} index={active} type={null}>{null}</PartFrame>
      </OutlineContext.Provider>
    </FormProvider>
  );
}

it("hides Add part while a part is empty and opens settings for the requested part", async () => {
  render(<TooltipProvider><Editor /></TooltipProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Add part" }));
  expect(screen.queryByRole("button", { name: "Add part" })).toBeNull();
  fireEvent.keyDown(screen.getByRole("button", { name: "Actions for part 1" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Settings" }));
  expect((await screen.findByLabelText("Part title") as HTMLInputElement).value).toBe("Part 1");
});

it("keeps incomplete question indicators when another part becomes active", () => {
  render(<TooltipProvider><Editor /></TooltipProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Add part" }));
  const row = screen.getByRole("button", { name: /One/ });
  expect(within(row).getByRole("img", { name: /Add at least two choices/ })).toBeTruthy();
});

it("only shows a sidebar chevron for parts with question rows", () => {
  render(<TooltipProvider><Editor manual /></TooltipProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Add part" }));
  const manual = screen.getByRole("button", { name: "Part 1" });
  expect(manual.querySelector("svg")).toBeNull();
  expect(manual.hasAttribute("aria-expanded")).toBe(false);
  expect(screen.getByRole("button", { name: "Part 2" }).getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(manual);
  const settings = screen.getByRole("button", { name: "Part settings" });
  expect(settings.textContent).toBe("Part 1");
  expect(settings.querySelector("svg")).toBeTruthy();
});

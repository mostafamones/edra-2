// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FormProvider, useForm } from "react-hook-form";
import { TooltipProvider } from "@/components/ui/tooltip";
import { afterEach, expect, it, vi } from "vitest";
import { IconPlus } from "@/components/shared/icons";
import { OutlineContext } from "./outline";
import { PartFrame } from "./part-frame";
import { PartsList } from "./parts-list";

afterEach(cleanup);

function Editor() {
  const part = (position: number) => ({ title: "Part " + position, kind: "online_questions", instructions: "", questions: [] });
  const form = useForm({ defaultValues: { parts: [{ ...part(1), questions: [{ prompt: "One", maxScore: "1", choices: [] }] }] } });
  const [active, select] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  return (
    <FormProvider {...form}>
      <OutlineContext.Provider value={{ active, select, settingsOpen, setSettingsOpen, question: 0, mobile: false,
        setMobile: vi.fn(), rows: null, mountRows: vi.fn(), tools: null, mountTools: vi.fn() }}>
        <PartsList locked={false} onEdit={select} maxParts={4} minParts={1} create={part} detach={(p) => p}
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

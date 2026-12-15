// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";

import { AnnouncementNoteView } from "./note";
import { ReactionBar } from "./reactions";

afterEach(cleanup);

const summary = { reactions: [{ emoji: "👍", count: 3 }, { emoji: "❤️", count: 1 }], myReaction: "👍" };

describe("ReactionBar", () => {
  it("highlights the viewer's reaction; choosing it again removes it, another replaces it", () => {
    const onReact = vi.fn();
    render(<TooltipProvider><ReactionBar summary={summary} onReact={onReact} /></TooltipProvider>);
    const mine = screen.getByRole("button", { name: "👍 3, your reaction" });
    expect(mine.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(mine);
    expect(onReact).toHaveBeenLastCalledWith(null);
    fireEvent.click(screen.getByRole("button", { name: "❤️ 1" }));
    expect(onReact).toHaveBeenLastCalledWith("❤️");
  });

  it("is read-only without a handler", () => {
    render(<TooltipProvider><ReactionBar summary={summary} /></TooltipProvider>);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.getByLabelText("👍 3, your reaction")).toBeTruthy();
  });
});

describe("AnnouncementNoteView", () => {
  it("shows the shared note without audience or recipients, keeping paragraphs as text", () => {
    render(<TooltipProvider><AnnouncementNoteView
      note={{
        academy: { name: "Edra Physics", slug: "physics", icon: "school", bannerArtwork: null, bannerColor: null },
        context: { level: "Grade 10", group: "Physics B" }, author: { name: "Huda Salem", avatarPath: null },
        publishedAt: "2026-12-15T10:00:00Z", editedAt: "2026-12-15T11:00:00Z", title: "Room change for today",
        body: "<b>Room 4</b>\n\nBring your workbook.",
        class: { title: "Physics", startsAt: "2026-12-15T15:00:00Z", endsAt: "2026-12-15T16:30:00Z", sessionId: null, scheduleId: "s", occursOn: "2026-12-15", available: true },
      }}
      reactions={summary} /></TooltipProvider>);
    expect(screen.getByRole("heading", { name: "Room change for today" })).toBeTruthy();
    expect(screen.getByText("<b>Room 4</b>")).toBeTruthy();
    expect(screen.getByText("Bring your workbook.")).toBeTruthy();
    expect(screen.getByText("Grade 10 · Physics B")).toBeTruthy();
    expect(screen.getByText(/Edited/)).toBeTruthy();
    expect(screen.getByText("Physics")).toBeTruthy();
    expect(document.querySelector("b")).toBeNull();
  });
});

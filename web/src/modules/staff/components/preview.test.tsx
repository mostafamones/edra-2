// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DirectMessageContext } from "@/components/shared/direct-message";
import { StaffPreview } from "./preview";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

afterEach(cleanup);

describe("StaffPreview", () => {
  it("shows a message button on the right for other users and starts a direct chat", () => {
    const startDirect = vi.fn();
    render(
      <DirectMessageContext.Provider value={{ userId: "user-a", startDirect }}>
        <StaffPreview userId="user-b" name="Omar Hassan" role="admin" avatarUrl="https://example.com/omar.png" />
      </DirectMessageContext.Provider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Omar Hassan" }));
    const messageButton = screen.getByRole("button", { name: "Message Omar Hassan" });
    expect(messageButton).toBeTruthy();

    fireEvent.click(messageButton);
    expect(startDirect).toHaveBeenCalledWith({
      userId: "user-b",
      name: "Omar Hassan",
      avatarUrl: "https://example.com/omar.png",
    });
    expect(screen.queryByRole("button", { name: "Message Omar Hassan" })).toBeNull();
  });

  it("hides the message button for the current user and when no direct message context is present", () => {
    const startDirect = vi.fn();
    const { rerender } = render(
      <DirectMessageContext.Provider value={{ userId: "user-a", startDirect }}>
        <StaffPreview userId="user-a" name="Mona Ali" role="owner" />
      </DirectMessageContext.Provider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Mona Ali" }));
    expect(screen.queryByRole("button", { name: "Message Mona Ali" })).toBeNull();

    rerender(<StaffPreview userId="user-b" name="Omar Hassan" role="admin" />);
    fireEvent.click(screen.getByRole("button", { name: "Omar Hassan" }));
    expect(screen.queryByRole("button", { name: "Message Omar Hassan" })).toBeNull();
  });
});

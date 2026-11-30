// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
vi.mock("@/modules/staff", async (original) => ({ ...await original<typeof import("@/modules/staff")>(), fetchTeamMembers: vi.fn(async () => [{ user_id: "b", role: "admin" }]) }));
const { ConcernBody, mentionText, splitMentions } = await import("./body");
afterEach(cleanup);

const mona = { userId: "a", name: "Mona" }, omar = { userId: "b", name: "Omar" };
it("splits id tokens, naming each from the current people and leaving typed @text alone", () => {
  expect(splitMentions("hi <@a>, <@b>! @Mona", [mona, omar])).toEqual(["hi ", mona, ", ", omar, "! @Mona"]);
  expect(splitMentions("<@z>", [mona])).toEqual([{ userId: "z", name: null }]);
  expect(splitMentions("x", [])).toEqual(["x"]);
  expect(mentionText("hi <@a> and <@z>", [{ ...mona, name: "Mona Renamed" }])).toBe("hi @Mona Renamed and @Staff");
});

it("renders a mention badge that opens the person's card with their role", async () => {
  render(<QueryClientProvider client={new QueryClient()}><ConcernBody body="ping <@b> see https://x.test" mentions={[omar]} scope={{ academyId: "ac", userId: "a" }} /></QueryClientProvider>);
  expect(screen.getByRole("link", { name: "https://x.test" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "@Omar" }));
  expect(await screen.findByText("Admin")).toBeTruthy();
});

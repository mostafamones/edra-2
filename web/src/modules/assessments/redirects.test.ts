import { describe, expect, it, vi } from "vitest";

const redirect = vi.hoisted(() => vi.fn((path: string) => { throw new Error(`redirect:${path}`); }));
const notFound = vi.hoisted(() => vi.fn(() => { throw new Error("not-found"); }));
const findRetiredQuizExam = vi.hoisted(() => vi.fn());
vi.mock("@/lib/navigation", () => ({ redirect, notFound }));
vi.mock("@/modules/exams/actions", () => ({ findRetiredQuizExam }));

import { Route as Assignments } from "@/routes/app/$academySlug/assignments/index";
import { Route as Exams } from "@/routes/app/$academySlug/exams/index";
import { Route as Quizzes } from "@/routes/app/$academySlug/quizzes/index";
import { legacyQuizRedirect } from "@/routes/-functions/legacy-quiz";

describe("legacy staff list routes", () => {
  it.each([[Assignments, "assignment"], [Quizzes, "exam"], [Exams, "exam"]] as const)("redirects to Assessments with the type selected once the parent guard allows it (%#)", async (route, type) => {
    const loader = route.options.loader as unknown as (context: { params: { academySlug: string }; parentMatchPromise: Promise<{ loaderData: { status: string } }> }) => Promise<unknown>;
    await expect(loader({ params: { academySlug: "science" }, parentMatchPromise: Promise.resolve({ loaderData: { status: "ok" } }) })).rejects.toThrow(`redirect:/science/assessments?type=${type}`);
  });
});

describe("legacy quiz detail links", () => {
  const ok = { status: "ok", academy: { id: "academy-1" } };
  it("open the recorded converted exam, keeping the edit suffix", async () => {
    findRetiredQuizExam.mockResolvedValue("exam-9");
    await expect(legacyQuizRedirect(ok, "science", "quiz-1", "/edit")).rejects.toThrow("redirect:/science/exams/exam-9/edit");
    expect(findRetiredQuizExam).toHaveBeenLastCalledWith({ academyId: "academy-1", quizId: "quiz-1" });
  });
  it("treat an unknown or unconverted id as not found, never as an exam id", async () => {
    findRetiredQuizExam.mockResolvedValue(null);
    await expect(legacyQuizRedirect(ok, "science", "quiz-2", "")).rejects.toThrow("not-found");
    expect(redirect).not.toHaveBeenCalledWith(expect.stringContaining("quiz-2"));
  });
  it("wait for the parent guard", async () => {
    findRetiredQuizExam.mockClear();
    await expect(legacyQuizRedirect({ status: "suspended" }, "science", "quiz-1", "")).resolves.toBeUndefined();
    expect(findRetiredQuizExam).not.toHaveBeenCalled();
  });
});

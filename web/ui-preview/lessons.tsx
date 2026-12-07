import { useSearchParams } from "@/lib/navigation";
import { LearningLessons } from "../src/modules/learning/components/lessons";
import type { LearningLessonsData } from "../src/modules/learning/server";

/** Student My lessons fixture. The URL drives Show all and search the way the route's loader would. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const unit1 = { id: id(100), name: "Unit 1 · Numbers" }, unit2 = { id: id(101), name: "Unit 2 · Ratios" }, unit3 = { id: id(102), name: "Unit 3 · Shapes" };
const access = (status: "active" | "locked") => ({ status, expiresAt: null, grantId: status === "active" ? id(900) : null });
const lesson = (n: number, title: string, path: { id: string; name: string }[], extra = {}) => ({
  id: id(n), title, path, publishedAt: "2026-10-01T10:00:00Z", access: access("active"), progress: { items: [], completed: 0, total: 2 }, blocker: null, upcoming: null, ...extra,
});
const mine = [
  lesson(1, "Fractions · الكسور", [unit1], { progress: { items: [], completed: 1, total: 3 } }),
  lesson(2, "Decimals", [unit1], { blocker: { lessonId: id(1), title: "Fractions · الكسور" } }),
  lesson(4, "Percentages", [unit2]),
];
const eligible = [
  lesson(3, "Proportions", [unit2], { access: access("locked"), progress: undefined, blocker: {} }),
  { id: id(5), title: "Triangles", path: [unit3], upcoming: { scheduledFor: "2026-11-02T16:00:00Z" } },
];
const order = [id(1), id(2), id(3), id(4), id(5)];

export function LessonsExample({ state }: { state: string }) {
  const params = useSearchParams();
  const all = params.get("show") === "all", search = params.get("q") ?? "";
  const source = state === "empty" && !all ? [] : (all ? [...mine, ...eligible] : mine);
  const lessons = source.filter(l => l.title.toLocaleLowerCase().includes(search.toLocaleLowerCase())).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const data = {
    userId: "preview-student", all, search, scope: undefined, academies: [],
    groups: [{ academy: { id: "preview-academy", slug: "coding", name: "Coding Heaven" }, failed: false,
      curriculum: { lessons, total: lessons.length, hasMore: false, resumeId: id(1), expand: [unit1.id] } }],
  } as unknown as LearningLessonsData;
  return <LearningLessons data={data} />;
}

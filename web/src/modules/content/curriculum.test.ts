import { describe, expect, it } from "vitest";
import { applyMove, buildCurriculum, inheritedArtwork, lessonInheritedArtwork, dropDestination, formatRuntime, keyboardMove, keyboardMoves, moveInTree, planMoves, selectionOrder, knownRuntime, pruneCurriculum, samePlace, searchCurriculum, sectionPath, type CurriculumNode, type CurriculumPlacement, type CurriculumSection } from "./curriculum";

type L = { id: string; program_id: string; state: string; draft: { title: string } };
const lesson = (id: string, state = "draft", program_id = "p"): L => ({ id, program_id, state, draft: { title: `Lesson ${id}` } });
const section = (id: string): CurriculumSection => ({ id, program_id: "p", name: `Unit ${id}`, require_lesson_order: false, created_by: null, artwork: null, artwork_color: null });
const at = (item: string, parent: string | null, position: number, kind: "lesson" | "section" = "lesson"): CurriculumPlacement =>
  ({ program_id: "p", lesson_id: kind === "lesson" ? item : null, section_id: kind === "section" ? item : null, parent_section_id: parent, position, optional_review: false });
// seed, u1[u2[a], b], c  — written out of order to show the build sorts by position.
const placements = [at("c", null, 2), at("u1", null, 1, "section"), at("seed", null, 0), at("b", "u1", 1), at("u2", "u1", 0, "section"), at("a", "u2", 0)];
const sections = [section("u1"), section("u2")];
const lessons = [lesson("seed"), lesson("a", "published"), lesson("b"), lesson("c", "archived")];
/** 'seed,u1[u2[a],b],c' */
const shape = (nodes: CurriculumNode<L>[]): string => nodes.map(n => n.kind === "section" ? `${n.id}[${shape(n.children)}]` : n.id).join(",");
const tree = (list = placements) => buildCurriculum("p", list, sections, lessons);
/** Applies a move the way the database does and reads the tree back. */
const after = (id: string, to: ReturnType<typeof keyboardMove>) => shape(tree(applyMove(placements, "p", id, to!)));

describe("curriculum tree", () => {
  it("interleaves sections and lessons in authored order, showing unplaced lessons last at the root", () => {
    expect(shape(tree())).toBe("seed,u1[u2[a],b],c");
    expect(shape(buildCurriculum("p", placements, sections, [...lessons, lesson("new")]))).toBe("seed,u1[u2[a],b],c,new");
    expect(buildCurriculum("other", placements, sections, lessons)).toEqual([]);
  });

  it("prunes by lesson filters, keeping empty sections only when asked", () => {
    expect(shape(pruneCurriculum(tree(), l => l.state === "published", false))).toBe("u1[u2[a]]");
    expect(shape(pruneCurriculum(tree(), l => l.state === "archived", true))).toBe("u1[u2[]],c");
  });

  it("searches section and lesson names with their full path", () => {
    expect(searchCurriculum(tree(), "lesson a", () => true).map(r => [r.node.id, r.path.join("/")])).toEqual([["a", "Unit u1/Unit u2"]]);
    expect(searchCurriculum(tree(), "UNIT U2", () => true).map(r => r.node.id)).toEqual(["u2"]);
    expect(searchCurriculum(tree(), "lesson", l => l.state !== "archived").map(r => r.node.id)).toEqual(["seed", "a", "b"]);
    expect(sectionPath(tree(), "a").map(s => s.id)).toEqual(["u1", "u2"]);
  });

  it("moves with the keyboard like the material editor: up, down, into the section above and out after the parent", () => {
    expect(after("c", keyboardMove(tree(), "c", "up"))).toBe("seed,c,u1[u2[a],b]");
    expect(after("seed", keyboardMove(tree(), "seed", "down"))).toBe("u1[u2[a],b],seed,c");
    expect(after("c", keyboardMove(tree(), "c", "in"))).toBe("seed,u1[u2[a],b,c]");
    expect(after("a", keyboardMove(tree(), "a", "out"))).toBe("seed,u1[u2[],a,b],c");
    expect(after("u2", keyboardMove(tree(), "u2", "out"))).toBe("seed,u1[b],u2[a],c");
    expect(keyboardMove(tree(), "seed", "up")).toBeNull();
    expect(keyboardMove(tree(), "c", "down")).toBeNull();
    expect(keyboardMove(tree(), "seed", "in")).toBeNull();
    expect(keyboardMove(tree(), "seed", "out")).toBeNull();
  });

  it("drops beside a row or into a section, never inside the dragged section", () => {
    expect(after("c", dropDestination(tree(), "c", "seed", "before"))).toBe("c,seed,u1[u2[a],b]");
    expect(after("seed", dropDestination(tree(), "seed", "b", "after"))).toBe("u1[u2[a],b,seed],c");
    expect(after("c", dropDestination(tree(), "c", "u2", "into"))).toBe("seed,u1[u2[a,c],b]");
    expect(dropDestination(tree(), "u1", "u2", "into")).toBeNull();
    expect(dropDestination(tree(), "u1", "a", "before")).toBeNull();
    expect(dropDestination(tree(), "c", "seed", "into")).toBeNull();
    expect(dropDestination(tree(), "c", "c", "after")).toBeNull();
  });

  it("keeps positions dense after any move and recognizes a move to the current place", () => {
    const moved = applyMove(placements, "p", "u2", { parentId: null, position: 0 });
    for (const parent of [null, "u1", "u2"]) {
      const positions = moved.filter(p => p.parent_section_id === parent).map(p => p.position).sort();
      expect(positions).toEqual(positions.map((_, i) => i));
    }
    expect(samePlace(placements, "p", "b", { parentId: "u1", position: 1 })).toBe(true);
    expect(samePlace(placements, "p", "b", { parentId: "u1", position: 0 })).toBe(false);
  });
});

describe("moving a selection", () => {
  const run = (moves: ReturnType<typeof planMoves<L>>) => shape(moves!.reduce((list, m) => moveInTree(list, m.id, m.to), tree()));
  const viaPlacements = (moves: ReturnType<typeof planMoves<L>>) => shape(tree(moves!.reduce((list, m) => applyMove(list, "p", m.id, m.to), placements)));

  it("moves in the tree the way the database applies placements", () => {
    for (const [id, to] of [["b", { parentId: null, position: 0 }], ["u2", { parentId: null, position: 3 }], ["seed", { parentId: "u2", position: 1 }]] as const)
      expect(shape(moveInTree(tree(), id, to))).toBe(after(id, to));
  });

  it("orders a selection by the tree and drops items inside a selected section", () => {
    expect(selectionOrder(tree(), new Set(["c", "a", "seed"]))).toEqual(["seed", "a", "c"]);
    expect(selectionOrder(tree(), new Set(["a", "u1", "c"]))).toEqual(["u1", "c"]);
  });

  it("keeps the selection together when pasted into a section or dropped beside a row", () => {
    const into = planMoves(tree(), ["seed", "c"], (t, id) => dropDestination(t, id, "u2", "into"));
    expect(run(into)).toBe("u1[u2[a,seed,c],b]");
    expect(viaPlacements(into)).toBe("u1[u2[a,seed,c],b]");
    expect(run(planMoves(tree(), ["seed", "b"], (t, id) => dropDestination(t, id, "c", "after")))).toBe("u1[u2[a]],c,seed,b");
    // A section can't land inside itself.
    expect(planMoves(tree(), ["u1"], (t, id) => dropDestination(t, id, "u2", "into"))).toBeNull();
  });

  it("steps a selection with the keyboard in order, or not at all", () => {
    expect(run(keyboardMoves(tree(), ["u1", "c"], "up"))).toBe("u1[u2[a],b],c,seed");
    expect(run(keyboardMoves(tree(), ["seed", "u1"], "down"))).toBe("c,seed,u1[u2[a],b]");
    expect(run(keyboardMoves(tree(), ["u2", "b"], "out"))).toBe("seed,u1[],u2[a],b,c");
    expect(keyboardMoves(tree(), ["seed", "c"], "up")).toBeNull();
  });
});

describe("lesson runtime", () => {
  const assets = [
    { id: "v1", kind: "video", duration_seconds: 2.5 * 3600 }, { id: "v2", kind: "video", duration_seconds: 1.75 * 3600 },
    { id: "v3", kind: "video", duration_seconds: null }, { id: "d", kind: "document", duration_seconds: null },
  ];
  it("sums known explanation and answer video lengths and notes unknown ones", () => {
    expect(knownRuntime([{ kind: "explanation", assetId: "v1" }, { kind: "answer", assetId: "v2" }, { kind: "document", assetId: "d" }], assets)).toEqual({ seconds: 4.25 * 3600, unknown: false });
    expect(knownRuntime([{ kind: "explanation", assetId: "v3" }, { kind: "assessment" }], assets)).toEqual({ seconds: 0, unknown: true });
    expect(formatRuntime(4.25 * 3600)).toBe("4 h 15 min");
    expect(formatRuntime(3600)).toBe("1 h");
    expect(formatRuntime(150)).toBe("3 min");
  });
});

describe("inheritedArtwork", () => {
  type L = { id: string };
  const lesson = (id: string): CurriculumNode<L> => ({ kind: "lesson", id, parentId: null, lesson: { id }, optionalReview: false });
  const unit = (id: string, children: CurriculumNode<L>[], artwork: string | null = null, color: string | null = null): CurriculumNode<L> =>
    ({ kind: "section", id, parentId: null, section: { ...section(id), artwork, artwork_color: color }, children });
  const known = (artwork: string) => artwork !== "physics/retired";

  it("follows the direct parent, then the nearest ancestor with artwork, else nothing", () => {
    const tree = [lesson("root"), unit("a", [lesson("a1"), unit("b", [lesson("b1"), unit("c", [lesson("c1")], "coding/python", "#2f6fe0")])], "physics/atom")];
    const map = inheritedArtwork(tree, known);
    expect(map.get("root")).toBeNull();
    expect(map.get("a1")).toEqual({ artwork: "physics/atom", color: null, from: "Unit a" });
    expect(map.get("b1")).toEqual({ artwork: "physics/atom", color: null, from: "Unit a" });
    expect(map.get("c1")).toEqual({ artwork: "coding/python", color: "#2f6fe0", from: "Unit c" });
  });

  it("skips a section whose artwork left the catalog and leaves sections without artwork alone", () => {
    const map = inheritedArtwork([unit("a", [unit("b", [lesson("b1")], "physics/retired")], "physics/atom"), unit("x", [lesson("x1")])], known);
    expect(map.get("b1")).toMatchObject({ artwork: "physics/atom", from: "Unit a" });
    expect(map.get("x1")).toBeNull();
  });
});

describe("lessonInheritedArtwork", () => {
  const place = (item: { lesson?: string; section?: string }, parent: string | null): CurriculumPlacement =>
    ({ program_id: "p", lesson_id: item.lesson ?? null, section_id: item.section ?? null, parent_section_id: parent, position: 0, optional_review: false });
  const placements = [place({ section: "a" }, null), place({ section: "b" }, "a"), place({ lesson: "b1" }, "b"), place({ lesson: "root" }, null)];
  const known = (artwork: string) => artwork !== "physics/retired";

  it("walks up from the lesson's parent to the nearest section with artwork", () => {
    const sections = [{ ...section("a"), artwork: "physics/atom" }, { ...section("b"), artwork: "physics/retired" }];
    expect(lessonInheritedArtwork("b1", placements, sections, known)).toEqual({ artwork: "physics/atom", color: null, from: "Unit a" });
    expect(lessonInheritedArtwork("root", placements, sections, known)).toBeNull();
    expect(lessonInheritedArtwork("b1", placements, [section("a"), section("b")], known)).toBeNull();
  });
});

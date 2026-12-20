// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import type { CurriculumLesson } from "@/modules/content/server";
import { buildTree, readTreeMemory, treeKey, writeTreeMemory, type TreeNode } from "./tree";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const unit = { id: id(100), name: "Unit 1" }, part = { id: id(101), name: "Part A" }, later = { id: id(102), name: "Unit 2" };
const lesson = (n: number, path: { id: string; name: string }[]): CurriculumLesson => ({ id: id(n), title: `L${n}`, path, artworks: [], upcoming: { scheduledFor: "2026-12-08T10:00:00Z" } });
const shape = (nodes: TreeNode[]): string => nodes.map((node) => node.kind === "lesson" ? node.lesson.title : `${node.name}(${node.lessons})[${shape(node.children)}]`).join(",");

describe("buildTree", () => {
  it("nests preorder lessons under their ancestors, keeping authored sibling order", () => {
    const tree = buildTree([lesson(1, []), lesson(2, [unit]), lesson(3, [unit, part]), lesson(4, [unit]), lesson(5, [later]), lesson(6, [])]);
    expect(shape(tree)).toBe("L1,Unit 1(3)[L2,Part A(1)[L3],L4],Unit 2(1)[L5],L6");
  });
  it("shows no branch without a visible lesson", () => {
    expect(buildTree([])).toEqual([]);
  });
});

describe("tree memory", () => {
  afterEach(() => sessionStorage.clear());
  it("is kept per view and ignores malformed entries", () => {
    const mine = treeKey({ userId: "student", all: false, search: "" }), all = treeKey({ userId: "student", all: true, search: "" });
    writeTreeMemory(mine, { open: [unit.id], scrollY: 240 });
    expect(readTreeMemory(treeKey({ userId: "other", all: false, search: "" }))).toBeNull();
    expect(readTreeMemory(mine)).toEqual({ open: [unit.id], scrollY: 240 });
    expect(readTreeMemory(all)).toBeNull();
    sessionStorage.setItem(all, "{bad");
    expect(readTreeMemory(all)).toBeNull();
    expect(treeKey({ userId: "student", all: false, slug: "a", search: "" })).not.toBe(mine);
  });
});

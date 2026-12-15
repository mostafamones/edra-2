/** A program's curriculum: sections and lessons interleaved in authored order, as the staff read stores them. */
export type CurriculumSection = {
  id: string; program_id: string; name: string; require_lesson_order: boolean; created_by: string | null;
  /** Optional artwork from the bundled library; a null color keeps the artwork's own. */
  artwork: string | null; artwork_color: string | null;
};
export type CurriculumPlacement = {
  program_id: string; lesson_id: string | null; section_id: string | null; parent_section_id: string | null; position: number; optional_review: boolean;
};
export type CurriculumNode<L> =
  | { kind: "section"; id: string; parentId: string | null; section: CurriculumSection; children: CurriculumNode<L>[] }
  | { kind: "lesson"; id: string; parentId: string | null; lesson: L; optionalReview: boolean };
/** Artwork a lesson takes from a section, and that section's name. */
export type InheritedArtwork = { artwork: string; color: string | null; from: string };

/**
 * What each lesson inherits: the artwork of its nearest ancestor section that has one (a section whose artwork
 * `known` rejects counts as having none), or null. A lesson's own artwork, when set, takes precedence when shown.
 */
export function inheritedArtwork<L extends { id: string }>(tree: readonly CurriculumNode<L>[], known: (artwork: string) => boolean) {
  const result = new Map<string, InheritedArtwork | null>();
  const walk = (nodes: readonly CurriculumNode<L>[], inherited: InheritedArtwork | null) => {
    for (const node of nodes) {
      if (node.kind === "lesson") { result.set(node.id, inherited); continue; }
      const own = node.section.artwork && known(node.section.artwork)
        ? { artwork: node.section.artwork, color: node.section.artwork_color, from: node.section.name } : null;
      walk(node.children, own ?? inherited);
    }
  };
  walk(tree, null);
  return result;
}

/** What one lesson inherits, from its placement up through its parent sections. */
export function lessonInheritedArtwork(lessonId: string, placements: readonly CurriculumPlacement[], sections: readonly CurriculumSection[], known: (artwork: string) => boolean): InheritedArtwork | null {
  const parentOf = new Map(placements.map(p => [(p.lesson_id ?? p.section_id)!, p.parent_section_id]));
  const sectionById = new Map(sections.map(s => [s.id, s]));
  let parent = parentOf.get(lessonId) ?? null;
  for (let depth = 0; parent && depth < 64; depth++) {
    const section = sectionById.get(parent);
    if (!section) return null;
    if (section.artwork && known(section.artwork)) return { artwork: section.artwork, color: section.artwork_color, from: section.name };
    parent = parentOf.get(parent) ?? null;
  }
  return null;
}

/** Where an item goes: a parent section (null is the program root) and its 0-based index among that parent's other children. */
export type Destination = { parentId: string | null; position: number };

const itemId = (p: CurriculumPlacement) => (p.lesson_id ?? p.section_id)!;

/** The program's tree. A lesson without a placement (a read taken mid-change) is shown at the root end until the next read. */
export function buildCurriculum<L extends { id: string; program_id: string }>(programId: string, placements: readonly CurriculumPlacement[],
  sections: readonly CurriculumSection[], lessons: readonly L[]): CurriculumNode<L>[] {
  const own = placements.filter(p => p.program_id === programId).sort((a, b) => a.position - b.position);
  const sectionById = new Map(sections.map(s => [s.id, s])), lessonById = new Map(lessons.map(l => [l.id, l]));
  const children = new Map<string | null, CurriculumPlacement[]>();
  for (const p of own) children.set(p.parent_section_id, [...children.get(p.parent_section_id) ?? [], p]);
  const build = (parentId: string | null, depth: number): CurriculumNode<L>[] => depth > 64 ? [] : (children.get(parentId) ?? []).flatMap((p): CurriculumNode<L>[] => {
    if (p.section_id) {
      const section = sectionById.get(p.section_id);
      return section ? [{ kind: "section", id: section.id, parentId, section, children: build(section.id, depth + 1) }] : [];
    }
    const lesson = lessonById.get(p.lesson_id!);
    return lesson ? [{ kind: "lesson", id: lesson.id, parentId, lesson, optionalReview: p.optional_review }] : [];
  });
  const placed = new Set(own.map(itemId));
  return [...build(null, 0), ...lessons.filter(l => l.program_id === programId && !placed.has(l.id))
    .map((lesson): CurriculumNode<L> => ({ kind: "lesson", id: lesson.id, parentId: null, lesson, optionalReview: false }))];
}

export function findNode<L>(nodes: readonly CurriculumNode<L>[], id: string): CurriculumNode<L> | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const found = node.kind === "section" ? findNode(node.children, id) : undefined;
    if (found) return found;
  }
}
/** The sections above an item, outermost first. */
export function sectionPath<L>(nodes: readonly CurriculumNode<L>[], id: string): CurriculumSection[] {
  for (const node of nodes) {
    if (node.id === id) return [];
    if (node.kind !== "section") continue;
    const below = sectionPath(node.children, id);
    if (below.length || findNode(node.children, id)) return [node.section, ...below];
  }
  return [];
}
const siblings = <L>(nodes: readonly CurriculumNode<L>[], parentId: string | null) => {
  if (parentId === null) return nodes;
  const parent = findNode(nodes, parentId);
  return parent?.kind === "section" ? parent.children : [];
};
export const lessonCount = <L>(node: CurriculumNode<L>): number => node.kind === "lesson" ? 1 : node.children.reduce((sum, child) => sum + lessonCount(child), 0);

/** Lessons that `keep` accepts, inside the sections leading to them. `empty` also keeps sections without any. */
export function pruneCurriculum<L>(nodes: readonly CurriculumNode<L>[], keep: (lesson: L) => boolean, empty: boolean): CurriculumNode<L>[] {
  return nodes.flatMap((node): CurriculumNode<L>[] => {
    if (node.kind === "lesson") return keep(node.lesson) ? [node] : [];
    const children = pruneCurriculum(node.children, keep, empty);
    return empty || children.length ? [{ ...node, children }] : [];
  });
}

/** Sections and accepted lessons whose name contains the query, in tree order, each with the names of the sections above it. */
export function searchCurriculum<L extends { draft: { title: string } }>(nodes: readonly CurriculumNode<L>[], query: string, keep: (lesson: L) => boolean, path: string[] = []): { node: CurriculumNode<L>; path: string[] }[] {
  const needle = query.trim().toLocaleLowerCase();
  return nodes.flatMap(node => {
    const name = node.kind === "section" ? node.section.name : node.lesson.draft.title;
    const hit = name.toLocaleLowerCase().includes(needle) && (node.kind === "section" || keep(node.lesson)) ? [{ node, path }] : [];
    return node.kind === "section" ? [...hit, ...searchCurriculum(node.children, query, keep, [...path, node.section.name])] : hit;
  });
}

/** Keyboard moves, like the material editor: up and down among siblings, into the section just above, or out after the parent. */
export function keyboardMove<L>(nodes: readonly CurriculumNode<L>[], id: string, direction: "up" | "down" | "in" | "out"): Destination | null {
  const node = findNode(nodes, id);
  if (!node) return null;
  const list = siblings(nodes, node.parentId), index = list.findIndex(n => n.id === id);
  if (direction === "up") return index > 0 ? { parentId: node.parentId, position: index - 1 } : null;
  if (direction === "down") return index < list.length - 1 ? { parentId: node.parentId, position: index + 1 } : null;
  if (direction === "in") {
    const above = list[index - 1];
    return above?.kind === "section" ? { parentId: above.id, position: above.children.length } : null;
  }
  if (node.parentId === null) return null;
  const parent = findNode(nodes, node.parentId)!;
  return { parentId: parent.parentId, position: siblings(nodes, parent.parentId).findIndex(n => n.id === parent.id) + 1 };
}

export type DropZone = "before" | "after" | "into";
/** Where a dragged row lands when dropped on a row; null when it can't (onto itself or inside its own section). */
export function dropDestination<L>(nodes: readonly CurriculumNode<L>[], draggedId: string, targetId: string, zone: DropZone): Destination | null {
  const dragged = findNode(nodes, draggedId), target = findNode(nodes, targetId);
  if (!dragged || !target || draggedId === targetId) return null;
  const parentId = zone === "into" ? target.id : target.parentId;
  if (zone === "into" && target.kind !== "section") return null;
  if (dragged.kind === "section" && parentId !== null && (parentId === dragged.id || findNode(dragged.children, parentId))) return null;
  const others = (zone === "into" ? (target as Extract<CurriculumNode<L>, { kind: "section" }>).children : siblings(nodes, parentId)).filter(n => n.id !== draggedId);
  return { parentId, position: zone === "into" ? others.length : others.findIndex(n => n.id === targetId) + (zone === "after" ? 1 : 0) };
}

/** The tree after one move, as `applyMove` leaves the placements. */
export function moveInTree<L>(nodes: readonly CurriculumNode<L>[], id: string, to: Destination): CurriculumNode<L>[] {
  const node = findNode(nodes, id);
  if (!node) return [...nodes];
  const without = (list: readonly CurriculumNode<L>[]): CurriculumNode<L>[] => list.filter(n => n.id !== id).map(n => n.kind === "section" ? { ...n, children: without(n.children) } : n);
  const insert = (list: CurriculumNode<L>[], parentId: string | null): CurriculumNode<L>[] => parentId === to.parentId
    ? [...list.slice(0, to.position), { ...node, parentId }, ...list.slice(to.position)]
    : list.map(n => n.kind === "section" ? { ...n, children: insert(n.children, n.id) } : n);
  return insert(without(nodes), null);
}

/** Selected items in tree order, without those inside another selected section: they move with it. */
export function selectionOrder<L>(nodes: readonly CurriculumNode<L>[], ids: ReadonlySet<string>): string[] {
  return nodes.flatMap(n => ids.has(n.id) ? [n.id] : n.kind === "section" ? selectionOrder(n.children, ids) : []);
}

/**
 * Moves several items one after another, each placed from the tree the previous move left: `first` places the first,
 * `next` the rest (by default right after the previous one, keeping them together). Null when any of them can't move.
 */
export function planMoves<L>(nodes: readonly CurriculumNode<L>[], ids: readonly string[], first: (tree: readonly CurriculumNode<L>[], id: string) => Destination | null,
  next: (tree: readonly CurriculumNode<L>[], id: string, previous: string) => Destination | null = (tree, id, previous) => dropDestination(tree, id, previous, "after")) {
  let tree = nodes, previous: string | null = null;
  const moves: { id: string; to: Destination }[] = [];
  for (const id of ids) {
    const to = previous === null ? first(tree, id) : next(tree, id, previous);
    if (!to) return null;
    moves.push({ id, to }); tree = moveInTree(tree, id, to); previous = id;
  }
  return moves;
}

/** Keyboard moves for a selection: every item takes the same step, from the end the step moves toward so they keep their order. */
export function keyboardMoves<L>(nodes: readonly CurriculumNode<L>[], ids: readonly string[], direction: "up" | "down" | "in" | "out") {
  const step = (tree: readonly CurriculumNode<L>[], id: string) => keyboardMove(tree, id, direction);
  return planMoves(nodes, direction === "down" || direction === "out" ? [...ids].reverse() : ids, step, step);
}

/** True when the item already sits at the destination. */
export function samePlace(placements: readonly CurriculumPlacement[], programId: string, id: string, to: Destination) {
  const current = placements.find(p => p.program_id === programId && itemId(p) === id);
  return !!current && current.parent_section_id === to.parentId && current.position === to.position;
}

/** The placements after a move, the way the database applies it: both sibling lists stay dense. */
export function applyMove(placements: readonly CurriculumPlacement[], programId: string, id: string, to: Destination): CurriculumPlacement[] {
  const current = placements.find(p => p.program_id === programId && itemId(p) === id);
  if (!current) return [...placements];
  return placements.map(p => {
    if (p === current) return { ...p, parent_section_id: to.parentId, position: to.position };
    if (p.program_id !== programId) return p;
    let position = p.position;
    if (p.parent_section_id === current.parent_section_id && position > current.position) position -= 1;
    if (p.parent_section_id === to.parentId && position >= to.position) position += 1;
    return position === p.position ? p : { ...p, position };
  });
}

/** Total seconds of the video materials whose length is known, and whether any video's length isn't. */
export function knownRuntime(items: readonly { kind: string; assetId?: string }[], assets: readonly { id: string; kind: string; duration_seconds: number | null }[]) {
  let seconds = 0, unknown = false;
  for (const item of items) {
    if (item.kind !== "explanation" && item.kind !== "answer") continue;
    const asset = assets.find(a => a.id === item.assetId);
    if (!asset || asset.kind !== "video") continue;
    if (asset.duration_seconds == null) unknown = true; else seconds += asset.duration_seconds;
  }
  return { seconds, unknown };
}
/** The authoring target: lessons over four hours of video are flagged, not blocked. */
export const LONG_LESSON_SECONDS = 4 * 60 * 60;
export function formatRuntime(seconds: number) {
  const minutes = Math.round(seconds / 60), hours = Math.floor(minutes / 60);
  return hours ? `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ""}` : `${minutes} min`;
}

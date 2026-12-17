import { describe, expect, it } from "vitest";
import type { Id } from "../convex/_generated/dataModel";
import { NoteTree } from "./treeUtils";
import {
  NEW_NOTE_NODE_ID,
  computeDropIntent,
  computeTreeLayout,
  countDescendants,
  findAncestorsOfNote,
  resolveDropAction,
} from "./treeLayout";

const makeNote = (
  id: string,
  title: string,
  overrides: Partial<NoteTree> = {},
): NoteTree => ({
  _id: id as Id<"notes">,
  _creationTime: 1000,
  owner: "user-1" as Id<"users">,
  title,
  content: "",
  childNotes: [],
  ...overrides,
});

function buildSampleTree(): NoteTree {
  const leafA1 = makeNote("a1", "Leaf A1", {
    parentNote: "a" as Id<"notes">,
  });
  const leafA2 = makeNote("a2", "Leaf A2", {
    parentNote: "a" as Id<"notes">,
  });
  const branchA = makeNote("a", "Branch A", {
    parentNote: "root" as Id<"notes">,
    childNotes: [leafA1, leafA2],
  });
  const branchB = makeNote("b", "Branch B", {
    parentNote: "root" as Id<"notes">,
  });
  const branchC = makeNote("c", "Branch C", {
    parentNote: "root" as Id<"notes">,
    role: "view",
  });
  return makeNote("root", "Root", {
    childNotes: [branchA, branchB, branchC],
  });
}

function boxesOverlap(
  a: { position: { x: number; y: number }; width: number; height: number },
  b: { position: { x: number; y: number }; width: number; height: number },
): boolean {
  return (
    a.position.x < b.position.x + b.width &&
    a.position.x + a.width > b.position.x &&
    a.position.y < b.position.y + b.height &&
    a.position.y + a.height > b.position.y
  );
}

describe("treeLayout", () => {
  it("computes non-overlapping TB layout with variable dimensions and preserves sibling order", () => {
    const tree = buildSampleTree();
    const dimensions = new Map([
      ["root", { width: 220, height: 70 }],
      ["a", { width: 240, height: 90 }],
      ["b", { width: 150, height: 60 }],
      ["c", { width: 180, height: 80 }],
      ["a1", { width: 200, height: 65 }],
      ["a2", { width: 160, height: 75 }],
    ]);

    const { layoutNodes, layoutEdges } = computeTreeLayout({
      tree,
      orientation: "TB",
      dimensions,
      collapsedIds: new Set(),
      editingParentId: null,
      highlightedPath: null,
    });

    expect(layoutNodes).toHaveLength(6);
    expect(layoutEdges).toHaveLength(5);

    for (let i = 0; i < layoutNodes.length; i++) {
      for (let j = i + 1; j < layoutNodes.length; j++) {
        expect(boxesOverlap(layoutNodes[i], layoutNodes[j])).toBe(false);
      }
    }

    const nodeA = layoutNodes.find(n => n.id === "a")!;
    const nodeB = layoutNodes.find(n => n.id === "b")!;
    const nodeC = layoutNodes.find(n => n.id === "c")!;
    const nodeRoot = layoutNodes.find(n => n.id === "root")!;

    expect(nodeA.position.x).toBeLessThan(nodeB.position.x);
    expect(nodeB.position.x).toBeLessThan(nodeC.position.x);
    expect(nodeA.position.y).toBeGreaterThan(
      nodeRoot.position.y + nodeRoot.height,
    );
  });

  it("computes non-overlapping LR layout and preserves vertical sibling order", () => {
    const tree = buildSampleTree();
    const dimensions = new Map([
      ["root", { width: 200, height: 64 }],
      ["a", { width: 220, height: 88 }],
      ["b", { width: 160, height: 60 }],
      ["c", { width: 190, height: 72 }],
    ]);

    const { layoutNodes } = computeTreeLayout({
      tree,
      orientation: "LR",
      dimensions,
      collapsedIds: new Set(),
      editingParentId: null,
      highlightedPath: null,
    });

    for (let i = 0; i < layoutNodes.length; i++) {
      for (let j = i + 1; j < layoutNodes.length; j++) {
        expect(boxesOverlap(layoutNodes[i], layoutNodes[j])).toBe(false);
      }
    }

    const nodeRoot = layoutNodes.find(n => n.id === "root")!;
    const nodeA = layoutNodes.find(n => n.id === "a")!;
    const nodeB = layoutNodes.find(n => n.id === "b")!;
    const nodeC = layoutNodes.find(n => n.id === "c")!;

    expect(nodeA.position.x).toBeGreaterThan(
      nodeRoot.position.x + nodeRoot.width,
    );
    expect(nodeA.position.y).toBeLessThan(nodeB.position.y);
    expect(nodeB.position.y).toBeLessThan(nodeC.position.y);
  });

  it("hides descendants when collapsed and reports hiddenDescendantsCount", () => {
    const tree = buildSampleTree();
    expect(countDescendants(tree)).toBe(5);

    const { layoutNodes, layoutEdges } = computeTreeLayout({
      tree,
      orientation: "TB",
      dimensions: new Map(),
      collapsedIds: new Set(["a"]),
      editingParentId: null,
      highlightedPath: null,
    });

    expect(layoutNodes.map(n => n.id)).toEqual(["root", "a", "b", "c"]);
    expect(layoutEdges).toHaveLength(3);

    const nodeA = layoutNodes.find(n => n.id === "a")!;
    expect(nodeA.isCollapsed).toBe(true);
    expect(nodeA.hasChildren).toBe(true);
    expect(nodeA.hiddenDescendantsCount).toBe(2);
  });

  it("adds virtual NEW_NOTE_NODE_ID and expands collapsed parent when editingParentId is set", () => {
    const tree = buildSampleTree();

    const { layoutNodes, layoutEdges } = computeTreeLayout({
      tree,
      orientation: "TB",
      dimensions: new Map(),
      collapsedIds: new Set(["a"]),
      editingParentId: "a" as Id<"notes">,
      highlightedPath: null,
    });

    const newNoteNode = layoutNodes.find(n => n.id === NEW_NOTE_NODE_ID);
    expect(newNoteNode).toBeDefined();
    expect(newNoteNode?.type).toBe("newNote");
    expect(newNoteNode?.parentId).toBe("a");
    expect(layoutNodes.some(n => n.id === "a1")).toBe(true);
    expect(
      layoutEdges.some(e => e.source === "a" && e.target === NEW_NOTE_NODE_ID),
    ).toBe(true);
  });

  it("marks edges along highlightedPath and finds ancestors of a note", () => {
    const tree = buildSampleTree();
    expect(findAncestorsOfNote(tree, "a2")).toEqual(["root", "a"]);
    expect(findAncestorsOfNote(tree, "root")).toEqual([]);
    expect(findAncestorsOfNote(tree, "missing")).toEqual([]);

    const { layoutEdges } = computeTreeLayout({
      tree,
      orientation: "TB",
      dimensions: new Map(),
      collapsedIds: new Set(),
      editingParentId: null,
      highlightedPath: ["root", "a", "a2"],
      highlightColor: "#ff00aa",
    });

    const highlighted = layoutEdges.filter(e => e.isHighlighted);
    expect(highlighted.map(e => e.id)).toEqual(["root->a", "a->a2"]);
    expect(highlighted.every(e => e.highlightColor === "#ff00aa")).toBe(true);
  });

  describe("computeDropIntent", () => {
    const tree = buildSampleTree();
    const { layoutNodes } = computeTreeLayout({
      tree,
      orientation: "TB",
      dimensions: new Map(),
      collapsedIds: new Set(),
      editingParentId: null,
      highlightedPath: null,
    });

    const candidateNodes = layoutNodes.map(n => ({
      id: n.id,
      position: n.position,
      width: n.width,
      height: n.height,
      parentId: n.parentId,
    }));

    it("detects before, after, and child in TB orientation", () => {
      const nodeB = candidateNodes.find(n => n.id === "b")!;

      expect(
        computeDropIntent({
          pointer: {
            x: nodeB.position.x + nodeB.width * 0.1,
            y: nodeB.position.y + nodeB.height / 2,
          },
          draggedId: "a" as Id<"notes">,
          tree,
          nodes: candidateNodes,
          orientation: "TB",
        }),
      ).toEqual({ noteId: "b", position: "before" });

      expect(
        computeDropIntent({
          pointer: {
            x: nodeB.position.x + nodeB.width * 0.9,
            y: nodeB.position.y + nodeB.height / 2,
          },
          draggedId: "a" as Id<"notes">,
          tree,
          nodes: candidateNodes,
          orientation: "TB",
        }),
      ).toEqual({ noteId: "b", position: "after" });

      expect(
        computeDropIntent({
          pointer: {
            x: nodeB.position.x + nodeB.width * 0.5,
            y: nodeB.position.y + nodeB.height / 2,
          },
          draggedId: "a" as Id<"notes">,
          tree,
          nodes: candidateNodes,
          orientation: "TB",
        }),
      ).toEqual({ noteId: "b", position: "child" });
    });

    it("detects before, after, and child in LR orientation", () => {
      const { layoutNodes: lrNodes } = computeTreeLayout({
        tree,
        orientation: "LR",
        dimensions: new Map(),
        collapsedIds: new Set(),
        editingParentId: null,
        highlightedPath: null,
      });
      const lrCandidates = lrNodes.map(n => ({
        id: n.id,
        position: n.position,
        width: n.width,
        height: n.height,
        parentId: n.parentId,
      }));
      const nodeB = lrCandidates.find(n => n.id === "b")!;

      expect(
        computeDropIntent({
          pointer: {
            x: nodeB.position.x + nodeB.width / 2,
            y: nodeB.position.y + nodeB.height * 0.1,
          },
          draggedId: "a" as Id<"notes">,
          tree,
          nodes: lrCandidates,
          orientation: "LR",
        }),
      ).toEqual({ noteId: "b", position: "before" });

      expect(
        computeDropIntent({
          pointer: {
            x: nodeB.position.x + nodeB.width / 2,
            y: nodeB.position.y + nodeB.height * 0.9,
          },
          draggedId: "a" as Id<"notes">,
          tree,
          nodes: lrCandidates,
          orientation: "LR",
        }),
      ).toEqual({ noteId: "b", position: "after" });

      expect(
        computeDropIntent({
          pointer: {
            x: nodeB.position.x + nodeB.width / 2,
            y: nodeB.position.y + nodeB.height * 0.5,
          },
          draggedId: "a" as Id<"notes">,
          tree,
          nodes: lrCandidates,
          orientation: "LR",
        }),
      ).toEqual({ noteId: "b", position: "child" });
    });

    it("enforces root, self, descendant, and view-role guards", () => {
      const nodeB = candidateNodes.find(n => n.id === "b")!;
      const nodeA = candidateNodes.find(n => n.id === "a")!;
      const nodeA1 = candidateNodes.find(n => n.id === "a1")!;
      const nodeC = candidateNodes.find(n => n.id === "c")!;
      const nodeRoot = candidateNodes.find(n => n.id === "root")!;

      // Cannot drag root
      expect(
        computeDropIntent({
          pointer: {
            x: nodeB.position.x + nodeB.width / 2,
            y: nodeB.position.y + nodeB.height / 2,
          },
          draggedId: "root" as Id<"notes">,
          tree,
          nodes: candidateNodes,
          orientation: "TB",
        }),
      ).toBeNull();

      // Cannot drop on self
      expect(
        computeDropIntent({
          pointer: {
            x: nodeA.position.x + nodeA.width / 2,
            y: nodeA.position.y + nodeA.height / 2,
          },
          draggedId: "a" as Id<"notes">,
          tree,
          nodes: candidateNodes,
          orientation: "TB",
        }),
      ).toBeNull();

      // Cannot drop on descendant
      expect(
        computeDropIntent({
          pointer: {
            x: nodeA1.position.x + nodeA1.width / 2,
            y: nodeA1.position.y + nodeA1.height / 2,
          },
          draggedId: "a" as Id<"notes">,
          tree,
          nodes: candidateNodes,
          orientation: "TB",
        }),
      ).toBeNull();

      // Cannot drop as child of view-only node
      expect(
        computeDropIntent({
          pointer: {
            x: nodeC.position.x + nodeC.width / 2,
            y: nodeC.position.y + nodeC.height / 2,
          },
          draggedId: "b" as Id<"notes">,
          tree,
          nodes: candidateNodes,
          orientation: "TB",
        }),
      ).toBeNull();

      // Cannot drop before/after root (no parent)
      expect(
        computeDropIntent({
          pointer: {
            x: nodeRoot.position.x + nodeRoot.width * 0.1,
            y: nodeRoot.position.y + nodeRoot.height / 2,
          },
          draggedId: "b" as Id<"notes">,
          tree,
          nodes: candidateNodes,
          orientation: "TB",
        }),
      ).toBeNull();
    });
  });

  describe("resolveDropAction", () => {
    const tree = buildSampleTree();

    it("resolves dropping as child of another node", () => {
      expect(
        resolveDropAction({
          tree,
          draggedId: "a1" as Id<"notes">,
          oldParentId: "a" as Id<"notes">,
          indicator: { noteId: "b" as Id<"notes">, position: "child" },
        }),
      ).toEqual({
        type: "move",
        noteId: "a1",
        fromParentId: "a",
        toParentId: "b",
        index: 0,
      });
    });

    it("resolves moving before/after a sibling in another parent", () => {
      expect(
        resolveDropAction({
          tree,
          draggedId: "b" as Id<"notes">,
          oldParentId: "root" as Id<"notes">,
          indicator: { noteId: "a2" as Id<"notes">, position: "before" },
        }),
      ).toEqual({
        type: "move",
        noteId: "b",
        fromParentId: "root",
        toParentId: "a",
        index: 1,
      });

      expect(
        resolveDropAction({
          tree,
          draggedId: "b" as Id<"notes">,
          oldParentId: "root" as Id<"notes">,
          indicator: { noteId: "a1" as Id<"notes">, position: "after" },
        }),
      ).toEqual({
        type: "move",
        noteId: "b",
        fromParentId: "root",
        toParentId: "a",
        index: 1,
      });
    });

    it("resolves reordering forward and backward under the same parent", () => {
      expect(
        resolveDropAction({
          tree,
          draggedId: "a" as Id<"notes">,
          oldParentId: "root" as Id<"notes">,
          indicator: { noteId: "c" as Id<"notes">, position: "after" },
        }),
      ).toEqual({
        type: "reorder",
        parentId: "root",
        orderedChildIds: ["b", "c", "a"],
      });

      expect(
        resolveDropAction({
          tree,
          draggedId: "c" as Id<"notes">,
          oldParentId: "root" as Id<"notes">,
          indicator: { noteId: "a" as Id<"notes">, position: "before" },
        }),
      ).toEqual({
        type: "reorder",
        parentId: "root",
        orderedChildIds: ["c", "a", "b"],
      });
    });

    it("returns null for no-op same-position drops and invalid guards", () => {
      // Already immediately before b
      expect(
        resolveDropAction({
          tree,
          draggedId: "a" as Id<"notes">,
          oldParentId: "root" as Id<"notes">,
          indicator: { noteId: "b" as Id<"notes">, position: "before" },
        }),
      ).toBeNull();

      // Root cannot be moved
      expect(
        resolveDropAction({
          tree,
          draggedId: "root" as Id<"notes">,
          oldParentId: "root" as Id<"notes">,
          indicator: { noteId: "b" as Id<"notes">, position: "child" },
        }),
      ).toBeNull();

      // Cannot drop into descendant or view-only target
      expect(
        resolveDropAction({
          tree,
          draggedId: "a" as Id<"notes">,
          oldParentId: "root" as Id<"notes">,
          indicator: { noteId: "a1" as Id<"notes">, position: "child" },
        }),
      ).toBeNull();

      expect(
        resolveDropAction({
          tree,
          draggedId: "b" as Id<"notes">,
          oldParentId: "root" as Id<"notes">,
          indicator: { noteId: "c" as Id<"notes">, position: "child" },
        }),
      ).toBeNull();
    });
  });
});

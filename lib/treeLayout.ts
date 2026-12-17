import { flextree } from "d3-flextree";
import { Id } from "@/convex/_generated/dataModel";
import {
  NoteTree,
  findNoteInTree,
  findPathToNote,
  isNodeInSubtree,
} from "./treeUtils";

export type TreeOrientation = "TB" | "LR";
export type DropPosition = "before" | "after" | "child";

export interface DropIndicator {
  noteId: Id<"notes">;
  position: DropPosition;
}

export interface NodeDimensions {
  width: number;
  height: number;
}

export const NEW_NOTE_NODE_ID = "__new-note__";

export const TREE_MIN_ZOOM = 0.15;
export const TREE_MAX_ZOOM = 2;

export const DEFAULT_NODE_WIDTH = 180;
export const DEFAULT_NODE_HEIGHT = 60;
export const NEW_NODE_WIDTH = 180;
export const NEW_NODE_HEIGHT = 56;

export const VERTICAL_GAP = 64;
export const HORIZONTAL_GAP = 72;

const SIBLING_GAP_TB = 32;
const COUSIN_GAP_TB = 56;
const SIBLING_GAP_LR = 24;
const COUSIN_GAP_LR = 44;
const SIBLING_HIT_PADDING = 24;

interface LayoutItem {
  id: string;
  isNewNote: boolean;
  note?: NoteTree;
  parentId: Id<"notes"> | null;
  isRoot: boolean;
  isCollapsed: boolean;
  hiddenDescendantsCount: number;
  hasChildren: boolean;
  children: LayoutItem[];
}

export interface LayoutNode {
  id: string;
  type: "note" | "newNote";
  position: { x: number; y: number };
  width: number;
  height: number;
  note?: NoteTree;
  parentId: Id<"notes"> | null;
  isRoot: boolean;
  isCollapsed: boolean;
  hiddenDescendantsCount: number;
  hasChildren: boolean;
}

export interface LayoutEdge {
  id: string;
  source: string;
  target: string;
  isHighlighted: boolean;
  highlightColor?: string;
}

export interface ComputeTreeLayoutParams {
  tree: NoteTree;
  orientation: TreeOrientation;
  dimensions: ReadonlyMap<string, NodeDimensions>;
  collapsedIds: ReadonlySet<string>;
  editingParentId: Id<"notes"> | null;
  highlightedPath: string[] | null;
  highlightColor?: string;
}

export interface DropCandidateNode {
  id: string;
  position: { x: number; y: number };
  width: number;
  height: number;
  parentId?: Id<"notes"> | null;
}

export interface ComputeDropIntentParams {
  pointer: { x: number; y: number };
  draggedId: Id<"notes">;
  tree: NoteTree;
  nodes: readonly DropCandidateNode[];
  orientation: TreeOrientation;
}

/**
 * Counts all valid descendants below a note (excluding the note itself).
 */
export function countDescendants(note: NoteTree): number {
  if (!note.childNotes?.length) return 0;
  let total = 0;
  for (const child of note.childNotes) {
    if (!child || !child._id || !child.title) continue;
    total += 1 + countDescendants(child);
  }
  return total;
}

/**
 * Returns the ordered list of ancestor IDs strictly above `targetId`, or [] if not found.
 */
export function findAncestorsOfNote(
  root: NoteTree,
  targetId: string,
): string[] {
  const path = findPathToNote(root, targetId);
  if (!path || path.length <= 1) return [];
  return path.slice(0, -1);
}

function getItemDimensions(
  item: LayoutItem,
  dimensions: ReadonlyMap<string, NodeDimensions>,
): NodeDimensions {
  const measured = dimensions.get(item.id);
  if (measured && measured.width > 0 && measured.height > 0) {
    return measured;
  }
  if (item.isNewNote) {
    return { width: NEW_NODE_WIDTH, height: NEW_NODE_HEIGHT };
  }
  return { width: DEFAULT_NODE_WIDTH, height: DEFAULT_NODE_HEIGHT };
}

function buildLayoutItem(
  note: NoteTree,
  parentId: Id<"notes"> | null,
  isRoot: boolean,
  collapsedIds: ReadonlySet<string>,
  editingParentId: Id<"notes"> | null,
): LayoutItem {
  const validChildren = (note.childNotes ?? []).filter((c): c is NoteTree =>
    Boolean(c && c._id && c.title),
  );
  const hasChildren = validChildren.length > 0;
  const isEditingThisParent = editingParentId === note._id;
  const isCollapsed =
    hasChildren && collapsedIds.has(note._id) && !isEditingThisParent;

  const children: LayoutItem[] = [];
  if (!isCollapsed) {
    for (const child of validChildren) {
      children.push(
        buildLayoutItem(child, note._id, false, collapsedIds, editingParentId),
      );
    }
    if (isEditingThisParent) {
      children.push({
        id: NEW_NOTE_NODE_ID,
        isNewNote: true,
        parentId: note._id,
        isRoot: false,
        isCollapsed: false,
        hiddenDescendantsCount: 0,
        hasChildren: false,
        children: [],
      });
    }
  }

  return {
    id: note._id,
    isNewNote: false,
    note,
    parentId,
    isRoot,
    isCollapsed,
    hiddenDescendantsCount: isCollapsed ? countDescendants(note) : 0,
    hasChildren,
    children,
  };
}

/**
 * Computes deterministic node positions and edges for the note tree using d3-flextree.
 */
export function computeTreeLayout({
  tree,
  orientation,
  dimensions,
  collapsedIds,
  editingParentId,
  highlightedPath,
  highlightColor,
}: ComputeTreeLayoutParams): {
  layoutNodes: LayoutNode[];
  layoutEdges: LayoutEdge[];
} {
  const rootItem = buildLayoutItem(
    tree,
    null,
    true,
    collapsedIds,
    editingParentId,
  );

  const layout = flextree<LayoutItem>({
    children: d => d.children,
    nodeSize: node => {
      const dims = getItemDimensions(node.data, dimensions);
      if (orientation === "TB") {
        return [dims.width, dims.height + VERTICAL_GAP];
      }
      return [dims.height, dims.width + HORIZONTAL_GAP];
    },
    spacing: (a, b) => {
      if (orientation === "TB") {
        return a.parent === b.parent ? SIBLING_GAP_TB : COUSIN_GAP_TB;
      }
      return a.parent === b.parent ? SIBLING_GAP_LR : COUSIN_GAP_LR;
    },
  });

  const hierarchyRoot = layout.hierarchy(rootItem, d => d.children);
  const laidOut = layout(hierarchyRoot);

  const highlightedEdgeIds = new Set<string>();
  if (highlightedPath && highlightedPath.length >= 2) {
    for (let i = 0; i < highlightedPath.length - 1; i++) {
      highlightedEdgeIds.add(
        `${highlightedPath[i]}->${highlightedPath[i + 1]}`,
      );
    }
  }

  const layoutNodes: LayoutNode[] = [];
  const layoutEdges: LayoutEdge[] = [];

  for (const node of laidOut.descendants()) {
    const item = node.data;
    const dims = getItemDimensions(item, dimensions);
    const position =
      orientation === "TB"
        ? { x: node.x - dims.width / 2, y: node.y }
        : { x: node.y, y: node.x - dims.height / 2 };

    layoutNodes.push({
      id: item.id,
      type: item.isNewNote ? "newNote" : "note",
      position,
      width: dims.width,
      height: dims.height,
      note: item.note,
      parentId: item.parentId,
      isRoot: item.isRoot,
      isCollapsed: item.isCollapsed,
      hiddenDescendantsCount: item.hiddenDescendantsCount,
      hasChildren: item.hasChildren,
    });

    if (node.parent) {
      const edgeId = `${node.parent.data.id}->${item.id}`;
      const isHighlighted = highlightedEdgeIds.has(edgeId);
      layoutEdges.push({
        id: edgeId,
        source: node.parent.data.id,
        target: item.id,
        isHighlighted,
        highlightColor: isHighlighted ? highlightColor : undefined,
      });
    }
  }

  return { layoutNodes, layoutEdges };
}

/**
 * Determines the drop intent ("before", "after", or "child") in flow coordinates
 * while enforcing cycle, root, and permission safeguards.
 */
export function computeDropIntent({
  pointer,
  draggedId,
  tree,
  nodes,
  orientation,
}: ComputeDropIntentParams): DropIndicator | null {
  if (!draggedId || draggedId === tree._id) return null;

  const draggedNode = findNoteInTree(tree, draggedId);
  if (!draggedNode) return null;

  let bestCandidate: DropCandidateNode | null = null;
  let bestInsideCore = false;
  let bestDistSq = Infinity;

  for (const candidate of nodes) {
    if (candidate.id === NEW_NOTE_NODE_ID) continue;
    const candidateId = candidate.id as Id<"notes">;
    if (candidateId === draggedId) continue;
    if (isNodeInSubtree(draggedNode, candidateId)) continue;

    const padX = orientation === "TB" ? SIBLING_HIT_PADDING : 0;
    const padY = orientation === "LR" ? SIBLING_HIT_PADDING : 0;

    const left = candidate.position.x;
    const top = candidate.position.y;
    const right = left + candidate.width;
    const bottom = top + candidate.height;

    const inPadded =
      pointer.x >= left - padX &&
      pointer.x <= right + padX &&
      pointer.y >= top - padY &&
      pointer.y <= bottom + padY;

    if (!inPadded) continue;

    const inCore =
      pointer.x >= left &&
      pointer.x <= right &&
      pointer.y >= top &&
      pointer.y <= bottom;

    const cx = left + candidate.width / 2;
    const cy = top + candidate.height / 2;
    const dx = pointer.x - cx;
    const dy = pointer.y - cy;
    const distSq = dx * dx + dy * dy;

    if (
      (inCore && !bestInsideCore) ||
      (inCore === bestInsideCore && distSq < bestDistSq)
    ) {
      bestCandidate = candidate;
      bestInsideCore = inCore;
      bestDistSq = distSq;
    }
  }

  if (!bestCandidate) return null;

  const targetId = bestCandidate.id as Id<"notes">;
  const targetNote = findNoteInTree(tree, targetId);
  if (!targetNote) return null;

  let position: DropPosition = "child";
  if (orientation === "TB") {
    const relX =
      bestCandidate.width > 0
        ? (pointer.x - bestCandidate.position.x) / bestCandidate.width
        : 0.5;
    if (relX < 0.2) {
      position = "before";
    } else if (relX > 0.8) {
      position = "after";
    }
  } else {
    const relY =
      bestCandidate.height > 0
        ? (pointer.y - bestCandidate.position.y) / bestCandidate.height
        : 0.5;
    if (relY < 0.2) {
      position = "before";
    } else if (relY > 0.8) {
      position = "after";
    }
  }

  if (position === "before" || position === "after") {
    const parentId = bestCandidate.parentId ?? targetNote.parentNote;
    if (!parentId) return null;
    if (parentId === draggedId || isNodeInSubtree(draggedNode, parentId)) {
      return null;
    }
    const parentNote = findNoteInTree(tree, parentId);
    if (!parentNote || parentNote.role === "view") {
      return null;
    }
    return { noteId: targetId, position };
  }

  if (targetNote.role === "view") {
    return null;
  }

  return { noteId: targetId, position: "child" };
}

export type TreeDropAction =
  | {
      type: "move";
      noteId: Id<"notes">;
      fromParentId: Id<"notes">;
      toParentId: Id<"notes">;
      index: number;
    }
  | {
      type: "reorder";
      parentId: Id<"notes">;
      orderedChildIds: Id<"notes">[];
    }
  | null;

export interface ResolveDropActionParams {
  tree: NoteTree;
  draggedId: Id<"notes">;
  oldParentId: Id<"notes"> | null | undefined;
  indicator: DropIndicator | null;
  targetParentId?: Id<"notes"> | null;
}

/**
 * Resolves a drop indicator into a validated move or sibling-reorder action.
 */
export function resolveDropAction({
  tree,
  draggedId,
  oldParentId,
  indicator,
  targetParentId,
}: ResolveDropActionParams): TreeDropAction {
  if (!indicator || !draggedId || draggedId === tree._id || !oldParentId) {
    return null;
  }

  const draggedTreeNote = findNoteInTree(tree, draggedId);
  const targetNote = findNoteInTree(tree, indicator.noteId);
  if (!draggedTreeNote || !targetNote) return null;

  if (indicator.position === "child") {
    if (targetNote.role === "view") return null;
    const newParentId = indicator.noteId;
    if (draggedId === newParentId) return null;
    if (isNodeInSubtree(draggedTreeNote, newParentId)) return null;
    if (oldParentId === newParentId) return null;

    return {
      type: "move",
      noteId: draggedId,
      fromParentId: oldParentId,
      toParentId: newParentId,
      index: targetNote.childNotes?.length ?? 0,
    };
  }

  const newParentId = targetParentId ?? targetNote.parentNote;
  if (!newParentId) return null;
  if (draggedId === newParentId || draggedId === indicator.noteId) return null;
  if (isNodeInSubtree(draggedTreeNote, newParentId)) return null;
  if (isNodeInSubtree(draggedTreeNote, indicator.noteId)) return null;

  const parentNote = findNoteInTree(tree, newParentId);
  if (!parentNote || !parentNote.childNotes || parentNote.role === "view") {
    return null;
  }

  const childIds = parentNote.childNotes.map(c => c._id);
  const targetIndex = childIds.indexOf(indicator.noteId);
  if (targetIndex === -1) return null;

  const newIndex =
    indicator.position === "after" ? targetIndex + 1 : targetIndex;

  if (oldParentId !== newParentId) {
    return {
      type: "move",
      noteId: draggedId,
      fromParentId: oldParentId,
      toParentId: newParentId,
      index: newIndex,
    };
  }

  const initialIndex = childIds.indexOf(draggedId);
  if (initialIndex === -1 || initialIndex === newIndex) return null;

  const updatedIds = [...childIds];
  const [movedId] = updatedIds.splice(initialIndex, 1);
  const adjustedNewIndex = initialIndex < newIndex ? newIndex - 1 : newIndex;
  if (adjustedNewIndex === initialIndex) return null;

  updatedIds.splice(adjustedNewIndex, 0, movedId);
  return {
    type: "reorder",
    parentId: newParentId,
    orderedChildIds: updatedIds,
  };
}

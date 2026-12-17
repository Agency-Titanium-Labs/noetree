import { useCallback, useEffect, useRef, useState } from "react";
import { useReactFlow, type Edge, type OnNodeDrag } from "@xyflow/react";
import { Id } from "@/convex/_generated/dataModel";
import { NoteTree } from "@/lib/treeUtils";
import {
  DEFAULT_NODE_HEIGHT,
  DEFAULT_NODE_WIDTH,
  type DropIndicator,
  type TreeOrientation,
  computeDropIntent,
  resolveDropAction,
} from "@/lib/treeLayout";
import { type TreeFlowNode } from "@/components/tree/TreeFlowNodes";

function getPointerClientCoords(
  event: React.MouseEvent | MouseEvent | TouchEvent,
): { x: number; y: number } | null {
  if ("touches" in event) {
    const touch = event.touches[0] ?? event.changedTouches[0];
    if (!touch) return null;
    return { x: touch.clientX, y: touch.clientY };
  }
  if ("clientX" in event && "clientY" in event) {
    return { x: event.clientX, y: event.clientY };
  }
  return null;
}

interface UseTreeDragDropParams {
  tree: NoteTree | null;
  orientation: TreeOrientation;
  onMoveNote: (
    noteId: Id<"notes">,
    fromParentId: Id<"notes">,
    toParentId: Id<"notes">,
    index?: number,
  ) => void;
  onUpdateChildNotesOrder: (
    parentId: Id<"notes">,
    orderedChildIds: Id<"notes">[],
  ) => void;
  onDragStartResetMenus: () => void;
}

/**
 * Coordinates React Flow node dragging with tree reparenting and sibling reordering.
 */
export function useTreeDragDrop({
  tree,
  orientation,
  onMoveNote,
  onUpdateChildNotesOrder,
  onDragStartResetMenus,
}: UseTreeDragDropParams) {
  const { screenToFlowPosition, getNodes } = useReactFlow<TreeFlowNode, Edge>();

  const [draggedNodeId, setDraggedNodeId] = useState<Id<"notes"> | null>(null);
  const [isDraggingActive, setIsDraggingActive] = useState(false);
  const [dropIndicator, setDropIndicator] = useState<DropIndicator | null>(
    null,
  );
  const dropIndicatorRef = useRef<DropIndicator | null>(null);
  const [layoutVersion, setLayoutVersion] = useState(0);

  // Prevent native context menu while dragging (mobile long-press)
  useEffect(() => {
    if (!isDraggingActive) return;
    const handleContextMenu = (e: MouseEvent | TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("contextmenu", handleContextMenu, {
      capture: true,
    });
    return () => {
      window.removeEventListener("contextmenu", handleContextMenu, {
        capture: true,
      });
    };
  }, [isDraggingActive]);

  const onNodeDragStart: OnNodeDrag<TreeFlowNode> = useCallback(
    (_event, node) => {
      if (node.type !== "note" || !tree || node.id === tree._id) return;
      onDragStartResetMenus();
      dropIndicatorRef.current = null;
      setDropIndicator(null);
      setDraggedNodeId(node.id as Id<"notes">);
      setIsDraggingActive(true);
    },
    [tree, onDragStartResetMenus],
  );

  const onNodeDrag: OnNodeDrag<TreeFlowNode> = useCallback(
    (event, node) => {
      if (node.type !== "note" || !tree) return;
      const client = getPointerClientCoords(
        event as unknown as React.MouseEvent | MouseEvent | TouchEvent,
      );
      if (!client) return;

      const flowPointer = screenToFlowPosition(client);
      const candidates = getNodes().map(n => ({
        id: n.id,
        position: n.position,
        width: n.measured?.width ?? n.initialWidth ?? DEFAULT_NODE_WIDTH,
        height: n.measured?.height ?? n.initialHeight ?? DEFAULT_NODE_HEIGHT,
        parentId: n.data.parentId,
      }));

      const nextIndicator = computeDropIntent({
        pointer: flowPointer,
        draggedId: node.id as Id<"notes">,
        tree,
        nodes: candidates,
        orientation,
      });

      dropIndicatorRef.current = nextIndicator;
      setDropIndicator(prev => {
        if (
          prev?.noteId === nextIndicator?.noteId &&
          prev?.position === nextIndicator?.position
        ) {
          return prev;
        }
        return nextIndicator;
      });
    },
    [tree, orientation, screenToFlowPosition, getNodes],
  );

  const onNodeDragStop: OnNodeDrag<TreeFlowNode> = useCallback(
    (_event, node) => {
      const indicator = dropIndicatorRef.current;
      dropIndicatorRef.current = null;
      setDropIndicator(null);
      setDraggedNodeId(null);
      setIsDraggingActive(false);
      setLayoutVersion(v => v + 1);

      if (!indicator || !tree || node.type !== "note") return;

      const targetParentId = getNodes().find(n => n.id === indicator.noteId)
        ?.data.parentId;
      const action = resolveDropAction({
        tree,
        draggedId: node.id as Id<"notes">,
        oldParentId: node.data.parentId,
        indicator,
        targetParentId,
      });

      if (!action) return;
      if (action.type === "move") {
        onMoveNote(
          action.noteId,
          action.fromParentId,
          action.toParentId,
          action.index,
        );
      } else {
        onUpdateChildNotesOrder(action.parentId, action.orderedChildIds);
      }
    },
    [tree, getNodes, onMoveNote, onUpdateChildNotesOrder],
  );

  return {
    draggedNodeId,
    isDraggingActive,
    dropIndicator,
    layoutVersion,
    onNodeDragStart,
    onNodeDrag,
    onNodeDragStop,
  };
}

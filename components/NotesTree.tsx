"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  MiniMap,
  Position,
  useReactFlow,
  useNodesInitialized,
  type Edge,
  type OnNodesChange,
  type OnMoveEnd,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useTheme } from "next-themes";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Skeleton } from "./ui/skeleton";
import CollaboratorsPile from "./CollaboratorsPile";
import {
  TreeFlowContext,
  type TreeFlowContextValue,
  type TreeFlowNode,
  treeNodeTypes,
} from "./tree/TreeFlowNodes";
import { TreeControls } from "./tree/TreeControls";
import { useTreeContext } from "@/providers/TreeProvider";
import { useEditorContext } from "@/providers/EditorProvider";
import { useHeaderConfig } from "@/providers/HeaderProvider";
import { useTreePreferences } from "@/hooks/useTreePreferences";
import { useTreeDragDrop } from "@/hooks/useTreeDragDrop";
import { canLeaveShare, useGuardNotice } from "@/lib/purchaseShareUi";
import { findPathToNote } from "@/lib/treeUtils";
import {
  DEFAULT_NODE_HEIGHT,
  DEFAULT_NODE_WIDTH,
  NEW_NOTE_NODE_ID,
  TREE_MAX_ZOOM,
  TREE_MIN_ZOOM,
  type NodeDimensions,
  computeTreeLayout,
} from "@/lib/treeLayout";
import { readStoredViewport, writeStoredViewport } from "@/lib/treeStorage";
import { cn } from "@/lib/utils";

const noopNodeClick = () => {};

const defaultEdgeOptions = {
  type: "smoothstep",
  style: {
    stroke: "var(--border)",
    strokeWidth: 1.5,
  },
};

function NotesTreeInner() {
  const t = useTranslations("NotesTree");
  const tNotes = useTranslations("Notes");
  const router = useRouter();
  const { resolvedTheme } = useTheme();
  const leaveShareMutation = useMutation(api.notes.removeShare);
  const guardNotice = useGuardNotice();

  const {
    tree,
    selectedNote,
    onAddChildNote,
    onDeleteNote,
    onUpdateChildNotesOrder,
    onMoveNote,
  } = useTreeContext();

  const { getCurrentContent, hoveredCollaborator, followedCollaborator } =
    useEditorContext();

  useHeaderConfig({
    title: tree?.title || "",
  });

  const {
    fitView,
    setViewport,
    setCenter,
    getZoom,
    getInternalNode,
    viewportInitialized,
  } = useReactFlow<TreeFlowNode, Edge>();
  const nodesInitialized = useNodesInitialized();

  const [editingNoteId, setEditingNoteId] = useState<Id<"notes"> | null>(null);
  const [noteToDelete, setNoteToDelete] = useState<Id<"notes"> | null>(null);
  const [openMenuNoteId, setOpenMenuNoteId] = useState<Id<"notes"> | null>(
    null,
  );
  const [openDropdownNoteId, setOpenDropdownNoteId] =
    useState<Id<"notes"> | null>(null);

  const {
    orientation,
    toggleOrientation,
    showMinimap,
    toggleMinimap,
    collapsedIds,
    toggleCollapse,
  } = useTreePreferences({
    tree,
    selectedNoteId: selectedNote?._id,
    followedNoteId: followedCollaborator?.activeNoteId,
    editingNoteId,
  });

  const resetMenus = useCallback(() => {
    setOpenMenuNoteId(null);
    setOpenDropdownNoteId(null);
  }, []);

  const handlePaneClick = useCallback(() => {
    resetMenus();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }, [resetMenus]);

  const {
    draggedNodeId,
    isDraggingActive,
    dropIndicator,
    layoutVersion,
    onNodeDragStart,
    onNodeDrag,
    onNodeDragStop,
  } = useTreeDragDrop({
    tree,
    orientation,
    onMoveNote,
    onUpdateChildNotesOrder,
    onDragStartResetMenus: resetMenus,
  });

  const [dimensionsMap, setDimensionsMap] = useState<
    Map<string, NodeDimensions>
  >(() => new Map());

  const highlightedPath = useMemo(() => {
    if (!tree || !hoveredCollaborator?.activeNoteId) return null;
    return findPathToNote(tree, hoveredCollaborator.activeNoteId);
  }, [tree, hoveredCollaborator?.activeNoteId]);

  const layout = useMemo(() => {
    if (!tree) return null;
    return computeTreeLayout({
      tree,
      orientation,
      dimensions: dimensionsMap,
      collapsedIds,
      editingParentId: editingNoteId,
      highlightedPath,
      highlightColor: hoveredCollaborator?.color,
    });
  }, [
    tree,
    orientation,
    dimensionsMap,
    collapsedIds,
    editingNoteId,
    highlightedPath,
    hoveredCollaborator?.color,
  ]);

  const [nodes, setNodes] = useState<TreeFlowNode[]>([]);

  useEffect(() => {
    if (!layout) {
      setNodes([]);
      return;
    }

    const sourcePosition =
      orientation === "LR" ? Position.Right : Position.Bottom;
    const targetPosition = orientation === "LR" ? Position.Left : Position.Top;

    setNodes(prevNodes => {
      const prevById = new Map(prevNodes.map(n => [n.id, n]));
      return layout.layoutNodes.map((ln): TreeFlowNode => {
        const existing = prevById.get(ln.id);
        const position =
          draggedNodeId === ln.id && existing ? existing.position : ln.position;

        if (ln.type === "newNote") {
          return {
            id: ln.id,
            type: "newNote",
            position,
            initialWidth: ln.width,
            initialHeight: ln.height,
            ...(existing?.measured ? { measured: existing.measured } : {}),
            sourcePosition,
            targetPosition,
            draggable: false,
            selectable: false,
            className: "nopan",
            style: { pointerEvents: "all" },
            data: {
              orientation,
              parentId: ln.parentId,
            },
          };
        }

        const note = ln.note!;
        const canDrag =
          !ln.isRoot &&
          (note.canEdit !== undefined ? note.canEdit : note.role !== "view");

        return {
          id: ln.id,
          type: "note",
          position,
          initialWidth: ln.width,
          initialHeight: ln.height,
          ...(existing?.measured ? { measured: existing.measured } : {}),
          sourcePosition,
          targetPosition,
          draggable: canDrag,
          selectable: false,
          ...(!canDrag ? { className: "nopan" } : {}),
          style: { pointerEvents: "all" },
          zIndex: draggedNodeId === ln.id ? 30 : 1,
          data: {
            note,
            isRoot: ln.isRoot,
            orientation,
            isTargetHighlighted: hoveredCollaborator?.activeNoteId === note._id,
            isPathHighlighted: highlightedPath?.includes(note._id) ?? false,
            highlightColor: hoveredCollaborator?.color,
            dropIndicatorPosition:
              dropIndicator?.noteId === note._id
                ? dropIndicator.position
                : null,
            hasChildren: ln.hasChildren,
            isCollapsed: ln.isCollapsed,
            hiddenDescendantsCount: ln.hiddenDescendantsCount,
            isBeingDragged: draggedNodeId === note._id,
            parentId: ln.parentId,
          },
        };
      });
    });
  }, [
    layout,
    orientation,
    hoveredCollaborator?.activeNoteId,
    hoveredCollaborator?.color,
    highlightedPath,
    dropIndicator,
    draggedNodeId,
    layoutVersion,
  ]);

  const hasNodes = nodes.length > 0;

  const edges = useMemo<Edge[]>(() => {
    if (!layout || !hasNodes) return [];
    const sourceHandle =
      orientation === "LR" ? "source-right" : "source-bottom";
    const targetHandle = orientation === "LR" ? "target-left" : "target-top";

    return layout.layoutEdges.map(le => ({
      id: le.id,
      source: le.source,
      target: le.target,
      sourceHandle,
      targetHandle,
      animated: le.isHighlighted,
      zIndex: le.isHighlighted ? 10 : 0,
      ...(le.isHighlighted && le.highlightColor
        ? {
            style: {
              stroke: le.highlightColor,
              strokeWidth: 2.5,
              filter: `drop-shadow(0 0 6px ${le.highlightColor})`,
            },
          }
        : {}),
    }));
  }, [layout, hasNodes, orientation]);

  const onNodesChange: OnNodesChange<TreeFlowNode> = useCallback(changes => {
    const dimChanges = changes.getByType("dimensions");
    if (dimChanges.length > 0) {
      setDimensionsMap(prevMap => {
        let nextMap: Map<string, NodeDimensions> | null = null;
        for (const change of dimChanges) {
          if (!change.dimensions) continue;
          const { width, height } = change.dimensions;
          if (width <= 0 || height <= 0) continue;
          const currentMap = nextMap ?? prevMap;
          const prev = currentMap.get(change.id);
          if (
            !prev ||
            Math.abs(prev.width - width) >= 1 ||
            Math.abs(prev.height - height) >= 1
          ) {
            if (!nextMap) nextMap = new Map(prevMap);
            nextMap.set(change.id, { width, height });
          }
        }
        return nextMap ?? prevMap;
      });
    }
    setNodes(nds => changes.applyTo(nds));
  }, []);

  // Initial fitView / restore per root tree once nodes are measured and committed
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const fittedTreeIdRef = useRef<string | null>(null);
  const viewportReadyForTreeIdRef = useRef<string | null>(null);
  const [readyTreeId, setReadyTreeId] = useState<string | null>(null);
  const lastCenteredSelectedRef = useRef<string | null>(null);
  const selectedNoteIdRef = useRef<Id<"notes"> | null>(null);

  useEffect(() => {
    selectedNoteIdRef.current = selectedNote?._id ?? null;
  }, [selectedNote?._id]);

  const treeId = tree?._id ?? null;
  const isViewportReady = Boolean(treeId && readyTreeId === treeId);

  useEffect(() => {
    if (!treeId || !hasNodes || !nodesInitialized || !viewportInitialized) {
      return;
    }
    if (fittedTreeIdRef.current === treeId) return;

    let cancelled = false;
    let frame2 = 0;

    const frame1 = requestAnimationFrame(() => {
      frame2 = requestAnimationFrame(() => {
        if (cancelled || fittedTreeIdRef.current === treeId) return;

        fittedTreeIdRef.current = treeId;
        lastCenteredSelectedRef.current = selectedNoteIdRef.current;

        const savedViewport = readStoredViewport(treeId);
        const action = savedViewport
          ? setViewport(savedViewport, { duration: 0 })
          : fitView({ padding: 0.25, maxZoom: 1, duration: 0 });

        void Promise.resolve(action).finally(() => {
          if (isMountedRef.current && fittedTreeIdRef.current === treeId) {
            setReadyTreeId(treeId);
            requestAnimationFrame(() => {
              if (isMountedRef.current && fittedTreeIdRef.current === treeId) {
                viewportReadyForTreeIdRef.current = treeId;
              }
            });
          }
        });
      });
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(frame1);
      if (frame2) cancelAnimationFrame(frame2);
    };
  }, [
    treeId,
    hasNodes,
    nodesInitialized,
    viewportInitialized,
    fitView,
    setViewport,
  ]);

  const centerOnNodeId = useCallback(
    (targetId: string) => {
      const internal = getInternalNode(targetId);
      if (!internal) return;
      const width =
        internal.measured.width ?? internal.initialWidth ?? DEFAULT_NODE_WIDTH;
      const height =
        internal.measured.height ??
        internal.initialHeight ??
        DEFAULT_NODE_HEIGHT;
      const cx = internal.internals.positionAbsolute.x + width / 2;
      const cy = internal.internals.positionAbsolute.y + height / 2;
      void setCenter(cx, cy, { zoom: getZoom(), duration: 300 });
    },
    [getInternalNode, setCenter, getZoom],
  );

  // Center smoothly when selection changes
  useEffect(() => {
    if (!selectedNote?._id || !tree) return;
    if (fittedTreeIdRef.current !== tree._id) return;
    if (lastCenteredSelectedRef.current === selectedNote._id) return;
    if (draggedNodeId) return;

    lastCenteredSelectedRef.current = selectedNote._id;
    const frame = requestAnimationFrame(() => {
      centerOnNodeId(selectedNote._id);
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedNote?._id, tree, draggedNodeId, centerOnNodeId]);

  // Center smoothly when following a collaborator
  useEffect(() => {
    if (!followedCollaborator?.activeNoteId) return;
    const targetId = followedCollaborator.activeNoteId;
    const frame = requestAnimationFrame(() => {
      centerOnNodeId(targetId);
    });
    return () => cancelAnimationFrame(frame);
  }, [followedCollaborator?.activeNoteId, centerOnNodeId]);

  // Center gently on NewNoteCard when it opens
  const centeredNewNoteForRef = useRef<Id<"notes"> | null>(null);
  useEffect(() => {
    if (!editingNoteId) {
      centeredNewNoteForRef.current = null;
      return;
    }
    if (centeredNewNoteForRef.current === editingNoteId) return;
    if (!layout?.layoutNodes.some(n => n.id === NEW_NOTE_NODE_ID)) return;

    centeredNewNoteForRef.current = editingNoteId;
    const frame = requestAnimationFrame(() => {
      centerOnNodeId(NEW_NOTE_NODE_ID);
    });
    return () => cancelAnimationFrame(frame);
  }, [editingNoteId, layout, centerOnNodeId]);

  // Re-fit view smoothly when user flips orientation (skip initial mount)
  const hasMountedOrientationRef = useRef(false);
  useEffect(() => {
    if (!hasMountedOrientationRef.current) {
      hasMountedOrientationRef.current = true;
      return;
    }
    let frame2 = 0;
    const frame1 = requestAnimationFrame(() => {
      frame2 = requestAnimationFrame(() => {
        void fitView({ padding: 0.25, maxZoom: 1, duration: 300 });
      });
    });
    return () => {
      cancelAnimationFrame(frame1);
      if (frame2) cancelAnimationFrame(frame2);
    };
  }, [orientation, fitView]);

  const handleMoveEnd: OnMoveEnd = useCallback(
    (_event, viewport) => {
      if (!tree || viewportReadyForTreeIdRef.current !== tree._id) return;
      writeStoredViewport(tree._id, viewport);
    },
    [tree],
  );

  const handleSaveNewNote = useCallback(
    (title: string) => {
      if (editingNoteId && title.trim()) {
        onAddChildNote(editingNoteId, title, getCurrentContent);
      }
      setEditingNoteId(null);
    },
    [editingNoteId, onAddChildNote, getCurrentContent],
  );

  const handleCancelNewNote = useCallback(() => {
    setEditingNoteId(null);
  }, []);

  const handleRecenter = useCallback(() => {
    if (selectedNote?._id) {
      centerOnNodeId(selectedNote._id);
    }
  }, [selectedNote?._id, centerOnNodeId]);

  const flowContextValue = useMemo<TreeFlowContextValue>(
    () => ({
      onAddChild: setEditingNoteId,
      onDelete: setNoteToDelete,
      onToggleCollapse: toggleCollapse,
      onSaveNewNote: handleSaveNewNote,
      onCancelNewNote: handleCancelNewNote,
      openMenuNoteId,
      setOpenMenuNoteId,
      openDropdownNoteId,
      setOpenDropdownNoteId,
      isDraggingActive,
    }),
    [
      toggleCollapse,
      handleSaveNewNote,
      handleCancelNewNote,
      openMenuNoteId,
      openDropdownNoteId,
      isDraggingActive,
    ],
  );

  const minimapNodeColor = useCallback(
    (node: TreeFlowNode) =>
      selectedNote?._id === node.id ? "var(--primary)" : "var(--muted)",
    [selectedNote?._id],
  );

  const isDark = resolvedTheme === "dark";
  const isLeavingShare =
    noteToDelete === tree?._id && !!tree && canLeaveShare(tree);

  return (
    <div className="relative w-full h-full">
      {(!tree || !isViewportReady) && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col gap-8 items-center justify-center bg-background p-4">
          <Skeleton className="w-48 h-16 rounded-lg" />
          <div className="flex gap-4">
            <Skeleton className="w-40 h-14 rounded-lg" />
            <Skeleton className="w-40 h-14 rounded-lg" />
          </div>
        </div>
      )}

      {tree && (
        <TreeFlowContext.Provider value={flowContextValue}>
          <ReactFlow<TreeFlowNode, Edge>
            className={cn(
              "transition-opacity duration-150",
              isViewportReady ? "opacity-100" : "opacity-0",
            )}
            nodes={nodes}
            edges={edges}
            nodeTypes={treeNodeTypes}
            defaultEdgeOptions={defaultEdgeOptions}
            onNodesChange={onNodesChange}
            onNodeClick={noopNodeClick}
            onPaneClick={handlePaneClick}
            onNodeDragStart={onNodeDragStart}
            onNodeDrag={onNodeDrag}
            onNodeDragStop={onNodeDragStop}
            onMoveEnd={handleMoveEnd}
            forceColorMode={isDark ? "dark" : "light"}
            nodesConnectable={false}
            nodesFocusable={false}
            edgesFocusable={false}
            elementsSelectable={false}
            selectNodesOnDrag={false}
            nodeDragThreshold={5}
            deleteKeyCode={null}
            minZoom={TREE_MIN_ZOOM}
            maxZoom={TREE_MAX_ZOOM}
            attributionPosition="bottom-center"
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
            {showMinimap && (
              <MiniMap<TreeFlowNode>
                position="bottom-right"
                pannable
                zoomable
                nodeColor={minimapNodeColor}
              />
            )}
            <TreeControls
              orientation={orientation}
              showMinimap={showMinimap}
              hasSelectedNote={Boolean(selectedNote)}
              onRecenter={handleRecenter}
              onToggleOrientation={toggleOrientation}
              onToggleMinimap={toggleMinimap}
            />
          </ReactFlow>
        </TreeFlowContext.Provider>
      )}

      <CollaboratorsPile className="absolute top-4 right-4 z-10" />

      {guardNotice.message && (
        <div
          role="alert"
          className="absolute top-4 left-1/2 z-40 -translate-x-1/2 rounded-md border border-destructive bg-background px-4 py-2 text-sm text-destructive shadow-md"
        >
          {guardNotice.message}
          <button
            type="button"
            className="ml-3 underline"
            onClick={guardNotice.clear}
          >
            ×
          </button>
        </div>
      )}

      <AlertDialog
        open={noteToDelete !== null}
        onOpenChange={open => !open && setNoteToDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {isLeavingShare
                ? tNotes("leaveConfirmTitle")
                : t("deleteConfirmTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {isLeavingShare
                ? tNotes("leaveConfirmDesc")
                : t("deleteConfirmDesc")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setNoteToDelete(null)}>
              {t("cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive hover:bg-destructive/90 text-destructive-foreground"
              onClick={async () => {
                if (noteToDelete) {
                  if (isLeavingShare && tree?.shareId) {
                    try {
                      await leaveShareMutation({ shareId: tree.shareId });
                      router.push("/notes");
                    } catch (err) {
                      if (!guardNotice.report(err)) console.error(err);
                    }
                  } else {
                    onDeleteNote(noteToDelete);
                  }
                  setNoteToDelete(null);
                }
              }}
            >
              {isLeavingShare ? tNotes("leave") : t("continue")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default function NotesTree() {
  return (
    <ReactFlowProvider>
      <NotesTreeInner />
    </ReactFlowProvider>
  );
}

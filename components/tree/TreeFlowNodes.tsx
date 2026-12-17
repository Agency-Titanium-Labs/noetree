"use client";

import React, { createContext, useContext } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { Id } from "@/convex/_generated/dataModel";
import { NoteTree } from "@/lib/treeUtils";
import { type DropPosition, type TreeOrientation } from "@/lib/treeLayout";
import { NoteCard } from "@/components/NoteCard";
import { NewNoteCard } from "@/components/NewNoteCard";

export interface TreeFlowContextValue {
  onAddChild: (noteId: Id<"notes">) => void;
  onDelete: (noteId: Id<"notes">) => void;
  onToggleCollapse: (noteId: Id<"notes">) => void;
  onSaveNewNote: (title: string) => void;
  onCancelNewNote: () => void;
  openMenuNoteId: Id<"notes"> | null;
  setOpenMenuNoteId: (id: Id<"notes"> | null) => void;
  openDropdownNoteId: Id<"notes"> | null;
  setOpenDropdownNoteId: (id: Id<"notes"> | null) => void;
  isDraggingActive: boolean;
}

export const TreeFlowContext = createContext<TreeFlowContextValue | null>(null);

function useTreeFlowContext(): TreeFlowContextValue {
  const ctx = useContext(TreeFlowContext);
  if (!ctx) {
    throw new Error("useTreeFlowContext must be used inside TreeFlowContext");
  }
  return ctx;
}

export type NoteFlowNodeData = {
  note: NoteTree;
  isRoot: boolean;
  orientation: TreeOrientation;
  isTargetHighlighted: boolean;
  isPathHighlighted: boolean;
  highlightColor?: string;
  dropIndicatorPosition: DropPosition | null;
  hasChildren: boolean;
  isCollapsed: boolean;
  hiddenDescendantsCount: number;
  isBeingDragged: boolean;
  parentId: Id<"notes"> | null;
};

export type NoteFlowNodeType = Node<NoteFlowNodeData, "note">;

export type NewNoteFlowNodeData = {
  orientation: TreeOrientation;
  parentId: Id<"notes"> | null;
};

export type NewNoteFlowNodeType = Node<NewNoteFlowNodeData, "newNote">;

export type TreeFlowNode = NoteFlowNodeType | NewNoteFlowNodeType;

const hiddenHandleStyle: React.CSSProperties = {
  opacity: 0,
  pointerEvents: "none",
  width: 4,
  height: 4,
  minWidth: 0,
  minHeight: 0,
  border: 0,
};

const NoteFlowNode = React.memo(function NoteFlowNode({
  data,
}: NodeProps<NoteFlowNodeType>) {
  const {
    onAddChild,
    onDelete,
    onToggleCollapse,
    openMenuNoteId,
    setOpenMenuNoteId,
    openDropdownNoteId,
    setOpenDropdownNoteId,
    isDraggingActive,
  } = useTreeFlowContext();

  return (
    <>
      {!data.isRoot && (
        <>
          <Handle
            id="target-top"
            type="target"
            position={Position.Top}
            isConnectable={false}
            style={hiddenHandleStyle}
          />
          <Handle
            id="target-left"
            type="target"
            position={Position.Left}
            isConnectable={false}
            style={hiddenHandleStyle}
          />
        </>
      )}
      <NoteCard
        note={data.note}
        isRoot={data.isRoot}
        orientation={data.orientation}
        isTargetHighlighted={data.isTargetHighlighted}
        isPathHighlighted={data.isPathHighlighted}
        highlightColor={data.highlightColor}
        onAddChild={() => onAddChild(data.note._id)}
        onDelete={() => onDelete(data.note._id)}
        dropIndicatorPosition={data.dropIndicatorPosition}
        hasChildren={data.hasChildren}
        isCollapsed={data.isCollapsed}
        hiddenDescendantsCount={data.hiddenDescendantsCount}
        onToggleCollapse={() => onToggleCollapse(data.note._id)}
        isBeingDragged={data.isBeingDragged}
        isDraggingActive={isDraggingActive}
        isContextMenuOpen={openMenuNoteId === data.note._id}
        onContextMenuOpenChange={open => {
          if (isDraggingActive) return;
          setOpenMenuNoteId(open ? data.note._id : null);
        }}
        isDropdownOpen={openDropdownNoteId === data.note._id}
        onDropdownOpenChange={open => {
          if (isDraggingActive) return;
          setOpenDropdownNoteId(open ? data.note._id : null);
        }}
      />
      <Handle
        id="source-bottom"
        type="source"
        position={Position.Bottom}
        isConnectable={false}
        style={hiddenHandleStyle}
      />
      <Handle
        id="source-right"
        type="source"
        position={Position.Right}
        isConnectable={false}
        style={hiddenHandleStyle}
      />
    </>
  );
});

const NewNoteFlowNode = React.memo(function NewNoteFlowNode() {
  const { onSaveNewNote, onCancelNewNote } = useTreeFlowContext();

  return (
    <>
      <Handle
        id="target-top"
        type="target"
        position={Position.Top}
        isConnectable={false}
        style={hiddenHandleStyle}
      />
      <Handle
        id="target-left"
        type="target"
        position={Position.Left}
        isConnectable={false}
        style={hiddenHandleStyle}
      />
      <NewNoteCard onSave={onSaveNewNote} onCancel={onCancelNewNote} />
    </>
  );
});

export const treeNodeTypes = {
  note: NoteFlowNode,
  newNote: NewNoteFlowNode,
};

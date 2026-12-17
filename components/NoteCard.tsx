import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  ContextMenuSeparator,
} from "./ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { cn } from "@/lib/utils";
import {
  Plus,
  Trash2,
  Copy,
  UserPlus,
  MoreVertical,
  Edit,
  LogOut,
  Users,
  Store,
  ChevronUp,
  ChevronLeft,
} from "lucide-react";
import { NoteTree, useTreeContext } from "@/providers/TreeProvider";
import { useEditorContext } from "@/providers/EditorProvider";
import ConditionChecker from "./helpers/ConditionChecker";
import { useTranslations } from "next-intl";
import { canLeaveShare } from "@/lib/purchaseShareUi";
import { type DropPosition, type TreeOrientation } from "@/lib/treeLayout";
import ShareDialog from "@/components/ShareDialog";
import ListingFormDialog from "@/components/ListingFormDialog";
import CollaboratorsPile from "@/components/CollaboratorsPile";

const DROP_INDICATOR_CLASSES: Record<
  TreeOrientation,
  Record<DropPosition, string>
> = {
  TB: {
    before: "-left-3 top-1 bottom-1 w-1",
    after: "-right-3 top-1 bottom-1 w-1",
    child: "-bottom-3 left-4 right-4 h-1",
  },
  LR: {
    before: "-top-3 left-1 right-1 h-1",
    after: "-bottom-3 left-1 right-1 h-1",
    child: "-right-3 top-3 bottom-3 w-1",
  },
};

interface NoteCardProps {
  note: NoteTree;
  isRoot: boolean;
  orientation?: TreeOrientation;
  isTargetHighlighted?: boolean;
  isPathHighlighted?: boolean;
  highlightColor?: string;
  onAddChild: () => void;
  onDelete: () => void;
  dropIndicatorPosition?: DropPosition | null;
  hasChildren?: boolean;
  isCollapsed?: boolean;
  hiddenDescendantsCount?: number;
  onToggleCollapse?: () => void;
  isBeingDragged?: boolean;
  isDraggingActive?: boolean;
  isContextMenuOpen?: boolean;
  onContextMenuOpenChange?: (open: boolean) => void;
  isDropdownOpen?: boolean;
  onDropdownOpenChange?: (open: boolean) => void;
}

export function NoteCard({
  note,
  isRoot,
  orientation = "TB",
  isTargetHighlighted,
  isPathHighlighted,
  highlightColor,
  onAddChild,
  onDelete,
  dropIndicatorPosition,
  hasChildren,
  isCollapsed,
  hiddenDescendantsCount = 0,
  onToggleCollapse,
  isBeingDragged,
  isDraggingActive,
  isContextMenuOpen: controlledContextMenuOpen,
  onContextMenuOpenChange: setControlledContextMenuOpen,
  isDropdownOpen: controlledDropdownOpen,
  onDropdownOpenChange: setControlledDropdownOpen,
}: Readonly<NoteCardProps>) {
  const t = useTranslations("NoteCard");
  const tTree = useTranslations("NotesTree");
  const { onSelectNote, onUpdateNoteTitle, onDuplicateNote, selectedNote } =
    useTreeContext();
  const { getCurrentContent, followedUserId, setFollowedUserId } =
    useEditorContext();

  const [isRenaming, setIsRenaming] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [isListingOpen, setIsListingOpen] = useState(false);
  const [internalContextMenuOpen, setInternalContextMenuOpen] = useState(false);
  const [internalDropdownOpen, setInternalDropdownOpen] = useState(false);

  const isContextMenuOpen =
    controlledContextMenuOpen ?? internalContextMenuOpen;
  const setContextMenuOpen =
    setControlledContextMenuOpen ?? setInternalContextMenuOpen;

  const isDropdownOpen = controlledDropdownOpen ?? internalDropdownOpen;
  const setDropdownOpen = setControlledDropdownOpen ?? setInternalDropdownOpen;

  const [editedTitle, setEditedTitle] = useState(note.title);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (isDraggingActive) {
      setContextMenuOpen(false);
      setDropdownOpen(false);
    }
  }, [isDraggingActive, setContextMenuOpen, setDropdownOpen]);

  const isSelected = selectedNote?._id === note._id;
  const isTemp = typeof note._id === "string" && note._id.startsWith("temp-");
  const menuActions = useMemo(() => {
    return [
      {
        id: "addChild",
        label: t("contextMenu.addChild"),
        icon: <Plus />,
        onClick: (e: React.MouseEvent) => {
          e.stopPropagation();
          onAddChild();
        },
        show: note.role !== "view",
      },
      {
        id: "rename",
        label: t("contextMenu.rename"),
        icon: <Edit />,
        onClick: (e: React.MouseEvent) => {
          e.stopPropagation();
          setIsRenaming(true);
        },
        show: note.canEdit !== undefined ? note.canEdit : note.role !== "view",
      },
      {
        id: "share",
        label: t("contextMenu.share"),
        icon: <UserPlus />,
        onClick: (e: React.MouseEvent) => {
          e.stopPropagation();
          setIsShareOpen(true);
        },
        show: note.role === "owner" || note.role === "admin",
      },
      {
        id: "listForSale",
        label: t("contextMenu.listForSale"),
        icon: <Store />,
        onClick: (e: React.MouseEvent) => {
          e.stopPropagation();
          setIsListingOpen(true);
        },
        show: note.role === "owner" && !isTemp,
      },
      {
        id: "duplicate",
        label: t("contextMenu.duplicate"),
        icon: <Copy />,
        onClick: (e: React.MouseEvent) => {
          e.stopPropagation();
          onDuplicateNote(note._id);
        },
        show:
          !isRoot &&
          (note.canEdit !== undefined ? note.canEdit : note.role !== "view"),
      },
      {
        id: "leave",
        label: t("contextMenu.leave"),
        icon: <LogOut />,
        onClick: (e: React.MouseEvent) => {
          e.stopPropagation();
          onDelete();
        },
        variant: "destructive" as const,
        show:
          isRoot &&
          canLeaveShare({
            isShared: note.isShared,
            isPurchased: note.isPurchased,
          }),
      },
      {
        id: "delete",
        label: t("contextMenu.delete"),
        icon: <Trash2 />,
        onClick: (e: React.MouseEvent) => {
          e.stopPropagation();
          onDelete();
        },
        variant: "destructive" as const,
        show:
          !isRoot &&
          (note.canEdit !== undefined ? note.canEdit : note.role !== "view"),
      },
    ].filter(action => action.show);
  }, [
    note.role,
    note.canEdit,
    note._id,
    isRoot,
    note.isShared,
    note.isPurchased,
    isTemp,
    onAddChild,
    onDuplicateNote,
    onDelete,
    t,
  ]);

  useEffect(() => {
    if (isRenaming) {
      setEditedTitle(note.title);
      setTimeout(() => {
        const el = inputRef.current;
        if (!el) return;
        el.focus();
        el.select();
        // JS fallback for browsers without field-sizing: content
        el.style.height = "auto";
        el.style.height = el.scrollHeight + "px";
      }, 0);
    }
  }, [isRenaming, note.title]);

  const handleSaveRename = () => {
    if (editedTitle.trim() !== "" && editedTitle !== note.title) {
      onUpdateNoteTitle(note._id, editedTitle);
    }
    setIsRenaming(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter") {
      e.preventDefault(); // prevent newline in textarea
      e.stopPropagation();
      handleSaveRename();
    }
    if (e.key === "Escape") {
      e.stopPropagation();
      setIsRenaming(false);
      setEditedTitle(note.title);
    }
  };

  let highlightStyle: React.CSSProperties | undefined;
  if (highlightColor && isTargetHighlighted) {
    highlightStyle = {
      borderColor: highlightColor,
      boxShadow: `0 0 0 2px ${highlightColor}, 0 0 16px ${highlightColor}88`,
    };
  } else if (highlightColor && isPathHighlighted) {
    highlightStyle = {
      borderColor: highlightColor,
      boxShadow: `0 0 0 2px ${highlightColor}`,
    };
  }

  return (
    <div
      className={cn(
        "relative group/node",
        isTemp && "opacity-60 pointer-events-none animate-pulse",
      )}
      onContextMenu={e => {
        if (isDraggingActive) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <div className="nodrag nopan">
        <CollaboratorsPile
          noteId={note._id}
          size="sm"
          maxVisible={3}
          className="absolute -top-2.5 -left-2.5 z-30 pointer-events-auto"
        />
      </div>
      <ContextMenu
        open={!isDraggingActive && isContextMenuOpen}
        onOpenChange={open => {
          if (isDraggingActive) {
            setContextMenuOpen(false);
            return;
          }
          setContextMenuOpen(open);
        }}
      >
        <ContextMenuTrigger disabled={isRenaming || isTemp || isDraggingActive}>
          <Card
            data-note-card-id={note._id}
            className={cn(
              "cursor-pointer transition-all bg-background hover:bg-accent/50 group border-border shadow-md min-w-30 max-w-60 relative overflow-hidden",
              isSelected
                ? "bg-accent/30 border-primary ring-2 ring-primary/20"
                : "",
              isTargetHighlighted && "scale-105 z-20",
              isBeingDragged && "opacity-75 ring-2 ring-primary/40 shadow-xl",
            )}
            style={highlightStyle}
            onClick={() => {
              if (isRenaming || isTemp || isDraggingActive) return;
              if (followedUserId) {
                setFollowedUserId(null);
              }
              onSelectNote(note, getCurrentContent);
            }}
            onDoubleClick={() =>
              !isTemp &&
              !isDraggingActive &&
              (note.canEdit !== undefined
                ? note.canEdit
                : note.role !== "view") &&
              setIsRenaming(true)
            }
          >
            <div className="flex flex-col items-center p-3">
              <ConditionChecker condition={isRenaming}>
                <textarea
                  ref={inputRef}
                  value={editedTitle}
                  rows={1}
                  onChange={e => {
                    setEditedTitle(e.target.value);
                    // auto-resize fallback
                    e.target.style.height = "auto";
                    e.target.style.height = e.target.scrollHeight + "px";
                  }}
                  onKeyDown={handleKeyDown}
                  onBlur={handleSaveRename}
                  onClick={e => e.stopPropagation()}
                  className="nodrag nopan nowheel w-full resize-none overflow-hidden bg-transparent text-sm font-semibold text-center border-none outline-none p-0 focus:ring-0 focus:outline-none leading-initial"
                  style={{ fieldSizing: "content" } as React.CSSProperties}
                />
              </ConditionChecker>
              <ConditionChecker condition={!isRenaming}>
                <>
                  <span className="text-sm font-semibold text-center">
                    {note.title}
                  </span>
                  {note.isShared && (
                    <div
                      className="absolute top-2 right-2 text-blue-500"
                      title={t("tooltips.shared")}
                    >
                      <Users className="w-3.5 h-3.5" />
                    </div>
                  )}
                </>
              </ConditionChecker>

              <div
                className={cn(
                  "nodrag nopan absolute bottom-1 left-1/2 -translate-x-1/2 z-10 flex items-center justify-center gap-1 md:opacity-0 md:group-hover:opacity-100 transition-opacity",
                  isDropdownOpen && "md:opacity-100",
                )}
              >
                {note.role !== "view" && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="nodrag nopan"
                    onClick={e => {
                      e.stopPropagation();
                      onAddChild();
                    }}
                    title={t("tooltips.addChild")}
                  >
                    <Plus />
                  </Button>
                )}
                <DropdownMenu
                  open={!isDraggingActive && isDropdownOpen}
                  onOpenChange={open => {
                    if (isDraggingActive) {
                      setDropdownOpen(false);
                      return;
                    }
                    setDropdownOpen(open);
                  }}
                >
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="nodrag nopan"
                      onClick={e => {
                        e.stopPropagation();
                        e.preventDefault();
                      }}
                    >
                      <MoreVertical />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="start"
                    onClick={e => e.stopPropagation()}
                  >
                    {menuActions.length === 0 ? (
                      <DropdownMenuItem
                        disabled
                        className="text-muted-foreground italic"
                      >
                        {t("contextMenu.noActions")}
                      </DropdownMenuItem>
                    ) : (
                      menuActions.map((action, idx) => {
                        const showSeparator =
                          action.variant === "destructive" && idx > 0;
                        return (
                          <React.Fragment key={action.id}>
                            {showSeparator && <DropdownMenuSeparator />}
                            <DropdownMenuItem
                              variant={action.variant}
                              onClick={action.onClick}
                            >
                              {action.icon}
                              {action.label}
                            </DropdownMenuItem>
                          </React.Fragment>
                        );
                      })
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          </Card>
        </ContextMenuTrigger>
        <ContextMenuContent>
          {menuActions.length === 0 ? (
            <ContextMenuItem disabled className="text-muted-foreground italic">
              {t("contextMenu.noActions")}
            </ContextMenuItem>
          ) : (
            menuActions.map((action, idx) => {
              const showSeparator = action.variant === "destructive" && idx > 0;
              return (
                <React.Fragment key={action.id}>
                  {showSeparator && <ContextMenuSeparator />}
                  <ContextMenuItem
                    variant={action.variant}
                    onClick={action.onClick}
                  >
                    {action.icon}
                    {action.label}
                  </ContextMenuItem>
                </React.Fragment>
              );
            })
          )}
        </ContextMenuContent>
      </ContextMenu>
      {!isTemp && (
        <ShareDialog
          noteId={note._id}
          open={isShareOpen}
          onOpenChange={setIsShareOpen}
        />
      )}
      {!isTemp && isListingOpen && (
        <ListingFormDialog
          noteId={note._id}
          noteTitle={note.title}
          open={isListingOpen}
          onOpenChange={setIsListingOpen}
        />
      )}
      {hasChildren && onToggleCollapse && (
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            onToggleCollapse();
          }}
          title={isCollapsed ? tTree("expandBranch") : tTree("collapseBranch")}
          aria-label={
            isCollapsed ? tTree("expandBranch") : tTree("collapseBranch")
          }
          className={cn(
            "nodrag nopan absolute z-30 flex items-center justify-center rounded-full border shadow-sm transition-all cursor-pointer",
            orientation === "TB"
              ? "-bottom-4 left-1/2 -translate-x-1/2"
              : "-right-4 top-1/2 -translate-y-1/2",
            isCollapsed
              ? "h-5 min-w-5 px-1.5 text-[10px] font-semibold bg-primary text-primary-foreground border-primary hover:bg-primary/90"
              : "h-5 w-5 bg-background/95 text-muted-foreground border-border hover:text-foreground hover:bg-accent md:opacity-0 md:group-hover/node:opacity-100",
          )}
        >
          {isCollapsed ? (
            `+${hiddenDescendantsCount}`
          ) : orientation === "TB" ? (
            <ChevronUp className="h-3 w-3" />
          ) : (
            <ChevronLeft className="h-3 w-3" />
          )}
        </button>
      )}
      {dropIndicatorPosition && (
        <div
          className={cn(
            "absolute bg-primary rounded-full shadow-[0_0_8px_var(--color-primary)] z-30 pointer-events-none",
            DROP_INDICATOR_CLASSES[orientation][dropIndicatorPosition],
          )}
        />
      )}
    </div>
  );
}

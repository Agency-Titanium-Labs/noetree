import { useCallback, useEffect, useRef, useState } from "react";
import { Id } from "@/convex/_generated/dataModel";
import { useIsMobile } from "@/hooks/use-mobile";
import { NoteTree } from "@/lib/treeUtils";
import { type TreeOrientation, findAncestorsOfNote } from "@/lib/treeLayout";
import {
  readStoredCollapsedIds,
  readStoredMinimap,
  readStoredOrientation,
  writeStoredCollapsedIds,
  writeStoredMinimap,
  writeStoredOrientation,
} from "@/lib/treeStorage";

interface UseTreePreferencesParams {
  tree: NoteTree | null;
  selectedNoteId?: Id<"notes">;
  followedNoteId?: string;
  editingNoteId: Id<"notes"> | null;
}

/**
 * Manages persisted tree UI preferences (orientation, minimap visibility, collapsed branches).
 */
export function useTreePreferences({
  tree,
  selectedNoteId,
  followedNoteId,
  editingNoteId,
}: UseTreePreferencesParams) {
  const isMobile = useIsMobile();

  const [orientation, setOrientation] = useState<TreeOrientation>(
    readStoredOrientation,
  );
  const [showMinimap, setShowMinimap] = useState<boolean>(
    () => readStoredMinimap() ?? true,
  );
  const hasStoredMinimapRef = useRef(readStoredMinimap() !== null);

  useEffect(() => {
    if (!hasStoredMinimapRef.current && isMobile !== undefined) {
      setShowMinimap(!isMobile);
    }
  }, [isMobile]);

  const treeId = tree?._id ?? null;
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() =>
    treeId ? readStoredCollapsedIds(treeId) : new Set(),
  );
  const loadedCollapsedTreeIdRef = useRef<string | null>(treeId);

  useEffect(() => {
    if (!treeId || loadedCollapsedTreeIdRef.current === treeId) return;
    loadedCollapsedTreeIdRef.current = treeId;
    setCollapsedIds(readStoredCollapsedIds(treeId));
  }, [treeId]);

  // Auto-expand ancestors when selecting, following, or adding a child inside a collapsed branch
  useEffect(() => {
    if (!tree || loadedCollapsedTreeIdRef.current !== tree._id) return;

    const targets = [selectedNoteId, followedNoteId, editingNoteId].filter(
      (id): id is string => Boolean(id),
    );
    if (targets.length === 0) return;

    const next = new Set(collapsedIds);
    let changed = false;
    for (const targetId of targets) {
      for (const ancestorId of findAncestorsOfNote(tree, targetId)) {
        if (next.delete(ancestorId)) {
          changed = true;
        }
      }
    }

    if (changed) {
      setCollapsedIds(next);
      writeStoredCollapsedIds(tree._id, next);
    }
  }, [tree, selectedNoteId, followedNoteId, editingNoteId, collapsedIds]);

  const toggleOrientation = useCallback(() => {
    const next: TreeOrientation = orientation === "TB" ? "LR" : "TB";
    setOrientation(next);
    writeStoredOrientation(next);
  }, [orientation]);

  const toggleMinimap = useCallback(() => {
    hasStoredMinimapRef.current = true;
    const next = !showMinimap;
    setShowMinimap(next);
    writeStoredMinimap(next);
  }, [showMinimap]);

  const toggleCollapse = useCallback(
    (noteId: Id<"notes">) => {
      const next = new Set(collapsedIds);
      if (next.has(noteId)) {
        next.delete(noteId);
      } else {
        next.add(noteId);
      }
      setCollapsedIds(next);
      if (treeId) {
        writeStoredCollapsedIds(treeId, next);
      }
    },
    [collapsedIds, treeId],
  );

  return {
    orientation,
    toggleOrientation,
    showMinimap,
    toggleMinimap,
    collapsedIds,
    toggleCollapse,
  };
}

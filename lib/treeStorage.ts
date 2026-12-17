import {
  TREE_MAX_ZOOM,
  TREE_MIN_ZOOM,
  type TreeOrientation,
} from "./treeLayout";

export const ORIENTATION_STORAGE_KEY = "noetree:tree-orientation";
export const MINIMAP_STORAGE_KEY = "noetree:tree-minimap";

export const collapsedStorageKey = (treeId: string) =>
  `noetree:tree-collapsed:${treeId}`;

export const viewportStorageKey = (treeId: string) =>
  `noetree:tree-viewport:${treeId}`;

export interface StoredViewport {
  x: number;
  y: number;
  zoom: number;
}

export function readStoredOrientation(): TreeOrientation {
  if (typeof window === "undefined") return "TB";
  try {
    return localStorage.getItem(ORIENTATION_STORAGE_KEY) === "LR" ? "LR" : "TB";
  } catch {
    return "TB";
  }
}

export function writeStoredOrientation(orientation: TreeOrientation): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(ORIENTATION_STORAGE_KEY, orientation);
  } catch {
    // ignore storage failures
  }
}

export function readStoredMinimap(): boolean | null {
  if (typeof window === "undefined") return null;
  try {
    const val = localStorage.getItem(MINIMAP_STORAGE_KEY);
    if (val === "true") return true;
    if (val === "false") return false;
    return null;
  } catch {
    return null;
  }
}

export function writeStoredMinimap(show: boolean): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(MINIMAP_STORAGE_KEY, String(show));
  } catch {
    // ignore storage failures
  }
}

export function readStoredCollapsedIds(treeId: string): Set<string> {
  if (typeof window === "undefined" || !treeId) return new Set();
  try {
    const raw = localStorage.getItem(collapsedStorageKey(treeId));
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter((item): item is string => typeof item === "string"),
    );
  } catch {
    return new Set();
  }
}

export function writeStoredCollapsedIds(
  treeId: string,
  ids: ReadonlySet<string>,
): void {
  if (typeof window === "undefined" || !treeId) return;
  try {
    const key = collapsedStorageKey(treeId);
    if (ids.size === 0) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(Array.from(ids)));
    }
  } catch {
    // ignore storage failures
  }
}

export function readStoredViewport(treeId: string): StoredViewport | null {
  if (typeof window === "undefined" || !treeId) return null;
  try {
    const raw = localStorage.getItem(viewportStorageKey(treeId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const { x, y, zoom } = parsed as Record<string, unknown>;
    if (
      typeof x === "number" &&
      typeof y === "number" &&
      typeof zoom === "number" &&
      Number.isFinite(x) &&
      Number.isFinite(y) &&
      Number.isFinite(zoom) &&
      zoom >= TREE_MIN_ZOOM &&
      zoom <= TREE_MAX_ZOOM
    ) {
      return { x, y, zoom };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeStoredViewport(
  treeId: string,
  viewport: StoredViewport,
): void {
  if (typeof window === "undefined" || !treeId) return;
  if (
    !Number.isFinite(viewport.x) ||
    !Number.isFinite(viewport.y) ||
    !Number.isFinite(viewport.zoom)
  ) {
    return;
  }
  try {
    localStorage.setItem(viewportStorageKey(treeId), JSON.stringify(viewport));
  } catch {
    // ignore storage failures
  }
}

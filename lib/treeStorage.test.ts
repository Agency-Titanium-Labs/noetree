// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  MINIMAP_STORAGE_KEY,
  ORIENTATION_STORAGE_KEY,
  collapsedStorageKey,
  readStoredCollapsedIds,
  readStoredMinimap,
  readStoredOrientation,
  readStoredViewport,
  viewportStorageKey,
  writeStoredCollapsedIds,
  writeStoredMinimap,
  writeStoredOrientation,
  writeStoredViewport,
} from "./treeStorage";

describe("treeStorage", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("persists and reads orientation with TB fallback", () => {
    expect(readStoredOrientation()).toBe("TB");
    writeStoredOrientation("LR");
    expect(localStorage.getItem(ORIENTATION_STORAGE_KEY)).toBe("LR");
    expect(readStoredOrientation()).toBe("LR");

    localStorage.setItem(ORIENTATION_STORAGE_KEY, "invalid");
    expect(readStoredOrientation()).toBe("TB");
  });

  it("persists and reads minimap visibility with null when unset", () => {
    expect(readStoredMinimap()).toBeNull();
    writeStoredMinimap(false);
    expect(localStorage.getItem(MINIMAP_STORAGE_KEY)).toBe("false");
    expect(readStoredMinimap()).toBe(false);

    writeStoredMinimap(true);
    expect(readStoredMinimap()).toBe(true);

    localStorage.setItem(MINIMAP_STORAGE_KEY, "garbage");
    expect(readStoredMinimap()).toBeNull();
  });

  it("persists collapsed branch IDs per tree and removes key when empty", () => {
    expect(readStoredCollapsedIds("tree-1")).toEqual(new Set());

    writeStoredCollapsedIds("tree-1", new Set(["a", "b"]));
    expect(localStorage.getItem(collapsedStorageKey("tree-1"))).toBe(
      JSON.stringify(["a", "b"]),
    );
    expect(readStoredCollapsedIds("tree-1")).toEqual(new Set(["a", "b"]));

    writeStoredCollapsedIds("tree-1", new Set());
    expect(localStorage.getItem(collapsedStorageKey("tree-1"))).toBeNull();
    expect(readStoredCollapsedIds("tree-1")).toEqual(new Set());

    localStorage.setItem(collapsedStorageKey("tree-1"), "{bad-json");
    expect(readStoredCollapsedIds("tree-1")).toEqual(new Set());
  });

  it("persists and validates viewport per tree", () => {
    expect(readStoredViewport("tree-1")).toBeNull();

    writeStoredViewport("tree-1", { x: 120.5, y: -40, zoom: 1.25 });
    expect(readStoredViewport("tree-1")).toEqual({
      x: 120.5,
      y: -40,
      zoom: 1.25,
    });

    // Out-of-range zoom should be rejected
    localStorage.setItem(
      viewportStorageKey("tree-1"),
      JSON.stringify({ x: 0, y: 0, zoom: 5 }),
    );
    expect(readStoredViewport("tree-1")).toBeNull();

    // Corrupt JSON should return null
    localStorage.setItem(viewportStorageKey("tree-1"), "not-json");
    expect(readStoredViewport("tree-1")).toBeNull();

    // Non-finite numbers should not overwrite valid values
    writeStoredViewport("tree-2", { x: 10, y: 20, zoom: 1 });
    writeStoredViewport("tree-2", { x: Number.NaN, y: 20, zoom: 1 });
    expect(readStoredViewport("tree-2")).toEqual({ x: 10, y: 20, zoom: 1 });
  });
});

// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { Id } from "../convex/_generated/dataModel";
import type { NoteTree } from "../lib/treeUtils";

const onSelectNoteMock = vi.fn();
const onAddChildNoteMock = vi.fn();
const onDeleteNoteMock = vi.fn();
const onUpdateNoteTitleMock = vi.fn();
const onDuplicateNoteMock = vi.fn();
const onUpdateChildNotesOrderMock = vi.fn();
const onMoveNoteMock = vi.fn();
const getCurrentContentMock = vi.fn(() => "{}");

const sampleTree: NoteTree = {
  _id: "root-1" as Id<"notes">,
  _creationTime: 1000,
  owner: "user-1" as Id<"users">,
  title: "Root Note",
  content: "{}",
  role: "owner",
  canEdit: true,
  childNotes: [
    {
      _id: "child-1" as Id<"notes">,
      _creationTime: 1001,
      owner: "user-1" as Id<"users">,
      parentNote: "root-1" as Id<"notes">,
      title: "Child One",
      content: "{}",
      role: "owner",
      canEdit: true,
      childNotes: [],
    },
  ],
};

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light" }),
}));

vi.mock("convex/react", () => ({
  useMutation: () => vi.fn(),
}));

vi.mock("@/convex/_generated/api", () => ({
  api: { notes: { removeShare: "notes.removeShare" } },
}));

vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: () => false,
}));

vi.mock("@/providers/HeaderProvider", () => ({
  useHeaderConfig: () => {},
}));

vi.mock("@/providers/TreeProvider", () => ({
  useTreeContext: () => ({
    tree: sampleTree,
    selectedNote: sampleTree,
    onSelectNote: onSelectNoteMock,
    onAddChildNote: onAddChildNoteMock,
    onDeleteNote: onDeleteNoteMock,
    onUpdateNoteTitle: onUpdateNoteTitleMock,
    onDuplicateNote: onDuplicateNoteMock,
    onUpdateChildNotesOrder: onUpdateChildNotesOrderMock,
    onMoveNote: onMoveNoteMock,
  }),
}));

vi.mock("@/providers/EditorProvider", () => ({
  useEditorContext: () => ({
    getCurrentContent: getCurrentContentMock,
    hoveredCollaborator: null,
    followedCollaborator: null,
    followedUserId: null,
    setFollowedUserId: vi.fn(),
  }),
}));

vi.mock("./CollaboratorsPile", () => ({
  default: () => null,
}));

vi.mock("@/components/CollaboratorsPile", () => ({
  default: () => null,
}));

vi.mock("@/components/ShareDialog", () => ({
  default: () => null,
}));

vi.mock("@/components/ListingFormDialog", () => ({
  default: () => null,
}));

import NotesTree from "./NotesTree";

const originalOffsetWidth = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "offsetWidth",
);
const originalOffsetHeight = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "offsetHeight",
);

describe("NotesTree interactions with React Flow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      value: 180,
    });
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      value: 60,
    });
    vi.stubGlobal(
      "ResizeObserver",
      class {
        private disconnected = false;
        constructor(private callback: ResizeObserverCallback) {}
        observe(target: Element) {
          queueMicrotask(() => {
            if (this.disconnected) return;
            this.callback(
              [
                {
                  target,
                  contentRect: { width: 180, height: 60 } as DOMRectReadOnly,
                } as ResizeObserverEntry,
              ],
              this as unknown as ResizeObserver,
            );
          });
        }
        unobserve() {}
        disconnect() {
          this.disconnected = true;
        }
      },
    );
    if (typeof window.DOMMatrixReadOnly === "undefined") {
      vi.stubGlobal(
        "DOMMatrixReadOnly",
        class {
          m22 = 1;
          constructor() {}
        },
      );
    }
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    if (originalOffsetWidth) {
      Object.defineProperty(
        HTMLElement.prototype,
        "offsetWidth",
        originalOffsetWidth,
      );
    }
    if (originalOffsetHeight) {
      Object.defineProperty(
        HTMLElement.prototype,
        "offsetHeight",
        originalOffsetHeight,
      );
    }
  });

  it("renders root and child nodes with pointer-events enabled and supports selection", async () => {
    const { container } = render(<NotesTree />);

    await waitFor(() => {
      expect(screen.getByText("Root Note")).toBeInTheDocument();
      expect(screen.getByText("Child One")).toBeInTheDocument();
    });

    const rootWrapper = container.querySelector('[data-id="root-1"]');
    expect(rootWrapper).toBeInTheDocument();
    expect(rootWrapper).not.toHaveAttribute("tabindex");
    expect(rootWrapper).toHaveStyle({ pointerEvents: "all" });
    expect(rootWrapper).toHaveClass("nopan");

    const childCard = container.querySelector('[data-note-card-id="child-1"]');
    expect(childCard).toBeInTheDocument();
    fireEvent.click(childCard!);

    expect(onSelectNoteMock).toHaveBeenCalledWith(
      expect.objectContaining({ _id: "child-1", title: "Child One" }),
      getCurrentContentMock,
    );
  });

  it("allows adding a child note from the root card + button and submitting with Enter", async () => {
    const { container } = render(<NotesTree />);

    await waitFor(() => {
      expect(screen.getByText("Root Note")).toBeInTheDocument();
    });

    const rootCard = container.querySelector('[data-note-card-id="root-1"]');
    expect(rootCard).toBeInTheDocument();

    const addButtons = rootCard!.querySelectorAll(
      'button[title="tooltips.addChild"]',
    );
    expect(addButtons.length).toBe(1);
    fireEvent.click(addButtons[0]);

    const input = await screen.findByPlaceholderText("newNotePlaceholder");
    expect(input).toBeInTheDocument();

    const newNoteWrapper = container.querySelector('[data-id="__new-note__"]');
    expect(newNoteWrapper).toBeInTheDocument();
    expect(newNoteWrapper).toHaveStyle({ pointerEvents: "all" });

    fireEvent.change(input, { target: { value: "My New Subnote" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onAddChildNoteMock).toHaveBeenCalledWith(
      "root-1",
      "My New Subnote",
      getCurrentContentMock,
    );
  });

  it("opens the actions dropdown menu on a card and exposes actions", async () => {
    const { container } = render(<NotesTree />);

    await waitFor(() => {
      expect(screen.getByText("Root Note")).toBeInTheDocument();
    });

    const rootCard = container.querySelector('[data-note-card-id="root-1"]');
    expect(rootCard).toBeInTheDocument();

    const buttons = Array.from(rootCard!.querySelectorAll("button"));
    const menuTrigger = buttons.find(
      b => b.getAttribute("title") !== "tooltips.addChild",
    );
    expect(menuTrigger).toBeDefined();

    fireEvent.pointerDown(menuTrigger!, { button: 0, ctrlKey: false });
    fireEvent.click(menuTrigger!);

    await waitFor(() => {
      expect(screen.getByText("contextMenu.addChild")).toBeInTheDocument();
      expect(screen.getByText("contextMenu.rename")).toBeInTheDocument();
    });
  });

  it("exposes static named handles and switches layout & handle orientation on toggle", async () => {
    const parseTranslate = (el: Element | null) => {
      const transform = (el as HTMLElement | null)?.style.transform ?? "";
      const match = transform.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\)/);
      expect(match).not.toBeNull();
      return { x: Number(match![1]), y: Number(match![2]) };
    };

    const { container } = render(<NotesTree />);

    await waitFor(() => {
      expect(screen.getByText("Root Note")).toBeInTheDocument();
      expect(screen.getByText("Child One")).toBeInTheDocument();
    });

    const rootWrapper = container.querySelector('[data-id="root-1"]');
    const childWrapper = container.querySelector('[data-id="child-1"]');
    expect(rootWrapper).toBeInTheDocument();
    expect(childWrapper).toBeInTheDocument();

    // Root exposes source-bottom & source-right; child exposes all 4 named handles
    expect(
      rootWrapper!.querySelector(
        '[data-handleid="source-bottom"][data-handlepos="bottom"]',
      ),
    ).toBeInTheDocument();
    expect(
      rootWrapper!.querySelector(
        '[data-handleid="source-right"][data-handlepos="right"]',
      ),
    ).toBeInTheDocument();
    expect(
      childWrapper!.querySelector(
        '[data-handleid="target-top"][data-handlepos="top"]',
      ),
    ).toBeInTheDocument();
    expect(
      childWrapper!.querySelector(
        '[data-handleid="target-left"][data-handlepos="left"]',
      ),
    ).toBeInTheDocument();

    const tbRootPos = parseTranslate(rootWrapper);
    const tbChildPos = parseTranslate(childWrapper);
    expect(tbChildPos.y).toBeGreaterThan(tbRootPos.y);

    const toggleBtn = screen.getByRole("button", { name: "toggleOrientation" });
    fireEvent.click(toggleBtn);

    await waitFor(() => {
      expect(localStorage.getItem("noetree:tree-orientation")).toBe("LR");
      const lrRootPos = parseTranslate(
        container.querySelector('[data-id="root-1"]'),
      );
      const lrChildPos = parseTranslate(
        container.querySelector('[data-id="child-1"]'),
      );
      expect(lrChildPos.x).toBeGreaterThan(lrRootPos.x);
    });

    const collapseBtn = container.querySelector(
      '[data-id="root-1"] button[aria-label="collapseBranch"]',
    );
    expect(collapseBtn).toHaveClass("-right-4");

    fireEvent.click(toggleBtn);

    await waitFor(() => {
      expect(localStorage.getItem("noetree:tree-orientation")).toBe("TB");
      const backRootPos = parseTranslate(
        container.querySelector('[data-id="root-1"]'),
      );
      const backChildPos = parseTranslate(
        container.querySelector('[data-id="child-1"]'),
      );
      expect(backChildPos.y).toBeGreaterThan(backRootPos.y);
    });
  });

  it("persists minimap visibility in localStorage across remounts", async () => {
    const firstRender = render(<NotesTree />);

    await waitFor(() => {
      expect(screen.getByText("Root Note")).toBeInTheDocument();
    });

    expect(
      firstRender.container.querySelector(".react-flow__minimap"),
    ).toBeInTheDocument();

    const minimapBtn = screen.getByRole("button", { name: "toggleMinimap" });
    fireEvent.click(minimapBtn);

    await waitFor(() => {
      expect(localStorage.getItem("noetree:tree-minimap")).toBe("false");
      expect(
        firstRender.container.querySelector(".react-flow__minimap"),
      ).not.toBeInTheDocument();
    });

    firstRender.unmount();

    const secondRender = render(<NotesTree />);
    await waitFor(() => {
      expect(screen.getByText("Root Note")).toBeInTheDocument();
    });
    expect(
      secondRender.container.querySelector(".react-flow__minimap"),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "toggleMinimap" }));
    await waitFor(() => {
      expect(localStorage.getItem("noetree:tree-minimap")).toBe("true");
      expect(
        secondRender.container.querySelector(".react-flow__minimap"),
      ).toBeInTheDocument();
    });
  });

  it("persists collapsed branches per tree in localStorage across remounts", async () => {
    const firstRender = render(<NotesTree />);

    await waitFor(() => {
      expect(screen.getByText("Child One")).toBeInTheDocument();
    });

    const collapseBtn = firstRender.container.querySelector(
      '[data-id="root-1"] button[aria-label="collapseBranch"]',
    );
    expect(collapseBtn).toBeInTheDocument();
    fireEvent.click(collapseBtn!);

    await waitFor(() => {
      expect(localStorage.getItem("noetree:tree-collapsed:root-1")).toBe(
        JSON.stringify(["root-1"]),
      );
      expect(screen.queryByText("Child One")).not.toBeInTheDocument();
    });

    firstRender.unmount();

    const secondRender = render(<NotesTree />);
    await waitFor(() => {
      expect(screen.getByText("Root Note")).toBeInTheDocument();
    });
    expect(screen.queryByText("Child One")).not.toBeInTheDocument();

    const expandBtn = secondRender.container.querySelector(
      '[data-id="root-1"] button[aria-label="expandBranch"]',
    );
    expect(expandBtn).toBeInTheDocument();
    fireEvent.click(expandBtn!);

    await waitFor(() => {
      expect(localStorage.getItem("noetree:tree-collapsed:root-1")).toBeNull();
      expect(screen.getByText("Child One")).toBeInTheDocument();
    });
  });

  it("does not persist an uninitialized viewport during initial mount", async () => {
    render(<NotesTree />);

    await waitFor(() => {
      expect(screen.getByText("Root Note")).toBeInTheDocument();
    });

    await new Promise(resolve => setTimeout(resolve, 50));

    expect(localStorage.getItem("noetree:tree-viewport:root-1")).toBeNull();
  });

  it("recovers cleanly and becomes visible after unmount and remount (focus mode toggle)", async () => {
    const firstRender = render(<NotesTree />);

    await waitFor(() => {
      expect(screen.getByText("Root Note")).toBeInTheDocument();
      expect(screen.getByText("Child One")).toBeInTheDocument();
      expect(firstRender.container.querySelector(".react-flow")).toHaveClass(
        "opacity-100",
      );
    });

    firstRender.unmount();

    const secondRender = render(<NotesTree />);

    await waitFor(() => {
      expect(screen.getByText("Root Note")).toBeInTheDocument();
      expect(screen.getByText("Child One")).toBeInTheDocument();
      expect(secondRender.container.querySelector(".react-flow")).toHaveClass(
        "opacity-100",
      );
    });
  });

  it("blurs focused card elements when clicking the React Flow pane", async () => {
    const { container } = render(<NotesTree />);

    await waitFor(() => {
      expect(screen.getByText("Root Note")).toBeInTheDocument();
    });

    const addButton = container.querySelector(
      '[data-note-card-id="root-1"] button[title="tooltips.addChild"]',
    ) as HTMLButtonElement | null;
    expect(addButton).toBeInTheDocument();

    addButton!.focus();
    expect(document.activeElement).toBe(addButton);

    const pane = container.querySelector(".react-flow__pane");
    expect(pane).toBeInTheDocument();
    fireEvent.click(pane!);

    expect(document.activeElement).not.toBe(addButton);
  });
});

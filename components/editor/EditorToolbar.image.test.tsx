// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { CustomImage } from "./ImageExtension";
import { TooltipProvider } from "../ui/tooltip";

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: (ns: string) => (key: string) => `${ns}.${key}`,
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: { total: 10, tier: "free", enabled: true } }),
}));
vi.mock("@convex-dev/react-query", () => ({ convexQuery: () => ({}) }));

let editor: Editor | null = null;
vi.mock("@/providers/EditorProvider", () => ({
  useEditorContext: () => ({ editor, previewVersion: null }),
}));

vi.mock("@/i18n/routing", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock("sonner", () => ({ toast: { info: vi.fn() } }));
vi.mock("./AutocompleteToggle", () => ({ default: () => null }));
vi.mock("@/components/CreditsExhaustedDialog", () => ({
  default: () => null,
}));

import EditorToolbar from "./EditorToolbar";

describe("EditorToolbar contextual image controls", () => {
  beforeEach(() => {
    const HeadlessCustomImage = CustomImage.extend({
      addNodeView() {
        return null;
      },
    }).configure({ allowBase64: false, shareToken: null });

    editor = new Editor({
      element: document.createElement("div"),
      extensions: [StarterKit, HeadlessCustomImage],
      content: {
        type: "doc",
        content: [
          {
            type: "image",
            attrs: {
              src: "/api/files/img_9",
              alt: "Preview",
              width: 480,
              attachmentId: "img_9",
            },
          },
          {
            type: "paragraph",
            content: [{ type: "text", text: "After image" }],
          },
        ],
      },
    });
  });

  afterEach(() => {
    cleanup();
    editor?.destroy();
  });

  const renderToolbar = () =>
    render(
      <TooltipProvider>
        <EditorToolbar />
      </TooltipProvider>,
    );

  it("hides contextual image alignment controls when text is selected", () => {
    editor?.commands.setTextSelection({ from: 2, to: 5 });
    renderToolbar();

    expect(
      screen.queryByLabelText("Editor.media.alignLeft"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("Editor.media.alignCenter"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("Editor.media.alignRight"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("Editor.media.alignFull"),
    ).not.toBeInTheDocument();
  });

  it("shows alignment controls in toolbar when an image is selected and applies updates", () => {
    editor?.commands.setNodeSelection(0);
    const { rerender } = renderToolbar();

    const leftBtn = screen.getByLabelText("Editor.media.alignLeft");
    const centerBtn = screen.getByLabelText("Editor.media.alignCenter");
    const rightBtn = screen.getByLabelText("Editor.media.alignRight");
    const fullBtn = screen.getByLabelText("Editor.media.alignFull");

    expect(leftBtn).toHaveAttribute("aria-pressed", "true");
    expect(rightBtn).toHaveAttribute("aria-pressed", "false");
    expect(centerBtn).toBeInTheDocument();
    expect(fullBtn).toBeInTheDocument();

    fireEvent.click(rightBtn);
    expect(editor?.getAttributes("image").align).toBe("right");

    rerender(
      <TooltipProvider>
        <EditorToolbar />
      </TooltipProvider>,
    );
    expect(screen.getByLabelText("Editor.media.alignRight")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByLabelText("Editor.media.alignLeft")).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    fireEvent.click(screen.getByLabelText("Editor.media.alignCenter"));
    expect(editor?.getAttributes("image").align).toBe("center");

    fireEvent.click(screen.getByLabelText("Editor.media.alignFull"));
    expect(editor?.getAttributes("image").align).toBe("full");
  });
});

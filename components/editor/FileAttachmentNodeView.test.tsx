// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { NodeViewProps } from "@tiptap/react";
import FileAttachmentNodeView from "./FileAttachmentNodeView";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("@tiptap/react", () => ({
  NodeViewWrapper: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => <div className={className}>{children}</div>,
}));

describe("FileAttachmentNodeView", () => {
  let deleteNode: ReturnType<typeof vi.fn>;
  let mockEditor: { isEditable: boolean };
  let mockNode: { attrs: Record<string, unknown> };
  let mockExtension: { options: { shareToken?: string | null } };

  beforeEach(() => {
    deleteNode = vi.fn();
    mockEditor = { isEditable: true };
    mockNode = {
      attrs: {
        attachmentId: "att_1",
        src: "/api/files/att_1",
        filename: "architecture.pdf",
        mimeType: "application/pdf",
        size: 1536 * 1024,
      },
    };
    mockExtension = { options: { shareToken: null } };
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  const renderView = () =>
    render(
      <FileAttachmentNodeView
        {...({
          editor: mockEditor,
          node: mockNode,
          extension: mockExtension,
          deleteNode,
          selected: false,
          updateAttributes: vi.fn(),
          decorations: [],
          getPos: () => 0,
        } as unknown as NodeViewProps)}
      />,
    );

  it("renders filename, extension badge, size, open link, and download link", () => {
    renderView();

    expect(screen.getByText("architecture.pdf")).toBeInTheDocument();
    expect(screen.getByText("PDF")).toBeInTheDocument();
    expect(screen.getByText("1.5 MB")).toBeInTheDocument();

    const openLink = screen.getByRole("link", { name: "open" });
    expect(openLink).toHaveAttribute("href", "/api/files/att_1");

    const downloadLink = screen.getByRole("link", { name: "download" });
    expect(downloadLink).toHaveAttribute("href", "/api/files/att_1?download=1");
  });

  it("hides preview open button for non-previewable archives like zip", () => {
    mockNode.attrs = {
      attachmentId: "att_2",
      src: "/api/files/att_2",
      filename: "bundle.zip",
      mimeType: "application/zip",
      size: 2048,
    };

    renderView();

    expect(screen.getByText("ZIP")).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "open" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "download" })).toHaveAttribute(
      "href",
      "/api/files/att_2?download=1",
    );
  });

  it("appends shareToken to /api/files/ URLs", () => {
    mockExtension.options.shareToken = "share_tok_abc";
    renderView();

    expect(screen.getByRole("link", { name: "open" })).toHaveAttribute(
      "href",
      "/api/files/att_1?token=share_tok_abc",
    );
    expect(screen.getByRole("link", { name: "download" })).toHaveAttribute(
      "href",
      "/api/files/att_1?download=1&token=share_tok_abc",
    );
  });

  it("shows remove button only when editable and calls deleteNode", () => {
    renderView();
    const removeBtn = screen.getByRole("button", { name: "remove" });
    fireEvent.click(removeBtn);
    expect(deleteNode).toHaveBeenCalledTimes(1);

    cleanup();
    mockEditor.isEditable = false;
    renderView();
    expect(
      screen.queryByRole("button", { name: "remove" }),
    ).not.toBeInTheDocument();
  });
});

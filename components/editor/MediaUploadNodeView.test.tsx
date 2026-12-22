// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { Editor, Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import type { NodeViewProps } from "@tiptap/react";
import MediaUploadNodeView from "./MediaUploadNodeView";
import {
  getLocalPreview,
  type MediaUploader,
  type UploadedMediaResult,
} from "../../lib/editor/mediaUpload";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("@tiptap/react", () => ({
  NodeViewWrapper: ({
    children,
    className,
  }: {
    children?: React.ReactNode;
    className?: string;
  }) => <div className={className}>{children}</div>,
}));

describe("MediaUploadNodeView", () => {
  let insertContentAt: ReturnType<typeof vi.fn>;
  let deleteNode: ReturnType<typeof vi.fn>;
  let mockEditor: {
    isEditable: boolean;
    isDestroyed: boolean;
    view?: { dom: HTMLElement };
    chain: () => {
      focus: () => {
        insertContentAt: typeof insertContentAt;
      };
    };
  };
  let mockNode: { attrs: { kind: "image" | "file" }; nodeSize: number };
  let mockExtension: {
    options: {
      uploader?: MediaUploader;
      onError?: ReturnType<typeof vi.fn>;
      getNoteId?: () => string;
    };
  };

  beforeEach(() => {
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => "blob:local-preview"),
      revokeObjectURL: vi.fn(),
    });
    insertContentAt = vi.fn(() => ({ run: vi.fn() }));
    deleteNode = vi.fn();
    mockEditor = {
      isEditable: true,
      isDestroyed: false,
      chain: () => ({
        focus: () => ({
          insertContentAt,
        }),
      }),
    };
    mockNode = { attrs: { kind: "image" }, nodeSize: 1 };
    mockExtension = {
      options: {
        getNoteId: () => "note_1",
        onError: vi.fn(),
      },
    };
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  const renderView = () =>
    render(
      <MediaUploadNodeView
        {...({
          editor: mockEditor,
          node: mockNode,
          extension: mockExtension,
          deleteNode,
          getPos: () => 4,
          selected: false,
          updateAttributes: vi.fn(),
          decorations: [],
        } as unknown as NodeViewProps)}
      />,
    );

  it("renders inline dropzone when editable and hides UI when read-only", () => {
    renderView();
    expect(screen.getByText("media.dropzoneClickOrDrag")).toBeInTheDocument();
    expect(screen.getByText("media.imageHint")).toBeInTheDocument();

    cleanup();
    mockEditor.isEditable = false;
    renderView();
    expect(
      screen.queryByText("media.dropzoneClickOrDrag"),
    ).not.toBeInTheDocument();
  });

  it("replaces node synchronously at t=0ms with pending image node on file selection", async () => {
    const uploader: MediaUploader = vi.fn<MediaUploader>().mockResolvedValue({
      attachmentId: "att_1",
      url: "/api/files/att_1",
      filename: "photo.png",
      mimeType: "image/png",
      size: 3,
      kind: "image",
    });
    mockExtension.options.uploader = uploader;

    renderView();

    const file = new File(["img"], "photo.png", { type: "image/png" });
    fireEvent.change(screen.getByTestId("media-upload-input"), {
      target: { files: [file] },
    });

    expect(insertContentAt).toHaveBeenCalledWith({ from: 4, to: 5 }, [
      {
        type: "image",
        attrs: {
          src: "",
          alt: "photo.png",
          attachmentId: expect.stringMatching(/^pending:/),
        },
      },
    ]);
    const insertedTempId = insertContentAt.mock.calls[0]?.[1]?.[0]?.attrs
      ?.attachmentId as string;
    expect(getLocalPreview(insertedTempId)).toBe("blob:local-preview");

    await waitFor(() => {
      expect(getLocalPreview(insertedTempId)).toBeUndefined();
    });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:local-preview");
  });

  it("shows progress and aborts active file upload when cancel button is clicked without inserting node", async () => {
    mockNode = { attrs: { kind: "file" }, nodeSize: 1 };
    let capturedOnProgress: ((pct: number) => void) | undefined;
    let capturedSignal: AbortSignal | undefined;
    const uploader: MediaUploader = vi.fn<MediaUploader>((_file, ctx) => {
      capturedOnProgress = ctx.onProgress;
      capturedSignal = ctx.signal;
      return new Promise<UploadedMediaResult>((_res, reject) => {
        ctx.signal?.addEventListener("abort", () => {
          reject(Object.assign(new Error("ABORTED"), { name: "AbortError" }));
        });
      });
    });
    mockExtension.options.uploader = uploader;

    renderView();

    const file = new File(["%PDF"], "spec.pdf", { type: "application/pdf" });
    fireEvent.change(screen.getByTestId("media-upload-input"), {
      target: { files: [file] },
    });

    await waitFor(() => {
      expect(screen.getByText("spec.pdf")).toBeInTheDocument();
    });
    act(() => {
      capturedOnProgress?.(65);
    });
    expect(screen.getByText(/65%/)).toBeInTheDocument();

    const cancelBtn = await screen.findByRole("button", {
      name: "media.cancelUpload",
    });
    fireEvent.click(cancelBtn);

    expect(capturedSignal?.aborted).toBe(true);
    await waitFor(() => {
      expect(screen.getByText("media.dropzoneClickOrDrag")).toBeInTheDocument();
    });
    expect(insertContentAt).not.toHaveBeenCalled();
  });

  it("renders file mode and inserts fileAttachment node", async () => {
    mockNode = { attrs: { kind: "file" }, nodeSize: 1 };
    const uploader: MediaUploader = vi.fn<MediaUploader>().mockResolvedValue({
      attachmentId: "att_pdf_1",
      url: "/api/files/att_pdf_1",
      filename: "spec.pdf",
      mimeType: "application/pdf",
      size: 2048,
      kind: "file",
    });
    mockExtension.options.uploader = uploader;

    renderView();

    expect(screen.getByText("media.fileHint")).toBeInTheDocument();

    const pdf = new File(["%PDF"], "spec.pdf", { type: "application/pdf" });
    fireEvent.change(screen.getByTestId("media-upload-input"), {
      target: { files: [pdf] },
    });

    await waitFor(() => {
      expect(insertContentAt).toHaveBeenCalledWith({ from: 4, to: 5 }, [
        {
          type: "fileAttachment",
          attrs: {
            attachmentId: "att_pdf_1",
            src: "/api/files/att_pdf_1",
            filename: "spec.pdf",
            mimeType: "application/pdf",
            size: 2048,
          },
        },
      ]);
    });
  });

  it("calls deleteNode when dismiss button is clicked", () => {
    renderView();
    fireEvent.click(screen.getByRole("button", { name: "media.remove" }));
    expect(deleteNode).toHaveBeenCalledTimes(1);
  });

  it("handles dragEnter, dragOver, and drop on the inline dropzone", async () => {
    const uploader: MediaUploader = vi.fn<MediaUploader>().mockResolvedValue({
      attachmentId: "att_drop_1",
      url: "/api/files/att_drop_1",
      filename: "dropped.png",
      mimeType: "image/png",
      size: 128,
      kind: "image",
    });
    mockExtension.options.uploader = uploader;

    renderView();

    const dropzone = screen
      .getByText("media.dropzoneClickOrDrag")
      .closest("[data-media-upload-dropzone]") as HTMLElement;
    expect(dropzone).toBeInTheDocument();

    const file = new File(["img"], "dropped.png", { type: "image/png" });
    const dataTransfer = {
      files: [file],
      types: ["Files"],
      dropEffect: "none",
    };

    fireEvent.dragEnter(dropzone, { dataTransfer });
    fireEvent.dragOver(dropzone, { dataTransfer });
    fireEvent.drop(dropzone, { dataTransfer });

    await waitFor(() => {
      expect(uploader).toHaveBeenCalledTimes(1);
      expect(insertContentAt).toHaveBeenCalledWith({ from: 4, to: 5 }, [
        {
          type: "image",
          attrs: {
            src: "",
            alt: "dropped.png",
            attachmentId: expect.stringMatching(/^pending:/),
          },
        },
      ]);
    });
  });

  it("suppresses ProseMirror dropcursor and stops dragover propagation for external files on the dropzone", () => {
    const editorDom = document.createElement("div");
    document.body.appendChild(editorDom);
    const onEditorDragOver = vi.fn();
    const onEditorDragLeave = vi.fn();
    editorDom.addEventListener("dragover", onEditorDragOver);
    editorDom.addEventListener("dragleave", onEditorDragLeave);
    mockEditor.view = { dom: editorDom };

    try {
      render(
        <MediaUploadNodeView
          {...({
            editor: mockEditor,
            node: mockNode,
            extension: mockExtension,
            deleteNode,
            getPos: () => 4,
            selected: false,
            updateAttributes: vi.fn(),
            decorations: [],
          } as unknown as NodeViewProps)}
        />,
        { container: editorDom },
      );

      const dropzone = screen
        .getByText("media.dropzoneClickOrDrag")
        .closest("[data-media-upload-dropzone]") as HTMLElement;
      const dataTransfer = {
        files: [],
        types: ["Files"],
        dropEffect: "none",
      };

      fireEvent.dragEnter(dropzone, { dataTransfer });
      fireEvent.dragOver(dropzone, { dataTransfer });

      expect(onEditorDragOver).not.toHaveBeenCalled();
      expect(onEditorDragLeave).toHaveBeenCalled();
      const dragLeaveEvent = onEditorDragLeave.mock.calls[0][0] as MouseEvent;
      expect(dragLeaveEvent.relatedTarget).toBeNull();
      expect(dragLeaveEvent.bubbles).toBe(false);
    } finally {
      editorDom.removeEventListener("dragover", onEditorDragOver);
      editorDom.removeEventListener("dragleave", onEditorDragLeave);
      editorDom.remove();
    }
  });

  it("allows non-file dragover events to bubble to editor.view.dom for internal block dragging", () => {
    const editorDom = document.createElement("div");
    document.body.appendChild(editorDom);
    const onEditorDragOver = vi.fn();
    const onEditorDragLeave = vi.fn();
    editorDom.addEventListener("dragover", onEditorDragOver);
    editorDom.addEventListener("dragleave", onEditorDragLeave);
    mockEditor.view = { dom: editorDom };

    try {
      render(
        <MediaUploadNodeView
          {...({
            editor: mockEditor,
            node: mockNode,
            extension: mockExtension,
            deleteNode,
            getPos: () => 4,
            selected: false,
            updateAttributes: vi.fn(),
            decorations: [],
          } as unknown as NodeViewProps)}
        />,
        { container: editorDom },
      );

      const dropzone = screen
        .getByText("media.dropzoneClickOrDrag")
        .closest("[data-media-upload-dropzone]") as HTMLElement;

      fireEvent.dragOver(dropzone, {
        dataTransfer: { types: ["text/html"], files: [] },
      });

      expect(onEditorDragOver).toHaveBeenCalledTimes(1);
      expect(onEditorDragLeave).not.toHaveBeenCalled();
    } finally {
      editorDom.removeEventListener("dragover", onEditorDragOver);
      editorDom.removeEventListener("dragleave", onEditorDragLeave);
      editorDom.remove();
    }
  });

  it("inserts synchronously without aborting on unmount and finalizes attachmentId when upload completes", async () => {
    let resolveUpload!: (val: UploadedMediaResult) => void;
    let capturedSignal: AbortSignal | undefined;

    const uploader: MediaUploader = vi.fn<MediaUploader>((_file, ctx) => {
      capturedSignal = ctx.signal;
      return new Promise<UploadedMediaResult>(res => {
        resolveUpload = res;
      });
    });
    mockExtension.options.uploader = uploader;

    const { unmount } = renderView();

    const file = new File(["img"], "handoff.png", { type: "image/png" });
    fireEvent.change(screen.getByTestId("media-upload-input"), {
      target: { files: [file] },
    });

    expect(insertContentAt).toHaveBeenCalledWith({ from: 4, to: 5 }, [
      {
        type: "image",
        attrs: {
          src: "",
          alt: "handoff.png",
          attachmentId: expect.stringMatching(/^pending:/),
        },
      },
    ]);
    const tempId = insertContentAt.mock.calls[0]?.[1]?.[0]?.attrs
      ?.attachmentId as string;
    expect(getLocalPreview(tempId)).toBe("blob:local-preview");

    // Simulate ProseMirror replacing MediaUploadNodeView (which unmounts it)
    unmount();
    expect(capturedSignal).toBeUndefined();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    await act(async () => {
      resolveUpload({
        attachmentId: "att_handoff_1",
        url: "/api/files/att_handoff_1",
        filename: "handoff.png",
        mimeType: "image/png",
        size: 3,
        kind: "image",
      });
      await Promise.resolve();
    });

    expect(getLocalPreview(tempId)).toBeUndefined();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:local-preview");
  });

  it("moves cursor to pos 9 immediately on file selection in a real editor and finalizes attachmentId on completion", async () => {
    const TestImageNode = Node.create({
      name: "image",
      group: "block",
      atom: true,
      addAttributes() {
        return {
          src: { default: null },
          alt: { default: null },
          attachmentId: { default: null },
        };
      },
      parseHTML() {
        return [{ tag: "img[src]" }];
      },
      renderHTML({ HTMLAttributes }) {
        return ["img", HTMLAttributes];
      },
    });

    const TestMediaUploadNode = Node.create({
      name: "mediaUpload",
      group: "block",
      atom: true,
      addAttributes() {
        return {
          kind: { default: "image" },
        };
      },
      parseHTML() {
        return [{ tag: 'div[data-type="media-upload"]' }];
      },
      renderHTML({ HTMLAttributes }) {
        return ["div", HTMLAttributes];
      },
    });

    let resolveUpload!: (val: UploadedMediaResult) => void;
    const uploader: MediaUploader = vi.fn<MediaUploader>(
      () =>
        new Promise<UploadedMediaResult>(res => {
          resolveUpload = res;
        }),
    );

    const realEditor = new Editor({
      element: document.createElement("div"),
      extensions: [StarterKit, TestImageNode, TestMediaUploadNode],
      content: "<p>Hello</p>",
    });

    try {
      realEditor.commands.setTextSelection(6);
      realEditor.commands.insertContentAt(
        7,
        { type: "mediaUpload", attrs: { kind: "image" } },
        { updateSelection: false },
      );
      const uploadNode = realEditor.state.doc.nodeAt(7);
      expect(uploadNode?.type.name).toBe("mediaUpload");
      expect(realEditor.state.selection.from).toBe(6);

      const view = render(
        <MediaUploadNodeView
          {...({
            editor: realEditor,
            node: uploadNode,
            extension: {
              options: {
                getNoteId: () => "note_1",
                uploader,
                onError: vi.fn(),
              },
            },
            deleteNode: vi.fn(),
            getPos: () => 7,
            selected: false,
            updateAttributes: vi.fn(),
            decorations: [],
          } as unknown as NodeViewProps)}
        />,
      );

      const file = new File(["img"], "nodeview.png", { type: "image/png" });
      fireEvent.change(screen.getByTestId("media-upload-input"), {
        target: { files: [file] },
      });

      // Synchronous at t=0ms: node is replaced and cursor is at pos 9
      expect(realEditor.state.doc.child(0).type.name).toBe("paragraph");
      expect(realEditor.state.doc.child(1).type.name).toBe("image");
      expect(realEditor.state.doc.child(2).type.name).toBe("paragraph");
      expect(realEditor.state.selection.from).toBe(9);
      const tempId = realEditor.state.doc.child(1).attrs.attachmentId as string;
      expect(tempId).toMatch(/^pending:/);
      expect(getLocalPreview(tempId)).toBe("blob:local-preview");

      view.unmount();

      await act(async () => {
        resolveUpload({
          attachmentId: "att_nodeview_after",
          url: "/api/files/att_nodeview_after",
          filename: "nodeview.png",
          mimeType: "image/png",
          size: 3,
          kind: "image",
        });
        await Promise.resolve();
      });

      expect(realEditor.state.doc.child(1).attrs.attachmentId).toBe(
        "att_nodeview_after",
      );
      expect(realEditor.state.doc.child(1).attrs.src).toBe(
        "/api/files/att_nodeview_after",
      );
      expect(realEditor.state.selection.from).toBe(9);
      expect(getLocalPreview(tempId)).toBeUndefined();
    } finally {
      realEditor.destroy();
    }
  });
});

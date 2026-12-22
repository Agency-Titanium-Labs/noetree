// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Editor, Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import {
  MediaUploadExtension,
  mediaUploadPluginKey,
  type MediaUploadStorage,
} from "./mediaDropPaste";
import {
  MediaUploadError,
  getLocalPreview,
  type MediaUploader,
  type UploadedMediaResult,
} from "./mediaUpload";

const TestImage = Node.create({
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

const TestFileAttachment = Node.create({
  name: "fileAttachment",
  group: "block",
  atom: true,
  addAttributes() {
    return {
      attachmentId: { default: null },
      src: { default: "" },
      filename: { default: "" },
      mimeType: { default: "" },
      size: { default: 0 },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="file-attachment"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", HTMLAttributes];
  },
});

function createDropEvent(files: File[]) {
  const preventDefault = vi.fn();
  const event = {
    type: "drop",
    clientX: 0,
    clientY: 0,
    preventDefault,
    dataTransfer: {
      files,
      types: ["Files"],
    },
  } as unknown as DragEvent;
  return { event, preventDefault };
}

function createPasteEvent(files: File[]) {
  const preventDefault = vi.fn();
  const event = {
    type: "paste",
    preventDefault,
    clipboardData: {
      files,
      items: [],
    },
  } as unknown as ClipboardEvent;
  return { event, preventDefault };
}

function callHandleDrop(
  editor: Editor,
  event: DragEvent,
): boolean | void | undefined {
  const plugin = editor.view.state.plugins.find(
    p => p.spec.key === mediaUploadPluginKey,
  );
  return plugin?.props.handleDrop?.call(
    plugin,
    editor.view,
    event,
    null as never,
    false,
  );
}

function callHandlePaste(
  editor: Editor,
  event: ClipboardEvent,
): boolean | void | undefined {
  const plugin = editor.view.state.plugins.find(
    p => p.spec.key === mediaUploadPluginKey,
  );
  return plugin?.props.handlePaste?.call(
    plugin,
    editor.view,
    event,
    null as never,
  );
}

describe("MediaUploadExtension (drag/drop & paste)", () => {
  let editor: Editor | null = null;
  let createObjectUrlSpy: ReturnType<typeof vi.fn>;
  let revokeObjectUrlSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    createObjectUrlSpy = vi.fn(() => "blob:local-preview");
    revokeObjectUrlSpy = vi.fn();
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: createObjectUrlSpy,
      revokeObjectURL: revokeObjectUrlSpy,
    });
  });

  afterEach(() => {
    editor?.destroy();
    editor = null;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("inserts real image node synchronously on drop without storing blob: in doc, then finalizes src on upload completion", async () => {
    let resolveUpload!: (val: UploadedMediaResult) => void;
    const uploader: MediaUploader = vi.fn<MediaUploader>(
      () =>
        new Promise<UploadedMediaResult>(res => {
          resolveUpload = res;
        }),
    );

    editor = new Editor({
      element: document.createElement("div"),
      extensions: [
        StarterKit,
        TestImage,
        TestFileAttachment,
        MediaUploadExtension.configure({
          getNoteId: () => "note_1",
          uploader,
          uploadingLabel: name => `Uploading ${name}...`,
        }),
      ],
      content: "<p>Hello</p>",
    });

    const imageFile = new File(["img"], "diagram.png", { type: "image/png" });
    const { event, preventDefault } = createDropEvent([imageFile]);

    const handled = callHandleDrop(editor, event);

    expect(handled).toBe(true);
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(uploader).toHaveBeenCalledTimes(1);

    // Zero decoration widgets for images; real image node is inserted synchronously at t=0ms with pending:* attachmentId
    expect(mediaUploadPluginKey.getState(editor.state)?.find()).toHaveLength(0);
    let pendingId: string | null = null;
    editor.state.doc.descendants(node => {
      if (node.type.name === "image") {
        pendingId = node.attrs.attachmentId as string;
      }
    });
    expect(pendingId).toMatch(/^pending:/);
    expect(getLocalPreview(pendingId)).toBe("blob:local-preview");
    expect(JSON.stringify(editor.getJSON())).not.toContain("blob:");

    resolveUpload({
      attachmentId: "att_img_1",
      url: "/api/files/att_img_1",
      filename: "diagram.png",
      mimeType: "image/png",
      size: 3,
      kind: "image",
    });

    await vi.waitFor(() => {
      expect(JSON.stringify(editor?.getJSON())).toContain(
        "/api/files/att_img_1",
      );
    });

    expect(getLocalPreview(pendingId)).toBeUndefined();
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith("blob:local-preview");

    const json = editor.getJSON();
    expect(JSON.stringify(json)).toContain('"attachmentId":"att_img_1"');
    expect(JSON.stringify(json)).not.toContain("blob:");
  });

  it("handles file paste and inserts fileAttachment node", async () => {
    const uploader: MediaUploader = vi.fn().mockResolvedValue({
      attachmentId: "att_pdf_1",
      url: "/api/files/att_pdf_1",
      filename: "spec.pdf",
      mimeType: "application/pdf",
      size: 1024,
      kind: "file",
    });

    editor = new Editor({
      element: document.createElement("div"),
      extensions: [
        StarterKit,
        TestImage,
        TestFileAttachment,
        MediaUploadExtension.configure({ uploader }),
      ],
      content: "<p>Doc</p>",
    });

    const pdf = new File(["%PDF"], "spec.pdf", { type: "application/pdf" });
    const { event, preventDefault } = createPasteEvent([pdf]);
    const handled = callHandlePaste(editor, event);

    expect(handled).toBe(true);
    expect(preventDefault).toHaveBeenCalledTimes(1);

    await vi.waitFor(() => {
      expect(JSON.stringify(editor?.getJSON())).toContain(
        '"type":"fileAttachment"',
      );
    });
    expect(JSON.stringify(editor.getJSON())).toContain('"filename":"spec.pdf"');
  });

  it("lets plain-text paste pass through without intercepting", () => {
    const uploader = vi.fn();
    editor = new Editor({
      element: document.createElement("div"),
      extensions: [
        StarterKit,
        TestImage,
        TestFileAttachment,
        MediaUploadExtension.configure({ uploader }),
      ],
      content: "<p>Doc</p>",
    });

    const { event, preventDefault } = createPasteEvent([]);
    const handled = callHandlePaste(editor, event);

    expect(handled).toBe(false);
    expect(preventDefault).not.toHaveBeenCalled();
    expect(uploader).not.toHaveBeenCalled();
  });

  it("cleans up placeholder and calls onError when upload fails", async () => {
    const onError = vi.fn();
    const uploader: MediaUploader = vi
      .fn()
      .mockRejectedValue(new MediaUploadError("BACKEND_NOT_READY"));

    editor = new Editor({
      element: document.createElement("div"),
      extensions: [
        StarterKit,
        TestImage,
        TestFileAttachment,
        MediaUploadExtension.configure({ uploader, onError }),
      ],
      content: "<p>Doc</p>",
    });

    const file = new File(["x"], "pic.png", { type: "image/png" });
    const storage = (
      editor.storage as unknown as { mediaDropPaste: MediaUploadStorage }
    ).mediaDropPaste;

    await storage.uploadFiles([file]);

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]?.[0]).toMatchObject({
      code: "BACKEND_NOT_READY",
    });
    expect(mediaUploadPluginKey.getState(editor.state)?.find()).toHaveLength(0);
  });

  it("skips drops targeting an inline media-upload dropzone", () => {
    const uploader = vi.fn();
    editor = new Editor({
      element: document.createElement("div"),
      extensions: [
        StarterKit,
        TestImage,
        TestFileAttachment,
        MediaUploadExtension.configure({ uploader }),
      ],
      content: "<p>Doc</p>",
    });

    const dropzone = document.createElement("div");
    dropzone.setAttribute("data-media-upload-dropzone", "true");
    const child = document.createElement("span");
    const textNode = document.createTextNode("Drop here");
    child.appendChild(textNode);
    dropzone.appendChild(child);

    const file = new File(["x"], "pic.png", { type: "image/png" });
    const { event, preventDefault } = createDropEvent([file]);
    Object.defineProperty(event, "target", { value: child });

    const handled = callHandleDrop(editor, event);

    expect(handled).toBe(false);
    expect(preventDefault).not.toHaveBeenCalled();

    const textDrop = createDropEvent([file]);
    Object.defineProperty(textDrop.event, "target", { value: textNode });
    const textHandled = callHandleDrop(editor, textDrop.event);

    expect(textHandled).toBe(false);
    expect(textDrop.preventDefault).not.toHaveBeenCalled();
    expect(uploader).not.toHaveBeenCalled();
  });

  it("ignores drop when editor is read-only", () => {
    const uploader = vi.fn();
    editor = new Editor({
      element: document.createElement("div"),
      editable: false,
      extensions: [
        StarterKit,
        TestImage,
        TestFileAttachment,
        MediaUploadExtension.configure({ uploader }),
      ],
      content: "<p>Locked</p>",
    });

    const file = new File(["x"], "pic.png", { type: "image/png" });
    const { event } = createDropEvent([file]);
    const handled = callHandleDrop(editor, event);

    expect(handled).toBe(false);
    expect(uploader).not.toHaveBeenCalled();
  });

  it("preserves mid-upload image edits and releases preview when upload resolves", async () => {
    let resolveUpload!: (val: UploadedMediaResult) => void;

    const AlignTestImage = TestImage.extend({
      addAttributes() {
        return {
          ...this.parent?.(),
          align: { default: "left" },
        };
      },
    });

    const uploader: MediaUploader = vi.fn<MediaUploader>(
      () =>
        new Promise<UploadedMediaResult>(res => {
          resolveUpload = res;
        }),
    );

    editor = new Editor({
      element: document.createElement("div"),
      extensions: [
        StarterKit,
        AlignTestImage,
        TestFileAttachment,
        MediaUploadExtension.configure({ uploader }),
      ],
      content: "<p>Hello</p>",
    });

    const file = new File(["img"], "early.png", { type: "image/png" });
    const storage = (
      editor.storage as unknown as { mediaDropPaste: MediaUploadStorage }
    ).mediaDropPaste;

    const uploadPromise = storage.uploadFiles([file]);

    let tempId: string | null = null;
    let imgPos = -1;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "image") {
        imgPos = pos;
        tempId = node.attrs.attachmentId as string;
      }
    });
    expect(imgPos).toBeGreaterThanOrEqual(0);
    expect(tempId).toMatch(/^pending:/);
    expect(getLocalPreview(tempId)).toBe("blob:local-preview");
    expect(JSON.stringify(editor.getJSON())).not.toContain("blob:");

    // Simulate user aligning the image mid-upload before PUT resolves
    editor.commands.setNodeSelection(imgPos);
    editor.commands.updateAttributes("image", { align: "center" });

    resolveUpload({
      attachmentId: "att_early_1",
      url: "/api/files/att_early_1",
      filename: "early.png",
      mimeType: "image/png",
      size: 3,
      kind: "image",
    });
    await uploadPromise;

    expect(editor.getAttributes("image").align).toBe("center");
    expect(editor.getAttributes("image").attachmentId).toBe("att_early_1");
    expect(editor.getAttributes("image").src).toBe("/api/files/att_early_1");
    expect(getLocalPreview(tempId)).toBeUndefined();
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith("blob:local-preview");
  });

  it("removes synchronously inserted image node and revokes preview if upload fails", async () => {
    const onError = vi.fn();
    let rejectUpload!: (err: unknown) => void;

    const uploader: MediaUploader = vi.fn<MediaUploader>(
      () =>
        new Promise<UploadedMediaResult>((_res, rej) => {
          rejectUpload = rej;
        }),
    );

    editor = new Editor({
      element: document.createElement("div"),
      extensions: [
        StarterKit,
        TestImage,
        TestFileAttachment,
        MediaUploadExtension.configure({ uploader, onError }),
      ],
      content: "<p>Hello</p>",
    });

    const file = new File(["img"], "broken.png", { type: "image/png" });
    const storage = (
      editor.storage as unknown as { mediaDropPaste: MediaUploadStorage }
    ).mediaDropPaste;

    const uploadPromise = storage.uploadFiles([file]);

    let tempId: string | null = null;
    editor.state.doc.descendants(node => {
      if (node.type.name === "image") {
        tempId = node.attrs.attachmentId as string;
      }
    });
    expect(tempId).toMatch(/^pending:/);

    rejectUpload(new MediaUploadError("UPLOAD_FAILED"));
    await uploadPromise;

    expect(JSON.stringify(editor.getJSON())).not.toContain('"type":"image"');
    expect(getLocalPreview(tempId)).toBeUndefined();
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith("blob:local-preview");
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("mounts file widgets at block boundaries, updates progress without transactions, and preserves moved cursor", async () => {
    let emitFileProgress!: (pct: number) => void;
    let resolveFileUpload!: (val: UploadedMediaResult) => void;

    const uploader: MediaUploader = vi.fn<MediaUploader>((_file, ctx) => {
      emitFileProgress = pct => ctx.onProgress?.(pct);
      return new Promise<UploadedMediaResult>(res => {
        resolveFileUpload = res;
      });
    });

    editor = new Editor({
      element: document.createElement("div"),
      extensions: [
        StarterKit,
        TestImage,
        TestFileAttachment,
        MediaUploadExtension.configure({ uploader }),
      ],
      content: "<p>Hello world</p>",
    });

    editor.commands.setTextSelection(4);
    expect(editor.state.selection.from).toBe(4);

    const pdf = new File(["%PDF"], "notes.pdf", { type: "application/pdf" });
    const pasteEvent = createPasteEvent([pdf]);
    callHandlePaste(editor, pasteEvent.event);

    const placeholder = editor.view.dom.querySelector<HTMLElement>(
      ".media-upload-placeholder",
    );
    expect(placeholder).not.toBeNull();
    expect(placeholder?.parentElement).toBe(editor.view.dom);

    editor.commands.setTextSelection(2);
    expect(editor.state.selection.from).toBe(2);

    const dispatchSpy = vi.spyOn(editor.view, "dispatch");
    emitFileProgress(65);
    const bar = placeholder?.querySelector<HTMLElement>(
      ".media-upload-placeholder-bar",
    );
    expect(bar?.style.width).toBe("65%");
    expect(dispatchSpy).not.toHaveBeenCalled();
    dispatchSpy.mockRestore();

    resolveFileUpload({
      attachmentId: "att_pdf_cursor",
      url: "/api/files/att_pdf_cursor",
      filename: "notes.pdf",
      mimeType: "application/pdf",
      size: 4,
      kind: "file",
    });

    await vi.waitFor(() => {
      expect(JSON.stringify(editor?.getJSON())).toContain("att_pdf_cursor");
    });
    expect(editor.state.selection.from).toBe(2);
    expect(editor.getText()).toContain("Hello world");
  });

  it("places pasted image immediately on the same empty line without stray paragraph before it and places cursor after image", async () => {
    let resolveImgUpload!: (val: UploadedMediaResult) => void;

    const uploader: MediaUploader = vi.fn<MediaUploader>(
      () =>
        new Promise<UploadedMediaResult>(res => {
          resolveImgUpload = res;
        }),
    );

    editor = new Editor({
      element: document.createElement("div"),
      extensions: [
        StarterKit,
        TestImage,
        TestFileAttachment,
        MediaUploadExtension.configure({ uploader }),
      ],
      content: "<p></p>",
    });

    editor.commands.setTextSelection(1);
    const imgFile = new File(["img"], "empty-line.png", { type: "image/png" });
    const pasteEvent = createPasteEvent([imgFile]);
    callHandlePaste(editor, pasteEvent.event);

    // Immediately at t=0ms: image is at index 0, paragraph follows, cursor is inside trailing paragraph
    expect(editor.state.doc.child(0).type.name).toBe("image");
    expect(editor.state.doc.child(1).type.name).toBe("paragraph");
    expect(editor.state.selection.from).toBe(2);
    const tempId = editor.state.doc.child(0).attrs.attachmentId as string;
    expect(tempId).toMatch(/^pending:/);

    resolveImgUpload({
      attachmentId: "att_empty_line",
      url: "/api/files/att_empty_line",
      filename: "empty-line.png",
      mimeType: "image/png",
      size: 3,
      kind: "image",
    });
    await vi.waitFor(() => {
      expect(JSON.stringify(editor?.getJSON())).toContain("att_empty_line");
    });
    expect(getLocalPreview(tempId)).toBeUndefined();
    expect(editor.state.selection.from).toBe(2);
  });

  it("moves cursor immediately after pasted image on non-empty paragraph and keeps it there when upload finishes", async () => {
    let resolveImgUpload!: (val: UploadedMediaResult) => void;

    const uploader: MediaUploader = vi.fn<MediaUploader>(
      () =>
        new Promise<UploadedMediaResult>(res => {
          resolveImgUpload = res;
        }),
    );

    editor = new Editor({
      element: document.createElement("div"),
      extensions: [
        StarterKit,
        TestImage,
        TestFileAttachment,
        MediaUploadExtension.configure({ uploader }),
      ],
      content: "<p>Hello</p>",
    });

    editor.commands.setTextSelection(6);
    const imgFile = new File(["img"], "after.png", { type: "image/png" });
    const pasteEvent = createPasteEvent([imgFile]);
    callHandlePaste(editor, pasteEvent.event);

    // Synchronous at t=0ms
    expect(editor.state.doc.child(0).type.name).toBe("paragraph");
    expect(editor.state.doc.child(1).type.name).toBe("image");
    expect(editor.state.doc.child(2).type.name).toBe("paragraph");
    expect(editor.state.selection.from).toBe(9);
    const tempId = editor.state.doc.child(1).attrs.attachmentId as string;

    // User can type right away in the paragraph after the image while uploading
    editor.commands.insertContent("after");
    expect(editor.state.selection.from).toBe(14);

    resolveImgUpload({
      attachmentId: "att_after",
      url: "/api/files/att_after",
      filename: "after.png",
      mimeType: "image/png",
      size: 3,
      kind: "image",
    });
    await vi.waitFor(() => {
      expect(JSON.stringify(editor?.getJSON())).toContain("att_after");
    });
    expect(getLocalPreview(tempId)).toBeUndefined();
    expect(editor.state.selection.from).toBe(14);
  });

  it("moves cursor immediately after dropped image on a non-empty paragraph even when drop coordinates differ from caret", async () => {
    let resolveImgUpload!: (val: UploadedMediaResult) => void;

    const uploader: MediaUploader = vi.fn<MediaUploader>(
      () =>
        new Promise<UploadedMediaResult>(res => {
          resolveImgUpload = res;
        }),
    );

    editor = new Editor({
      element: document.createElement("div"),
      extensions: [
        StarterKit,
        TestImage,
        TestFileAttachment,
        MediaUploadExtension.configure({ uploader }),
      ],
      content: "<p>Hello</p>",
    });

    editor.commands.setTextSelection(6);
    vi.spyOn(editor.view, "posAtCoords").mockReturnValue({
      pos: 3,
      inside: 1,
    });

    const imgFile = new File(["img"], "drop-after.png", { type: "image/png" });
    const { event } = createDropEvent([imgFile]);
    callHandleDrop(editor, event);

    expect(editor.state.doc.child(0).type.name).toBe("paragraph");
    expect(editor.state.doc.child(1).type.name).toBe("image");
    expect(editor.state.doc.child(2).type.name).toBe("paragraph");
    expect(editor.state.selection.from).toBe(9);
    const tempId = editor.state.doc.child(1).attrs.attachmentId as string;

    resolveImgUpload({
      attachmentId: "att_drop_after",
      url: "/api/files/att_drop_after",
      filename: "drop-after.png",
      mimeType: "image/png",
      size: 3,
      kind: "image",
    });
    await vi.waitFor(() => {
      expect(JSON.stringify(editor?.getJSON())).toContain("att_drop_after");
    });
    expect(getLocalPreview(tempId)).toBeUndefined();
  });
});

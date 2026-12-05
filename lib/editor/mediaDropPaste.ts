import { Extension, type Editor } from "@tiptap/core";
import {
  Plugin,
  PluginKey,
  Selection,
  type EditorState,
} from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import {
  appendMediaQueryParams,
  isInsideMediaUploadDropzone,
  validateMediaFile,
  type MediaKind,
} from "./mediaConfig";
import {
  MediaUploadError,
  preloadImageUrl,
  registerLocalPreview,
  releaseLocalPreview,
  uploadMediaFile,
  type MediaUploader,
} from "./mediaUpload";

export const mediaUploadPluginKey = new PluginKey<DecorationSet>("mediaUpload");

export type MediaUploadStorage = {
  uploadFiles: (
    files: File[],
    opts?: { pos?: number; expectedKind?: MediaKind | "any"; alt?: string },
  ) => Promise<void>;
};

export type MediaUploadOptions = {
  getNoteId?: () => string | undefined;
  getShareToken?: () => string | undefined;
  uploader?: MediaUploader;
  onError?: (error: MediaUploadError, file: File) => void;
  uploadingLabel?: (filename: string) => string;
};

type PlaceholderSpec = {
  id: string;
  filename: string;
  progress: number;
  label: string;
};

type MediaUploadMeta =
  | ({ type: "add"; pos: number } & PlaceholderSpec)
  | { type: "remove"; id: string };

type DecorationWidgetSpec = {
  id: string;
  data: PlaceholderSpec;
  side?: number;
  ignoreSelection?: boolean;
};

export function generatePendingAttachmentId(): string {
  return `pending:${generateUploadId()}`;
}

function generateUploadId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `upload-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function createPlaceholderDom(spec: PlaceholderSpec): HTMLElement {
  const container = document.createElement("div");
  container.className = "media-upload-placeholder";
  container.setAttribute("data-upload-id", spec.id);
  container.setAttribute("contenteditable", "false");
  container.setAttribute("role", "status");

  const body = document.createElement("div");
  body.className = "media-upload-placeholder-body";

  const label = document.createElement("span");
  label.className = "media-upload-placeholder-label";
  label.textContent = spec.label;
  body.appendChild(label);

  const track = document.createElement("div");
  track.className = "media-upload-placeholder-track";

  const bar = document.createElement("div");
  bar.className = "media-upload-placeholder-bar";
  const clampedProgress = Math.max(0, Math.min(100, spec.progress));
  bar.style.width = `${clampedProgress}%`;
  track.appendChild(bar);

  body.appendChild(track);
  container.appendChild(body);

  return container;
}

export function findPlaceholderPos(
  state: EditorState,
  id: string,
): number | null {
  const set = mediaUploadPluginKey.getState(state);
  if (!set) return null;
  const found = set.find(
    undefined,
    undefined,
    spec => (spec as DecorationWidgetSpec | undefined)?.id === id,
  );
  return found.length > 0 ? found[0].from : null;
}

function extractClipboardFiles(clipboardData: DataTransfer | null): File[] {
  if (!clipboardData) return [];
  const directFiles = Array.from(clipboardData.files ?? []);
  if (directFiles.length > 0) return directFiles;

  const itemFiles: File[] = [];
  for (const item of Array.from(clipboardData.items ?? [])) {
    if (item.kind === "file") {
      const f = item.getAsFile();
      if (f) itemFiles.push(f);
    }
  }
  return itemFiles;
}

function resolveBlockBoundaryPos(
  doc: EditorState["doc"],
  rawPos: number,
): number {
  const clamped = Math.max(0, Math.min(doc.content.size, rawPos));
  const $pos = doc.resolve(clamped);
  if ($pos.depth === 0) return clamped;
  if (
    $pos.depth === 1 &&
    $pos.parent.type.name === "paragraph" &&
    ($pos.parent.content.size === 0 || $pos.parentOffset === 0)
  ) {
    return $pos.before(1);
  }
  return $pos.after(1);
}

function updatePlaceholderProgressDom(
  editor: Editor,
  uploadId: string,
  progress: number,
): void {
  if (editor.isDestroyed) return;
  try {
    const root = editor.view?.dom;
    if (!root) return;
    const clampedProgress = Math.max(0, Math.min(100, progress));
    const containers = root.querySelectorAll<HTMLElement>("[data-upload-id]");
    for (const container of containers) {
      if (container.getAttribute("data-upload-id") === uploadId) {
        const bar = container.querySelector<HTMLElement>(
          ".media-upload-placeholder-bar",
        );
        if (bar) {
          bar.style.width = `${clampedProgress}%`;
        }
        break;
      }
    }
  } catch {
    // Editor view may not be mounted or may already be destroyed
  }
}

export function insertBlockNodesAndFocusAfter(
  editor: Editor,
  rawPos: number,
  nodes: Array<Record<string, unknown>>,
  replaceRange?: { from: number; to: number },
): void {
  if (nodes.length === 0 || editor.isDestroyed || !editor.isEditable) return;
  if (replaceRange && !editor.state) {
    editor.chain().focus().insertContentAt(replaceRange, nodes).run();
    return;
  }

  const insertPos = replaceRange
    ? replaceRange.from
    : resolveBlockBoundaryPos(editor.state.doc, rawPos);
  const afterCheckPos = replaceRange
    ? Math.min(editor.state.doc.content.size, replaceRange.to)
    : insertPos;
  const nodeAfter = editor.state.doc.resolve(afterCheckPos).nodeAfter;
  const content =
    !nodeAfter || !nodeAfter.isTextblock
      ? [...nodes, { type: "paragraph" }]
      : nodes;

  editor
    .chain()
    .insertContentAt(replaceRange ?? insertPos, content, {
      updateSelection: false,
    })
    .command(({ tr }) => {
      let afterPos = insertPos;
      for (let i = 0; i < nodes.length; i += 1) {
        const inserted = tr.doc.nodeAt(afterPos);
        if (!inserted) break;
        afterPos += inserted.nodeSize;
      }
      const clamped = Math.min(tr.doc.content.size, afterPos);
      tr.setSelection(Selection.near(tr.doc.resolve(clamped), 1));
      return true;
    })
    .run();

  try {
    editor.view?.focus();
  } catch {
    // Editor view may not be mounted
  }
}

export function finalizeUploadedImageNode(
  editor: Editor,
  tempAttachmentId: string,
  result: { attachmentId: string; url: string },
): void {
  if (!tempAttachmentId || editor.isDestroyed || !editor.isEditable) return;
  try {
    const { doc, tr } = editor.state;
    let updated = false;
    doc.descendants((node, pos) => {
      if (
        node.type.name === "image" &&
        node.attrs?.attachmentId === tempAttachmentId
      ) {
        tr.setNodeMarkup(pos, undefined, {
          ...node.attrs,
          src: result.url,
          attachmentId: result.attachmentId,
        });
        updated = true;
      }
    });
    if (updated) {
      tr.setMeta("addToHistory", false);
      editor.view.dispatch(tr);
    }
  } catch {
    // Editor view may not be mounted or may already be destroyed
  }
}

function replacePlaceholderWithNode(
  editor: Editor,
  uploadId: string,
  nodeSpec: Record<string, unknown>,
): void {
  const trackedPos = findPlaceholderPos(editor.state, uploadId);
  const insertPos = resolveBlockBoundaryPos(
    editor.state.doc,
    trackedPos ?? editor.state.selection.from,
  );
  editor
    .chain()
    .command(({ tr }) => {
      tr.setMeta(mediaUploadPluginKey, { type: "remove", id: uploadId });
      return true;
    })
    .insertContentAt(insertPos, nodeSpec, { updateSelection: false })
    .run();
}

function dispatchPlaceholderMeta(editor: Editor, meta: MediaUploadMeta): void {
  if (editor.isDestroyed) return;
  try {
    const view = editor.view;
    if (!view) return;
    view.dispatch(view.state.tr.setMeta(mediaUploadPluginKey, meta));
  } catch {
    // Editor view may not be mounted or may already be destroyed
  }
}

export function removeAttachmentNodeById(
  editor: Editor,
  attachmentId: string,
): void {
  if (!attachmentId || editor.isDestroyed || !editor.isEditable) return;
  try {
    const positions: Array<{ from: number; to: number }> = [];
    editor.state.doc.descendants((node, pos) => {
      if (
        (node.type.name === "image" || node.type.name === "fileAttachment") &&
        node.attrs?.attachmentId === attachmentId
      ) {
        positions.push({ from: pos, to: pos + node.nodeSize });
      }
    });
    if (positions.length === 0) return;
    const { tr } = editor.state;
    for (let i = positions.length - 1; i >= 0; i -= 1) {
      tr.delete(positions[i].from, positions[i].to);
    }
    tr.setMeta("addToHistory", false);
    editor.view.dispatch(tr);
  } catch {
    // Editor view may not be mounted or may already be destroyed
  }
}

function createUploadFilesHandler(
  editor: Editor,
  options: MediaUploadOptions,
): MediaUploadStorage["uploadFiles"] {
  return async (files, opts) => {
    if (!files.length || editor.isDestroyed || !editor.isEditable) return;

    const imageFiles: File[] = [];
    const otherFiles: File[] = [];
    for (const file of files) {
      const validation = validateMediaFile(file, opts?.expectedKind);
      if (!validation.ok) {
        options.onError?.(
          new MediaUploadError(validation.code, {
            maxBytes: validation.maxBytes,
          }),
          file,
        );
        continue;
      }
      if (validation.kind === "image") {
        imageFiles.push(file);
      } else {
        otherFiles.push(file);
      }
    }

    const startNoteId = options.getNoteId?.();
    const uploader = options.uploader ?? uploadMediaFile;
    const shareToken = options.getShareToken?.();
    const initialPos = opts?.pos ?? editor.state.selection.from;
    const isSameEditableNote = () =>
      !editor.isDestroyed &&
      editor.isEditable &&
      (!startNoteId || options.getNoteId?.() === startNoteId);

    const imageTasks: Array<Promise<void>> = [];
    if (imageFiles.length > 0) {
      const entries = imageFiles.map(file => {
        const tempId = generatePendingAttachmentId();
        const previewUrl =
          typeof URL.createObjectURL === "function"
            ? URL.createObjectURL(file)
            : undefined;
        if (previewUrl) {
          registerLocalPreview(tempId, previewUrl);
        }
        return { file, tempId };
      });

      insertBlockNodesAndFocusAfter(
        editor,
        initialPos,
        entries.map(({ file, tempId }) => ({
          type: "image",
          attrs: {
            src: "",
            alt: opts?.alt || file.name,
            attachmentId: tempId,
          },
        })),
      );

      for (const { file, tempId } of entries) {
        imageTasks.push(
          (async () => {
            try {
              const result = await uploader(file, {
                noteId: startNoteId,
                shareToken,
                expectedKind: opts?.expectedKind,
              });
              const finalSrc = appendMediaQueryParams(result.url, {
                shareToken,
              });
              await preloadImageUrl(finalSrc);
              if (isSameEditableNote()) {
                finalizeUploadedImageNode(editor, tempId, result);
              }
            } catch (err) {
              if (isSameEditableNote()) {
                removeAttachmentNodeById(editor, tempId);
              }
              const mediaErr =
                err instanceof MediaUploadError
                  ? err
                  : new MediaUploadError("UPLOAD_FAILED", {
                      message: err instanceof Error ? err.message : undefined,
                    });
              options.onError?.(mediaErr, file);
            } finally {
              releaseLocalPreview(tempId);
            }
          })(),
        );
      }
    }

    const otherTasks = otherFiles.map(async file => {
      const uploadId = generateUploadId();
      const label = options.uploadingLabel
        ? options.uploadingLabel(file.name)
        : `Uploading ${file.name}...`;

      dispatchPlaceholderMeta(editor, {
        type: "add",
        id: uploadId,
        pos: initialPos,
        filename: file.name,
        progress: 0,
        label,
      });

      try {
        const result = await uploader(file, {
          noteId: startNoteId,
          shareToken,
          expectedKind: opts?.expectedKind,
          onProgress: progress => {
            updatePlaceholderProgressDom(editor, uploadId, progress);
          },
        });

        if (!isSameEditableNote()) return;

        replacePlaceholderWithNode(editor, uploadId, {
          type: "fileAttachment",
          attrs: {
            attachmentId: result.attachmentId,
            src: result.url,
            filename: result.filename,
            mimeType: result.mimeType,
            size: result.size,
          },
        });
      } catch (err) {
        dispatchPlaceholderMeta(editor, { type: "remove", id: uploadId });
        const mediaErr =
          err instanceof MediaUploadError
            ? err
            : new MediaUploadError("UPLOAD_FAILED", {
                message: err instanceof Error ? err.message : undefined,
              });
        options.onError?.(mediaErr, file);
      }
    });

    await Promise.all([...imageTasks, ...otherTasks]);
  };
}

function createMediaUploadPlugin(
  editor: Editor,
  storage: MediaUploadStorage,
): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: mediaUploadPluginKey,
    state: {
      init() {
        return DecorationSet.empty;
      },
      apply(tr, oldSet) {
        let set = oldSet.map(tr.mapping, tr.doc);
        const meta = tr.getMeta(mediaUploadPluginKey) as
          | MediaUploadMeta
          | undefined;
        if (!meta) return set;

        if (meta.type === "add") {
          const pos = resolveBlockBoundaryPos(tr.doc, meta.pos);
          const spec: PlaceholderSpec = {
            id: meta.id,
            filename: meta.filename,
            progress: meta.progress,
            label: meta.label,
          };
          const widget = Decoration.widget(
            pos,
            () => createPlaceholderDom(spec),
            {
              id: meta.id,
              data: spec,
              side: 1,
              ignoreSelection: true,
            } satisfies DecorationWidgetSpec,
          );
          set = set.add(tr.doc, [widget]);
          return set;
        }

        if (meta.type === "remove") {
          const existing = set.find(
            undefined,
            undefined,
            s => (s as DecorationWidgetSpec | undefined)?.id === meta.id,
          );
          if (existing.length > 0) {
            set = set.remove(existing);
          }
          return set;
        }

        return set;
      },
    },
    props: {
      decorations(state) {
        return this.getState(state);
      },
      handleDrop(view, event, _slice, moved) {
        if (moved || !editor.isEditable) return false;
        if (isInsideMediaUploadDropzone(event.target)) {
          return false;
        }
        const files = Array.from(event.dataTransfer?.files ?? []);
        if (files.length === 0) return false;

        event.preventDefault();
        let dropPos: number | undefined;
        try {
          dropPos = view.posAtCoords({
            left: event.clientX,
            top: event.clientY,
          })?.pos;
        } catch {
          dropPos = undefined;
        }
        const pos = dropPos ?? view.state.selection.from;
        void storage.uploadFiles(files, { pos });
        return true;
      },
      handlePaste(view, event) {
        if (!editor.isEditable) return false;
        const files = extractClipboardFiles(event.clipboardData);
        if (files.length === 0) return false;

        event.preventDefault();
        void storage.uploadFiles(files, { pos: view.state.selection.from });
        return true;
      },
    },
  });
}

export const MediaUploadExtension = Extension.create<
  MediaUploadOptions,
  MediaUploadStorage
>({
  name: "mediaDropPaste",

  addOptions() {
    return {};
  },

  addStorage() {
    return {
      uploadFiles: async () => {},
    };
  },

  addProseMirrorPlugins() {
    this.storage.uploadFiles = createUploadFilesHandler(
      this.editor,
      this.options,
    );
    return [createMediaUploadPlugin(this.editor, this.storage)];
  },
});

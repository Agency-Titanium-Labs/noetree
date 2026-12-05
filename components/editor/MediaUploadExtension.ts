import { mergeAttributes, Node } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";
import type { MediaKind } from "@/lib/editor/mediaConfig";
import type { MediaUploadError, MediaUploader } from "@/lib/editor/mediaUpload";
import MediaUploadNodeView from "./MediaUploadNodeView";

export interface MediaUploadNodeOptions {
  getNoteId?: () => string | undefined;
  getShareToken?: () => string | undefined;
  uploader?: MediaUploader;
  onError?: (error: MediaUploadError, file: File) => void;
  maxFiles?: number;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    mediaUploadNode: {
      setMediaUploadNode: (attrs?: { kind?: MediaKind }) => ReturnType;
    };
  }
}

export const MediaUploadNode = Node.create<MediaUploadNodeOptions>({
  name: "mediaUpload",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,

  addOptions() {
    return {
      maxFiles: 5,
    };
  },

  addAttributes() {
    return {
      kind: {
        default: "image",
        parseHTML: element =>
          element.getAttribute("data-kind") === "file" ? "file" : "image",
        renderHTML: attributes => ({
          "data-kind": attributes.kind === "file" ? "file" : "image",
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="media-upload"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes({ "data-type": "media-upload" }, HTMLAttributes),
    ];
  },

  addCommands() {
    return {
      setMediaUploadNode:
        (attrs?: { kind?: MediaKind }) =>
        ({ commands }) => {
          return commands.insertContent({
            type: this.name,
            attrs: { kind: attrs?.kind === "file" ? "file" : "image" },
          });
        },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(MediaUploadNodeView, {
      stopEvent: ({ event }) => {
        const type = event.type;
        if (
          type === "dragenter" ||
          type === "dragover" ||
          type === "dragleave" ||
          type === "drop"
        ) {
          const types = Array.from(
            (event as DragEvent).dataTransfer?.types ?? [],
          );
          // External file drops belong to the inline MediaUploadNodeView dropzone.
          if (types.includes("Files")) return true;
          return false;
        }
        if (type === "copy" || type === "paste" || type === "cut") {
          return false;
        }
        if (type === "mousedown") {
          const target = event.target;
          if (
            target instanceof Element &&
            target.closest("button, input, select, textarea")
          ) {
            return true;
          }
          return false;
        }
        return true;
      },
    });
  },
});

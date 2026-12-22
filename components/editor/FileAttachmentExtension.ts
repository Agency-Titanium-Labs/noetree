import { mergeAttributes, Node } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";
import FileAttachmentNodeView from "./FileAttachmentNodeView";

export interface FileAttachmentAttrs {
  attachmentId?: string | null;
  src: string;
  filename: string;
  mimeType: string;
  size: number;
}

export interface FileAttachmentOptions {
  shareToken?: string | null;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    fileAttachment: {
      setFileAttachment: (attrs: FileAttachmentAttrs) => ReturnType;
    };
  }
}

export const FileAttachment = Node.create<FileAttachmentOptions>({
  name: "fileAttachment",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,

  addOptions() {
    return {
      shareToken: null,
    };
  },

  addAttributes() {
    return {
      attachmentId: {
        default: null,
        parseHTML: element => element.getAttribute("data-attachment-id"),
        renderHTML: attributes =>
          attributes.attachmentId
            ? { "data-attachment-id": attributes.attachmentId as string }
            : {},
      },
      src: {
        default: "",
        parseHTML: element => element.getAttribute("data-src") || "",
        renderHTML: attributes => ({
          "data-src": (attributes.src as string) || "",
        }),
      },
      filename: {
        default: "",
        parseHTML: element => element.getAttribute("data-filename") || "",
        renderHTML: attributes => ({
          "data-filename": (attributes.filename as string) || "",
        }),
      },
      mimeType: {
        default: "application/octet-stream",
        parseHTML: element =>
          element.getAttribute("data-mime-type") || "application/octet-stream",
        renderHTML: attributes => ({
          "data-mime-type":
            (attributes.mimeType as string) || "application/octet-stream",
        }),
      },
      size: {
        default: 0,
        parseHTML: element => {
          const raw = Number(element.getAttribute("data-size") || 0);
          return Number.isFinite(raw) ? raw : 0;
        },
        renderHTML: attributes => ({
          "data-size": String(Number(attributes.size ?? 0)),
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="file-attachment"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes({ "data-type": "file-attachment" }, HTMLAttributes),
    ];
  },

  addCommands() {
    return {
      setFileAttachment:
        (attrs: FileAttachmentAttrs) =>
        ({ commands }) => {
          return commands.insertContent({
            type: this.name,
            attrs,
          });
        },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(FileAttachmentNodeView);
  },
});

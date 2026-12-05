import Image, { type ImageOptions } from "@tiptap/extension-image";
import { appendMediaQueryParams } from "@/lib/editor/mediaConfig";
import { getLocalPreview } from "@/lib/editor/mediaUpload";

export interface CustomImageOptions extends ImageOptions {
  shareToken?: string | null;
}

export const CustomImage = Image.extend<CustomImageOptions>({
  addOptions() {
    return {
      ...this.parent?.(),
      inline: false,
      allowBase64: false,
      HTMLAttributes: {},
      resize: {
        enabled: true,
        alwaysPreserveAspectRatio: true,
        minWidth: 120,
      },
      shareToken: null,
    };
  },

  addAttributes() {
    return {
      ...this.parent?.(),
      src: {
        default: null,
        renderHTML: attributes => {
          const attachmentId = attributes.attachmentId as
            | string
            | null
            | undefined;
          const localPreview = getLocalPreview(attachmentId);
          if (localPreview) {
            return { src: localPreview };
          }
          const raw = attributes.src as string | null | undefined;
          if (!raw) return {};
          const shareToken = this.options.shareToken ?? undefined;
          return {
            src: shareToken ? appendMediaQueryParams(raw, { shareToken }) : raw,
          };
        },
      },
      attachmentId: {
        default: null,
        parseHTML: element => element.getAttribute("data-attachment-id"),
        renderHTML: attributes => {
          if (!attributes.attachmentId) return {};
          return { "data-attachment-id": attributes.attachmentId as string };
        },
      },
      align: {
        default: "left",
        parseHTML: element => {
          const val = element.getAttribute("data-align");
          return val === "center" || val === "right" || val === "full"
            ? val
            : "left";
        },
        renderHTML: attributes => {
          const val = attributes.align;
          return val === "center" || val === "right" || val === "full"
            ? { "data-align": val }
            : {};
        },
      },
    };
  },
}).configure({
  allowBase64: false,
  shareToken: null,
});

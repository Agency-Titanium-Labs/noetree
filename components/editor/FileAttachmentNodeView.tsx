"use client";

import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import {
  Download,
  ExternalLink,
  FileArchive,
  FileCode,
  FileSpreadsheet,
  FileText,
  Paperclip,
  Trash2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import {
  appendMediaQueryParams,
  formatFileSize,
  getFileExtension,
} from "@/lib/editor/mediaConfig";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { cn } from "@/lib/utils";

function getFileIcon(mimeType: string) {
  const mime = mimeType.toLowerCase();
  if (mime === "text/csv" || mime.includes("spreadsheetml")) {
    return FileSpreadsheet;
  }
  if (mime === "application/zip") {
    return FileArchive;
  }
  if (mime === "application/json") {
    return FileCode;
  }
  if (
    mime === "application/pdf" ||
    mime === "text/plain" ||
    mime === "text/markdown" ||
    mime.includes("wordprocessingml") ||
    mime.includes("presentationml")
  ) {
    return FileText;
  }
  return Paperclip;
}

export default function FileAttachmentNodeView({
  node,
  deleteNode,
  editor,
  extension,
  selected,
}: NodeViewProps) {
  const t = useTranslations("Editor.media");
  const src = (node?.attrs?.src as string) || "";
  const filename = (node?.attrs?.filename as string) || "file";
  const mimeType =
    (node?.attrs?.mimeType as string) || "application/octet-stream";
  const rawSize = Number(node?.attrs?.size ?? 0);
  const size = Number.isFinite(rawSize) && rawSize > 0 ? rawSize : 0;

  const shareToken =
    (extension?.options as { shareToken?: string | null } | undefined)
      ?.shareToken ?? undefined;

  const openUrl = appendMediaQueryParams(src, {
    shareToken: shareToken || undefined,
  });
  const downloadUrl = appendMediaQueryParams(src, {
    shareToken: shareToken || undefined,
    download: true,
  });
  const isPreviewable =
    mimeType === "application/pdf" ||
    mimeType === "text/plain" ||
    mimeType === "text/markdown";

  const isEditable = editor?.isEditable ?? false;
  const Icon = getFileIcon(mimeType);
  const extLabel = getFileExtension(filename);
  const sizeLabel = formatFileSize(size);

  return (
    <NodeViewWrapper
      className="media-node-wrapper my-3 select-none"
      contentEditable={false}
      data-drag-handle=""
    >
      <Item
        role="group"
        aria-label={filename}
        variant="outline"
        size="sm"
        className={cn(
          selected &&
            "ring-2 ring-primary ring-offset-2 ring-offset-background",
        )}
      >
        <ItemMedia variant="icon">
          <Icon />
        </ItemMedia>

        <ItemContent className="min-w-0">
          <ItemTitle className="max-w-full">
            <span className="truncate" title={filename}>
              {filename}
            </span>
          </ItemTitle>
          <ItemDescription className="flex items-center gap-2">
            <Badge variant="secondary">{extLabel}</Badge>
            <span>{sizeLabel}</span>
          </ItemDescription>
        </ItemContent>

        <ItemActions>
          {isPreviewable && openUrl ? (
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              asChild
              aria-label={t("open")}
              title={t("open")}
            >
              <a href={openUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink />
              </a>
            </Button>
          ) : null}

          {downloadUrl ? (
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              asChild
              aria-label={t("download")}
              title={t("download")}
            >
              <a
                href={downloadUrl}
                download={filename}
                rel="noopener noreferrer"
              >
                <Download />
              </a>
            </Button>
          ) : null}

          {isEditable ? (
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              onClick={deleteNode}
              aria-label={t("remove")}
              title={t("remove")}
            >
              <Trash2 />
            </Button>
          ) : null}
        </ItemActions>
      </Item>
    </NodeViewWrapper>
  );
}

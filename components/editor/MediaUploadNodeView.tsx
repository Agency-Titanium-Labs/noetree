"use client";

import { useEffect, useRef, useState } from "react";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { CloudUpload, Paperclip, X } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  FILE_ACCEPT_ATTR,
  IMAGE_ACCEPT_ATTR,
  appendMediaQueryParams,
  formatFileSize,
  validateMediaFile,
  type MediaKind,
} from "@/lib/editor/mediaConfig";
import {
  MediaUploadError,
  preloadImageUrl,
  registerLocalPreview,
  releaseLocalPreview,
  uploadMediaFile,
  type UploadedMediaResult,
} from "@/lib/editor/mediaUpload";
import {
  finalizeUploadedImageNode,
  generatePendingAttachmentId,
  insertBlockNodesAndFocusAfter,
  removeAttachmentNodeById,
} from "@/lib/editor/mediaDropPaste";
import type { MediaUploadNodeOptions } from "./MediaUploadExtension";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardTitle,
} from "@/components/ui/card";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { cn } from "@/lib/utils";

type UploadItem = {
  id: string;
  filename: string;
  size: number;
  progress: number;
  controller: AbortController;
};

function generateLocalId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `up-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function hasFilesTransfer(e: DragEvent): boolean {
  return (
    Array.from(e.dataTransfer?.types ?? []).includes("Files") ||
    (e.dataTransfer?.files?.length ?? 0) > 0
  );
}

function clearProseMirrorDropCursor(editor: NodeViewProps["editor"]): void {
  if (!editor || editor.isDestroyed) return;
  let dom: HTMLElement | undefined;
  try {
    dom = editor.view?.dom;
  } catch {
    return;
  }
  if (!dom) return;
  const EventCtor = typeof DragEvent !== "undefined" ? DragEvent : MouseEvent;
  dom.dispatchEvent(
    new EventCtor("dragleave", { bubbles: false, relatedTarget: null }),
  );
}

export default function MediaUploadNodeView({
  node,
  deleteNode,
  getPos,
  editor,
  extension,
  selected,
}: NodeViewProps) {
  const t = useTranslations("Editor");
  const kind: MediaKind =
    (node?.attrs?.kind as string) === "file" ? "file" : "image";
  const isEditable = editor?.isEditable ?? false;
  const options = (extension?.options ?? {}) as MediaUploadNodeOptions;

  const fileInputRef = useRef<HTMLInputElement>(null);
  const dropzoneRef = useRef<HTMLDivElement>(null);
  const uploadsRef = useRef<UploadItem[]>([]);
  const mountedRef = useRef(true);
  const dragDepthRef = useRef(0);
  const startUploadsRef = useRef<(files: File[]) => Promise<void>>(
    async () => {},
  );

  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const hasActiveUploads = uploads.length > 0;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const item of uploadsRef.current) {
        item.controller.abort();
      }
      uploadsRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (!isEditable || hasActiveUploads) return;
    const el = dropzoneRef.current;
    if (!el) return;

    const handleDragEnter = (e: DragEvent) => {
      if (!hasFilesTransfer(e)) return;
      e.preventDefault();
      e.stopPropagation();
      dragDepthRef.current += 1;
      setIsDragOver(true);
      clearProseMirrorDropCursor(editor);
    };

    const handleDragOver = (e: DragEvent) => {
      if (!hasFilesTransfer(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = "copy";
      }
      setIsDragOver(true);
      clearProseMirrorDropCursor(editor);
    };

    const handleDragLeave = (e: DragEvent) => {
      if (!hasFilesTransfer(e)) return;
      e.stopPropagation();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) {
        setIsDragOver(false);
      }
    };

    const handleDrop = (e: DragEvent) => {
      if (!hasFilesTransfer(e)) return;
      e.preventDefault();
      e.stopPropagation();
      dragDepthRef.current = 0;
      setIsDragOver(false);
      clearProseMirrorDropCursor(editor);
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length > 0) {
        void startUploadsRef.current(files);
      }
    };

    el.addEventListener("dragenter", handleDragEnter);
    el.addEventListener("dragover", handleDragOver);
    el.addEventListener("dragleave", handleDragLeave);
    el.addEventListener("drop", handleDrop);

    return () => {
      el.removeEventListener("dragenter", handleDragEnter);
      el.removeEventListener("dragover", handleDragOver);
      el.removeEventListener("dragleave", handleDragLeave);
      el.removeEventListener("drop", handleDrop);
      dragDepthRef.current = 0;
      setIsDragOver(false);
    };
  }, [isEditable, hasActiveUploads, editor]);

  if (!isEditable) {
    return (
      <NodeViewWrapper className="media-node-wrapper" contentEditable={false} />
    );
  }

  const replaceSelfWithNodes = (
    nodes: Array<Record<string, unknown>>,
    selectionAtStart?: { from: number; to: number } | null,
  ): void => {
    if (!editor || editor.isDestroyed || !editor.isEditable) return;
    const pos = typeof getPos === "function" ? getPos() : undefined;
    if (typeof pos === "number") {
      const sel = editor.state?.selection;
      const userMovedSelection =
        selectionAtStart != null &&
        sel != null &&
        (sel.from !== selectionAtStart.from || sel.to !== selectionAtStart.to);
      if (userMovedSelection) {
        editor.commands.insertContentAt(
          { from: pos, to: pos + node.nodeSize },
          nodes,
          { updateSelection: false },
        );
        return;
      }
      insertBlockNodesAndFocusAfter(editor, pos, nodes, {
        from: pos,
        to: pos + node.nodeSize,
      });
    } else {
      deleteNode();
      editor.chain().focus().insertContent(nodes).run();
    }
  };

  const startUploads = async (rawFiles: File[]) => {
    if (!isEditable || rawFiles.length === 0) return;

    const maxFiles = options.maxFiles ?? 5;
    const bounded = rawFiles.slice(0, maxFiles);
    const validFiles: File[] = [];

    for (const file of bounded) {
      const validation = validateMediaFile(file, kind);
      if (!validation.ok) {
        options.onError?.(
          new MediaUploadError(validation.code, {
            maxBytes: validation.maxBytes,
          }),
          file,
        );
        continue;
      }
      validFiles.push(file);
    }

    if (validFiles.length === 0) return;

    const uploader = options.uploader ?? uploadMediaFile;
    const startNoteId = options.getNoteId?.();
    const shareToken = options.getShareToken?.();

    if (kind === "image") {
      const entries = validFiles.map(file => {
        const tempId = generatePendingAttachmentId();
        const previewUrl =
          typeof URL !== "undefined" &&
          typeof URL.createObjectURL === "function"
            ? URL.createObjectURL(file)
            : undefined;
        if (previewUrl) {
          registerLocalPreview(tempId, previewUrl);
        }
        return { file, tempId };
      });

      replaceSelfWithNodes(
        entries.map(({ file, tempId }) => ({
          type: "image",
          attrs: {
            src: "",
            alt: file.name,
            attachmentId: tempId,
          },
        })),
      );

      await Promise.all(
        entries.map(async ({ file, tempId }) => {
          try {
            const result = await uploader(file, {
              noteId: startNoteId,
              shareToken,
              expectedKind: kind,
            });
            const finalSrc = appendMediaQueryParams(result.url, { shareToken });
            await preloadImageUrl(finalSrc);
            if (
              !editor.isDestroyed &&
              editor.isEditable &&
              (!startNoteId || options.getNoteId?.() === startNoteId)
            ) {
              finalizeUploadedImageNode(editor, tempId, result);
            }
          } catch (err) {
            if (
              !editor.isDestroyed &&
              editor.isEditable &&
              (!startNoteId || options.getNoteId?.() === startNoteId)
            ) {
              removeAttachmentNodeById(editor, tempId);
            }
            const mediaErr =
              err instanceof MediaUploadError
                ? err
                : new MediaUploadError("UPLOAD_FAILED", {
                    message: err instanceof Error ? err.message : undefined,
                  });
            if (mediaErr.code !== "ABORTED") {
              options.onError?.(mediaErr, file);
            }
          } finally {
            releaseLocalPreview(tempId);
          }
        }),
      );
      return;
    }

    const selectionAtStart = editor?.state?.selection
      ? {
          from: editor.state.selection.from,
          to: editor.state.selection.to,
        }
      : null;

    const validEntries = validFiles.map(file => ({
      file,
      item: {
        id: generateLocalId(),
        filename: file.name,
        size: file.size,
        progress: 0,
        controller: new AbortController(),
      } satisfies UploadItem,
    }));

    const nextUploads = validEntries.map(e => e.item);
    uploadsRef.current = nextUploads;
    setUploads(nextUploads);

    const settled = await Promise.allSettled(
      validEntries.map(({ file, item }) =>
        uploader(file, {
          noteId: startNoteId,
          shareToken,
          expectedKind: kind,
          signal: item.controller.signal,
          onProgress: pct => {
            if (!mountedRef.current) return;
            setUploads(prev => {
              const updated = prev.map(u =>
                u.id === item.id ? { ...u, progress: pct } : u,
              );
              uploadsRef.current = updated;
              return updated;
            });
          },
        }),
      ),
    );

    const succeeded: UploadedMediaResult[] = [];
    settled.forEach((res, idx) => {
      if (res.status === "fulfilled") {
        succeeded.push(res.value);
        return;
      }
      const err = res.reason;
      const mediaErr =
        err instanceof MediaUploadError
          ? err
          : new MediaUploadError("UPLOAD_FAILED", {
              message: err instanceof Error ? err.message : undefined,
            });
      if (mediaErr.code !== "ABORTED") {
        options.onError?.(mediaErr, validEntries[idx].file);
      }
    });

    if (!mountedRef.current) return;

    uploadsRef.current = [];
    setUploads([]);

    if (succeeded.length === 0 || editor.isDestroyed || !editor.isEditable) {
      return;
    }

    const content = succeeded.map(r => ({
      type: "fileAttachment",
      attrs: {
        attachmentId: r.attachmentId,
        src: r.url,
        filename: r.filename,
        mimeType: r.mimeType,
        size: r.size,
      },
    }));

    replaceSelfWithNodes(content, selectionAtStart);
  };
  startUploadsRef.current = startUploads;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length > 0) {
      void startUploads(files);
    }
  };

  return (
    <NodeViewWrapper
      className="media-node-wrapper my-4 select-none"
      contentEditable={false}
      data-drag-handle=""
    >
      <input
        ref={fileInputRef}
        type="file"
        accept={kind === "image" ? IMAGE_ACCEPT_ATTR : FILE_ACCEPT_ATTR}
        multiple
        className="sr-only"
        onChange={handleFileChange}
        data-testid="media-upload-input"
      />

      {uploads.length > 0 ? (
        <Card
          className={cn(
            selected &&
              "ring-2 ring-primary ring-offset-2 ring-offset-background",
          )}
        >
          <CardContent>
            <ItemGroup className="gap-2">
              {uploads.map(item => (
                <Item key={item.id} variant="muted" size="sm">
                  <ItemContent className="min-w-0">
                    <ItemTitle className="w-full justify-between">
                      <span className="truncate">{item.filename}</span>
                      <span className="shrink-0 text-muted-foreground">
                        {formatFileSize(item.size)} · {item.progress}%
                      </span>
                    </ItemTitle>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full bg-primary"
                        style={{
                          width: `${Math.max(0, Math.min(100, item.progress))}%`,
                        }}
                      />
                    </div>
                  </ItemContent>
                  <ItemActions>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      onClick={() => item.controller.abort()}
                      aria-label={t("media.cancelUpload")}
                      title={t("media.cancelUpload")}
                    >
                      <X />
                    </Button>
                  </ItemActions>
                </Item>
              ))}
            </ItemGroup>
          </CardContent>
        </Card>
      ) : (
        <Card
          ref={dropzoneRef}
          data-media-upload-dropzone="true"
          role="button"
          tabIndex={0}
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={e => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          className={cn(
            "relative cursor-pointer border-dashed transition-colors",
            isDragOver && "border-primary bg-accent/50",
            selected &&
              "ring-2 ring-primary ring-offset-2 ring-offset-background",
          )}
        >
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            onClick={e => {
              e.stopPropagation();
              deleteNode();
            }}
            aria-label={t("media.remove")}
            title={t("media.remove")}
            className="absolute top-2 right-2"
          >
            <X />
          </Button>

          <CardContent className="flex flex-col items-center gap-2 text-center">
            <ItemMedia variant="icon" className="pointer-events-none">
              {kind === "image" ? <CloudUpload /> : <Paperclip />}
            </ItemMedia>

            <CardTitle className="pointer-events-none">
              {t("media.dropzoneClickOrDrag")}
            </CardTitle>
            <CardDescription className="pointer-events-none">
              {kind === "image" ? t("media.imageHint") : t("media.fileHint")}
            </CardDescription>
          </CardContent>
        </Card>
      )}
    </NodeViewWrapper>
  );
}

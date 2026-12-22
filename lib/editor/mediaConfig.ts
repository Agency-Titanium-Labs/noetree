/**
 * Pure, import-free media attachment configuration, validation, and URL helpers.
 * Matches the private Supabase Storage bucket MIME whitelist and size limits.
 */

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
] as const;

export const ALLOWED_FILE_MIME_TYPES = [
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/json",
  "application/zip",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
] as const;

export const ALLOWED_MEDIA_MIME_TYPES = [
  ...ALLOWED_IMAGE_MIME_TYPES,
  ...ALLOWED_FILE_MIME_TYPES,
] as const;

export const IMAGE_ACCEPT_ATTR =
  "image/jpeg,image/png,image/webp,image/gif,image/avif";

export const FILE_ACCEPT_ATTR =
  ".pdf,.txt,.md,.csv,.json,.zip,.docx,.xlsx,.pptx,application/pdf,text/plain,text/markdown,text/csv,application/json,application/zip";

export const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024;
export const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;

export type MediaKind = "image" | "file";

export type MediaValidationErrorCode =
  | "UNSUPPORTED_TYPE"
  | "FILE_TOO_LARGE"
  | "EMPTY_FILE";

export type MediaUploadErrorCode =
  | MediaValidationErrorCode
  | "BACKEND_NOT_READY"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "UPLOAD_FAILED"
  | "ABORTED";

const SAFE_EXTENSION_TO_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  pdf: "application/pdf",
  txt: "text/plain",
  md: "text/markdown",
  markdown: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  zip: "application/zip",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

const IMAGE_MIME_SET = new Set<string>(ALLOWED_IMAGE_MIME_TYPES);
const FILE_MIME_SET = new Set<string>(ALLOWED_FILE_MIME_TYPES);

/**
 * Resolves a file's MIME type, falling back to safe known extensions when the
 * browser omits `file.type` or sends `application/octet-stream`. Never maps
 * `.svg`, `.html`, or `.js`.
 */
export function resolveMimeType(file: Pick<File, "name" | "type">): string {
  const rawType = file.type.trim().toLowerCase().split(";")[0]?.trim() ?? "";
  if (rawType && rawType !== "application/octet-stream") {
    return rawType;
  }

  const lastDot = file.name.lastIndexOf(".");
  if (lastDot > 0 && lastDot < file.name.length - 1) {
    const ext = file.name.slice(lastDot + 1).toLowerCase();
    return SAFE_EXTENSION_TO_MIME[ext] ?? rawType;
  }

  return rawType;
}

export function isImageMimeType(mime: string): boolean {
  return IMAGE_MIME_SET.has(mime.trim().toLowerCase());
}

export function isFileMimeType(mime: string): boolean {
  return FILE_MIME_SET.has(mime.trim().toLowerCase());
}

export function isAllowedMediaMimeType(mime: string): boolean {
  const normalized = mime.trim().toLowerCase();
  return IMAGE_MIME_SET.has(normalized) || FILE_MIME_SET.has(normalized);
}

export type MediaValidationResult =
  | { ok: true; kind: MediaKind; mimeType: string }
  | { ok: false; code: MediaValidationErrorCode; maxBytes?: number };

export function validateMediaFile(
  file: Pick<File, "name" | "size" | "type">,
  expectedKind: MediaKind | "any" = "any",
): MediaValidationResult {
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, code: "EMPTY_FILE" };
  }

  const mimeType = resolveMimeType(file);
  let kind: MediaKind | null = null;
  if (isImageMimeType(mimeType)) {
    kind = "image";
  } else if (isFileMimeType(mimeType)) {
    kind = "file";
  }

  if (!kind) {
    return { ok: false, code: "UNSUPPORTED_TYPE" };
  }

  if (expectedKind === "image" && kind !== "image") {
    return { ok: false, code: "UNSUPPORTED_TYPE" };
  }

  const maxBytes =
    kind === "image" ? MAX_IMAGE_SIZE_BYTES : MAX_FILE_SIZE_BYTES;
  if (file.size > maxBytes) {
    return { ok: false, code: "FILE_TOO_LARGE", maxBytes };
  }

  return { ok: true, kind, mimeType };
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"] as const;
  let value = bytes;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx++;
  }
  const formatted =
    unitIdx === 0 || value >= 10 ? Math.round(value) : value.toFixed(1);
  return `${formatted} ${units[unitIdx]}`;
}

export function getFileExtension(filename: string): string {
  const clean = filename.trim();
  const lastDot = clean.lastIndexOf(".");
  if (lastDot <= 0 || lastDot >= clean.length - 1) {
    return "FILE";
  }
  return clean
    .slice(lastDot + 1)
    .toUpperCase()
    .slice(0, 8);
}

export function buildAttachmentUrl(
  attachmentId: string,
  opts?: { download?: boolean; shareToken?: string },
): string {
  const base = `/api/files/${encodeURIComponent(attachmentId)}`;
  return appendMediaQueryParams(base, opts);
}

export function appendMediaQueryParams(
  src: string,
  opts?: { download?: boolean; shareToken?: string },
): string {
  if (!src || !src.startsWith("/api/files/")) {
    return src;
  }

  const [pathPart, existingQuery = ""] = src.split("?", 2);
  const params = new URLSearchParams(existingQuery);
  if (opts?.download) {
    params.set("download", "1");
  }
  if (opts?.shareToken) {
    params.set("token", opts.shareToken);
  }
  const query = params.toString();
  return query ? `${pathPart}?${query}` : pathPart;
}

export const MEDIA_UPLOAD_DROPZONE_SELECTOR = "[data-media-upload-dropzone]";

export function isInsideMediaUploadDropzone(
  target: EventTarget | null,
): boolean {
  if (!target || typeof Element === "undefined") return false;
  if (target instanceof Element) {
    return Boolean(target.closest(MEDIA_UPLOAD_DROPZONE_SELECTOR));
  }
  if (typeof Node !== "undefined" && target instanceof Node) {
    return Boolean(
      target.parentElement?.closest(MEDIA_UPLOAD_DROPZONE_SELECTOR),
    );
  }
  return false;
}

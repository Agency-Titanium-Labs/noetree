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

export const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024;
export const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;
export const MAX_FILENAME_LENGTH = 255;
export const MAX_STORAGE_PATH_LENGTH = 512;
export const PENDING_UPLOAD_TTL_MS = 2 * 60 * 60 * 1000;

const IMAGE_MIME_SET = new Set<string>(ALLOWED_IMAGE_MIME_TYPES);
const FILE_MIME_SET = new Set<string>(ALLOWED_FILE_MIME_TYPES);
const SAFE_STORAGE_PATH_RE = /^[a-zA-Z0-9/._-]+$/;

export type AttachmentValidationErrorCode =
  | "BAD_REQUEST"
  | "UNSUPPORTED_TYPE"
  | "FILE_TOO_LARGE";

export type AttachmentValidationResult =
  | {
      ok: true;
      kind: "image" | "file";
      mimeType: string;
      filename: string;
      storagePath: string;
    }
  | { ok: false; code: AttachmentValidationErrorCode };

export function validateAttachmentMeta(args: {
  filename: string;
  mimeType: string;
  size: number;
  storagePath: string;
}): AttachmentValidationResult {
  const filename = args.filename.trim();
  if (!filename || filename.length > MAX_FILENAME_LENGTH) {
    return { ok: false, code: "BAD_REQUEST" };
  }

  const storagePath = args.storagePath.trim();
  if (
    !storagePath ||
    storagePath.length > MAX_STORAGE_PATH_LENGTH ||
    storagePath.startsWith("/") ||
    storagePath.includes("..") ||
    !SAFE_STORAGE_PATH_RE.test(storagePath)
  ) {
    return { ok: false, code: "BAD_REQUEST" };
  }

  const mimeType = args.mimeType.trim().toLowerCase();
  let kind: "image" | "file" | null = null;
  if (IMAGE_MIME_SET.has(mimeType)) {
    kind = "image";
  } else if (FILE_MIME_SET.has(mimeType)) {
    kind = "file";
  }
  if (!kind) {
    return { ok: false, code: "UNSUPPORTED_TYPE" };
  }

  if (!Number.isFinite(args.size) || args.size <= 0) {
    return { ok: false, code: "BAD_REQUEST" };
  }

  const maxBytes =
    kind === "image" ? MAX_IMAGE_SIZE_BYTES : MAX_FILE_SIZE_BYTES;
  if (args.size > maxBytes) {
    return { ok: false, code: "FILE_TOO_LARGE" };
  }

  return {
    ok: true,
    kind,
    mimeType,
    filename,
    storagePath,
  };
}

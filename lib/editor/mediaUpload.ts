import {
  buildAttachmentUrl,
  formatFileSize,
  validateMediaFile,
  type MediaKind,
  type MediaUploadErrorCode,
} from "./mediaConfig";

export type UploadedMediaResult = {
  attachmentId: string;
  url: string;
  filename: string;
  mimeType: string;
  size: number;
  kind: MediaKind;
};

export type MediaUploadContext = {
  noteId?: string;
  shareToken?: string;
  expectedKind?: MediaKind | "any";
  signal?: AbortSignal;
  onProgress?: (percent: number) => void;
};

const localPreviewUrls = new Map<string, string>();

export function registerLocalPreview(key: string, blobUrl: string): void {
  const prev = localPreviewUrls.get(key);
  if (
    prev &&
    prev !== blobUrl &&
    typeof URL !== "undefined" &&
    typeof URL.revokeObjectURL === "function"
  ) {
    URL.revokeObjectURL(prev);
  }
  localPreviewUrls.set(key, blobUrl);
}

export function getLocalPreview(
  key: string | null | undefined,
): string | undefined {
  if (!key) return undefined;
  return localPreviewUrls.get(key);
}

export function releaseLocalPreview(key: string): void {
  const blobUrl = localPreviewUrls.get(key);
  if (!blobUrl) return;
  localPreviewUrls.delete(key);
  if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
    URL.revokeObjectURL(blobUrl);
  }
}

export type MediaUploader = (
  file: File,
  context: MediaUploadContext,
) => Promise<UploadedMediaResult>;

export class MediaUploadError extends Error {
  readonly code: MediaUploadErrorCode;
  readonly maxBytes?: number;

  constructor(
    code: MediaUploadErrorCode,
    opts?: { maxBytes?: number; message?: string },
  ) {
    super(opts?.message ?? code);
    this.name = "MediaUploadError";
    this.code = code;
    this.maxBytes = opts?.maxBytes;
  }
}

export function getMediaErrorMessage(
  error: MediaUploadError,
  translate: (code: string, values?: { max: string }) => string,
): string | null {
  if (error.code === "ABORTED") return null;
  if (error.code === "FILE_TOO_LARGE") {
    return translate("FILE_TOO_LARGE", {
      max: formatFileSize(error.maxBytes ?? 0),
    });
  }
  return translate(error.code);
}

function mapHttpStatusToErrorCode(status: number): MediaUploadErrorCode {
  if (status === 404 || status === 501 || status === 503) {
    return "BACKEND_NOT_READY";
  }
  if (status === 401) return "UNAUTHENTICATED";
  if (status === 403) return "FORBIDDEN";
  if (status === 413) return "FILE_TOO_LARGE";
  if (status === 415) return "UNSUPPORTED_TYPE";
  return "UPLOAD_FAILED";
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException || error instanceof Error) &&
    error.name === "AbortError"
  );
}

function putFileWithProgress(
  uploadUrl: string,
  file: File,
  mimeType: string,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new MediaUploadError("ABORTED"));
      return;
    }

    const xhr = new XMLHttpRequest();
    let settled = false;

    const cleanup = () => {
      signal?.removeEventListener("abort", handleAbort);
    };

    const fail = (err: MediaUploadError) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const handleAbort = () => {
      xhr.abort();
      fail(new MediaUploadError("ABORTED"));
    };

    signal?.addEventListener("abort", handleAbort, { once: true });

    xhr.open("PUT", uploadUrl, true);
    xhr.setRequestHeader("Content-Type", mimeType);

    xhr.upload.onprogress = event => {
      if (!event.lengthComputable || event.total <= 0) return;
      const percent = Math.max(
        0,
        Math.min(100, Math.round((event.loaded / event.total) * 100)),
      );
      onProgress?.(percent);
    };

    xhr.onload = () => {
      if (settled) return;
      if (xhr.status >= 200 && xhr.status < 300) {
        settled = true;
        cleanup();
        onProgress?.(100);
        resolve();
        return;
      }
      fail(new MediaUploadError(mapHttpStatusToErrorCode(xhr.status)));
    };

    xhr.onerror = () => {
      fail(new MediaUploadError("UPLOAD_FAILED"));
    };

    xhr.onabort = () => {
      fail(new MediaUploadError("ABORTED"));
    };

    xhr.send(file);
  });
}

type UploadUrlResponse = {
  attachmentId: string;
  uploadUrl: string;
  url?: string;
};

type ConfirmResponse = Partial<UploadedMediaResult>;

/**
 * Signed 3-step upload flow:
 * 1. Request a short-lived signed upload URL from `/api/files/upload-url`.
 * 2. PUT the file binary directly to Supabase Storage with progress tracking.
 * 3. Confirm the attachment metadata via `/api/files/confirm`.
 */
export const uploadMediaFile: MediaUploader = async (file, context) => {
  const validation = validateMediaFile(file, context.expectedKind);
  if (!validation.ok) {
    throw new MediaUploadError(validation.code, {
      maxBytes: validation.maxBytes,
    });
  }

  const { kind, mimeType } = validation;

  let initRes: Response;
  try {
    initRes = await fetch("/api/files/upload-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        noteId: context.noteId,
        shareToken: context.shareToken,
        filename: file.name,
        mimeType,
        size: file.size,
      }),
      signal: context.signal,
    });
  } catch (err) {
    if (isAbortError(err)) throw new MediaUploadError("ABORTED");
    throw new MediaUploadError("UPLOAD_FAILED");
  }

  if (!initRes.ok) {
    throw new MediaUploadError(mapHttpStatusToErrorCode(initRes.status));
  }

  let initData: UploadUrlResponse;
  try {
    initData = (await initRes.json()) as UploadUrlResponse;
  } catch {
    throw new MediaUploadError("UPLOAD_FAILED");
  }

  if (!initData?.attachmentId || !initData?.uploadUrl) {
    throw new MediaUploadError("UPLOAD_FAILED");
  }

  await putFileWithProgress(
    initData.uploadUrl,
    file,
    mimeType,
    context.onProgress,
    context.signal,
  );

  let confirmRes: Response;
  try {
    confirmRes = await fetch("/api/files/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        attachmentId: initData.attachmentId,
        noteId: context.noteId,
        shareToken: context.shareToken,
      }),
      signal: context.signal,
    });
  } catch (err) {
    if (isAbortError(err)) throw new MediaUploadError("ABORTED");
    throw new MediaUploadError("UPLOAD_FAILED");
  }

  if (!confirmRes.ok) {
    throw new MediaUploadError(mapHttpStatusToErrorCode(confirmRes.status));
  }

  let confirmed: ConfirmResponse = {};
  try {
    confirmed = (await confirmRes.json()) as ConfirmResponse;
  } catch {
    confirmed = {};
  }

  return {
    attachmentId: confirmed.attachmentId ?? initData.attachmentId,
    url:
      confirmed.url ??
      initData.url ??
      buildAttachmentUrl(initData.attachmentId),
    filename: confirmed.filename ?? file.name,
    mimeType: confirmed.mimeType ?? mimeType,
    size: confirmed.size ?? file.size,
    kind: confirmed.kind ?? kind,
  };
};

export function preloadImageUrl(url: string, timeoutMs = 5000): Promise<void> {
  if (
    !url ||
    typeof window === "undefined" ||
    typeof window.Image !== "function" ||
    (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent))
  ) {
    return Promise.resolve();
  }
  return new Promise(resolve => {
    const img = new window.Image();
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    img.onload = done;
    img.onerror = done;
    img.src = url;
  });
}

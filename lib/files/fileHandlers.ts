import { ConvexError } from "convex/values";
import { buildAttachmentUrl, validateMediaFile } from "../editor/mediaConfig";
import {
  buildStoragePath,
  type SupabaseStorageClient,
} from "../storage/supabaseStorage";

export type AttachmentRecord = {
  attachmentId: string;
  storagePath: string;
  filename: string;
  mimeType: string;
  size: number;
  kind: "image" | "file";
};

export interface FileConvexClient {
  createPendingUpload: (args: {
    noteId?: string;
    shareToken?: string;
    storagePath: string;
    filename: string;
    mimeType: string;
    size: number;
  }) => Promise<{
    attachmentId: string;
    noteId: string;
    storagePath: string;
    kind: "image" | "file";
  }>;
  confirmUpload: (args: { attachmentId: string }) => Promise<AttachmentRecord>;
  getAuthorizedAttachment: (args: {
    attachmentId: string;
    shareToken?: string;
  }) => Promise<AttachmentRecord | null>;
}

export interface FileRouteDeps {
  getAuth: () => Promise<{ userId: string | null; token: string | null }>;
  createConvexClient: (token: string | null) => FileConvexClient;
  getStorage: () => SupabaseStorageClient | null;
  generateUuid?: () => string;
}

const KNOWN_ERROR_CODES = new Set([
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "BAD_REQUEST",
  "UNSUPPORTED_TYPE",
  "FILE_TOO_LARGE",
]);

function extractConvexErrorCode(err: unknown): string | null {
  if (err instanceof ConvexError && typeof err.data === "string") {
    return err.data;
  }
  if (err && typeof err === "object" && "data" in err) {
    const data = (err as { data?: unknown }).data;
    if (typeof data === "string") return data;
  }
  if (err instanceof Error) {
    for (const code of KNOWN_ERROR_CODES) {
      if (err.message.includes(code)) return code;
    }
  }
  return null;
}

function mapUploadConvexError(err: unknown): Response {
  const code = extractConvexErrorCode(err);
  if (code === "UNAUTHENTICATED") {
    return Response.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  }
  // Never return 404 from upload/confirm routes: frontend maps 404 to BACKEND_NOT_READY.
  if (code === "FORBIDDEN" || code === "NOT_FOUND") {
    return Response.json({ error: "FORBIDDEN" }, { status: 403 });
  }
  if (code === "UNSUPPORTED_TYPE") {
    return Response.json({ error: "UNSUPPORTED_TYPE" }, { status: 415 });
  }
  if (code === "FILE_TOO_LARGE") {
    return Response.json({ error: "FILE_TOO_LARGE" }, { status: 413 });
  }
  if (code === "BAD_REQUEST") {
    return Response.json({ error: "BAD_REQUEST" }, { status: 400 });
  }
  console.error(
    "[api/files] Unexpected Convex error:",
    err instanceof Error ? err.message : err,
  );
  return Response.json({ error: "UPLOAD_FAILED" }, { status: 500 });
}

export async function handleCreateUploadUrl(
  req: Request,
  deps: FileRouteDeps,
): Promise<Response> {
  const storage = deps.getStorage();
  if (!storage) {
    return Response.json({ error: "BACKEND_NOT_READY" }, { status: 503 });
  }

  const { userId, token } = await deps.getAuth();
  if (!userId || !token) {
    return Response.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return Response.json({ error: "BAD_REQUEST" }, { status: 400 });
  }

  if (!rawBody || typeof rawBody !== "object") {
    return Response.json({ error: "BAD_REQUEST" }, { status: 400 });
  }

  const body = rawBody as Record<string, unknown>;
  const filename = typeof body.filename === "string" ? body.filename : "";
  const mimeType = typeof body.mimeType === "string" ? body.mimeType : "";
  const size = typeof body.size === "number" ? body.size : NaN;
  const noteId =
    typeof body.noteId === "string" && body.noteId.trim() !== ""
      ? body.noteId.trim()
      : undefined;
  const shareToken =
    typeof body.shareToken === "string" && body.shareToken.trim() !== ""
      ? body.shareToken.trim()
      : undefined;

  if (!filename.trim()) {
    return Response.json({ error: "BAD_REQUEST" }, { status: 400 });
  }

  const validation = validateMediaFile({
    name: filename,
    size,
    type: mimeType,
  });
  if (!validation.ok) {
    if (validation.code === "EMPTY_FILE") {
      return Response.json({ error: "BAD_REQUEST" }, { status: 400 });
    }
    if (validation.code === "UNSUPPORTED_TYPE") {
      return Response.json({ error: "UNSUPPORTED_TYPE" }, { status: 415 });
    }
    return Response.json({ error: "FILE_TOO_LARGE" }, { status: 413 });
  }

  const uuid = (deps.generateUuid ?? (() => crypto.randomUUID()))();
  const storagePath = buildStoragePath({
    prefix: storage.prefix,
    ownerSegment: userId,
    uuid,
    filename: filename.trim(),
    mimeType: validation.mimeType,
  });

  let pending: {
    attachmentId: string;
    noteId: string;
    storagePath: string;
    kind: "image" | "file";
  };
  try {
    pending = await deps.createConvexClient(token).createPendingUpload({
      noteId,
      shareToken,
      storagePath,
      filename: filename.trim(),
      mimeType: validation.mimeType,
      size,
    });
  } catch (err) {
    return mapUploadConvexError(err);
  }

  try {
    const { uploadUrl } = await storage.createSignedUploadUrl(
      pending.storagePath,
    );
    return Response.json(
      {
        attachmentId: pending.attachmentId,
        uploadUrl,
        url: buildAttachmentUrl(pending.attachmentId),
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error(
      "Failed to create Supabase signed upload URL:",
      err instanceof Error ? err.message : "unknown error",
    );
    return Response.json({ error: "UPLOAD_FAILED" }, { status: 502 });
  }
}

export async function handleConfirmUpload(
  req: Request,
  deps: FileRouteDeps,
): Promise<Response> {
  const storage = deps.getStorage();
  if (!storage) {
    return Response.json({ error: "BACKEND_NOT_READY" }, { status: 503 });
  }

  const { userId, token } = await deps.getAuth();
  if (!userId || !token) {
    return Response.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return Response.json({ error: "BAD_REQUEST" }, { status: 400 });
  }

  if (!rawBody || typeof rawBody !== "object") {
    return Response.json({ error: "BAD_REQUEST" }, { status: 400 });
  }

  const attachmentId =
    typeof (rawBody as Record<string, unknown>).attachmentId === "string"
      ? ((rawBody as Record<string, unknown>).attachmentId as string).trim()
      : "";
  if (!attachmentId) {
    return Response.json({ error: "BAD_REQUEST" }, { status: 400 });
  }

  try {
    const confirmed = await deps
      .createConvexClient(token)
      .confirmUpload({ attachmentId });

    return Response.json(
      {
        attachmentId: confirmed.attachmentId,
        url: buildAttachmentUrl(confirmed.attachmentId),
        filename: confirmed.filename,
        mimeType: confirmed.mimeType,
        size: confirmed.size,
        kind: confirmed.kind,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return mapUploadConvexError(err);
  }
}

const INLINE_SAFE_FILE_MIMES = new Set([
  "application/pdf",
  "text/plain",
  "text/markdown",
]);

export async function handleGetAttachment(
  req: Request,
  attachmentId: string,
  deps: FileRouteDeps,
): Promise<Response> {
  const storage = deps.getStorage();
  if (!storage) {
    return Response.json({ error: "BACKEND_NOT_READY" }, { status: 503 });
  }

  const cleanId = attachmentId.trim();
  if (!cleanId) {
    return Response.json({ error: "NOT_FOUND" }, { status: 404 });
  }

  const reqUrl = new URL(req.url);
  const shareToken = reqUrl.searchParams.get("token")?.trim() || undefined;
  const downloadParam = reqUrl.searchParams.get("download");
  const explicitDownload = downloadParam === "1" || downloadParam === "true";

  let token: string | null = null;
  try {
    const authResult = await deps.getAuth();
    token = authResult.token;
  } catch {
    token = null;
  }

  const att = await deps
    .createConvexClient(token)
    .getAuthorizedAttachment({ attachmentId: cleanId, shareToken });

  if (!att) {
    return Response.json(
      { error: "NOT_FOUND" },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }

  const shouldForceDownload =
    explicitDownload ||
    (att.kind === "file" && !INLINE_SAFE_FILE_MIMES.has(att.mimeType));

  try {
    const { signedUrl } = await storage.createSignedReadUrl(att.storagePath, {
      expiresIn: 300,
      download: shouldForceDownload ? att.filename : undefined,
    });

    return new Response(null, {
      status: 302,
      headers: {
        Location: signedUrl,
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch (err) {
    console.error(
      "Failed to create Supabase signed read URL:",
      err instanceof Error ? err.message : "unknown error",
    );
    return Response.json({ error: "STORAGE_ERROR" }, { status: 502 });
  }
}

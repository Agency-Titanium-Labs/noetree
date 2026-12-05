export type SupabaseStorageConfig = {
  url: string;
  serviceKey: string;
  bucket: string;
  prefix: string;
};

export type SupabaseStorageClient = {
  bucket: string;
  prefix: string;
  createSignedUploadUrl: (
    storagePath: string,
  ) => Promise<{ uploadUrl: string }>;
  createSignedReadUrl: (
    storagePath: string,
    opts?: { expiresIn?: number; download?: string | boolean },
  ) => Promise<{ signedUrl: string }>;
};

const SAFE_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "webp",
  "gif",
  "avif",
  "pdf",
  "txt",
  "md",
  "markdown",
  "csv",
  "json",
  "zip",
  "docx",
  "xlsx",
  "pptx",
]);

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "application/pdf": "pdf",
  "text/plain": "txt",
  "text/markdown": "md",
  "text/csv": "csv",
  "application/json": "json",
  "application/zip": "zip",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation":
    "pptx",
};

export function readSupabaseStorageConfig(
  env: Record<string, string | undefined> = process.env,
): SupabaseStorageConfig | null {
  const rawUrl = env.SUPABASE_URL?.trim() ?? "";
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";
  const bucket = env.SUPABASE_STORAGE_BUCKET?.trim() ?? "";
  const rawPrefix = env.SUPABASE_STORAGE_PREFIX?.trim() ?? "";

  if (!rawUrl || !serviceKey || !bucket) {
    return null;
  }

  const url = rawUrl
    .replace(/\/+$/, "")
    .replace(/\/rest\/v1$/i, "")
    .replace(/\/+$/, "");
  const prefix = rawPrefix.replace(/^\/+|\/+$/g, "");

  return { url, serviceKey, bucket, prefix };
}

/**
 * Supabase's opaque secret keys (`sb_secret_...`) are NOT JWTs and fail JWT
 * verification if passed in `Authorization: Bearer`. Only legacy JWT keys
 * (`eyJ...`) belong in both `apikey` and `Authorization`.
 */
export function buildSupabaseHeaders(
  serviceKey: string,
): Record<string, string> {
  const key = serviceKey.trim();
  const headers: Record<string, string> = {
    apikey: key,
  };
  if (!key.startsWith("sb_")) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

export function encodeStoragePath(storagePath: string): string {
  return storagePath
    .split("/")
    .filter(Boolean)
    .map(segment => encodeURIComponent(segment))
    .join("/");
}

export function buildStoragePath(args: {
  prefix: string;
  ownerSegment: string;
  uuid: string;
  filename: string;
  mimeType: string;
}): string {
  const cleanPrefix = args.prefix.trim().replace(/^\/+|\/+$/g, "");
  const cleanOwner =
    args.ownerSegment
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 128) || "user";
  const cleanUuid =
    args.uuid.trim().replace(/[^a-zA-Z0-9_-]/g, "") || String(Date.now());

  const dotIdx = args.filename.lastIndexOf(".");
  const rawExt =
    dotIdx > 0 && dotIdx < args.filename.length - 1
      ? args.filename.slice(dotIdx + 1).toLowerCase()
      : "";
  const ext = SAFE_EXTENSIONS.has(rawExt)
    ? rawExt
    : (MIME_TO_EXT[args.mimeType.trim().toLowerCase()] ?? "bin");

  return [cleanPrefix, cleanOwner, `${cleanUuid}.${ext}`]
    .filter(Boolean)
    .join("/");
}

export function sanitizeDownloadFilename(filename: string): string {
  const cleaned = filename
    .replace(/[\u0000-\u001f\u007f/\\"']/g, "_")
    .trim()
    .slice(0, 200);
  return cleaned || "download";
}

function resolveStorageUrl(baseUrl: string, rawPath: string): string {
  if (rawPath.startsWith("http://") || rawPath.startsWith("https://")) {
    return rawPath;
  }
  if (rawPath.startsWith("/storage/v1/")) {
    return `${baseUrl}${rawPath}`;
  }
  if (rawPath.startsWith("/")) {
    return `${baseUrl}/storage/v1${rawPath}`;
  }
  return `${baseUrl}/storage/v1/${rawPath}`;
}

export function createSupabaseStorageClient(
  config: SupabaseStorageConfig,
  fetchImpl: typeof fetch = fetch,
): SupabaseStorageClient {
  return {
    bucket: config.bucket,
    prefix: config.prefix,

    async createSignedUploadUrl(storagePath: string) {
      const endpoint = `${config.url}/storage/v1/object/upload/sign/${encodeURIComponent(config.bucket)}/${encodeStoragePath(storagePath)}`;
      const res = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          ...buildSupabaseHeaders(config.serviceKey),
          "Content-Type": "application/json",
        },
        body: "{}",
      });

      if (!res.ok) {
        throw new Error(`Supabase signed upload URL failed (${res.status})`);
      }

      const data = (await res.json()) as {
        url?: string;
        signedURL?: string;
        signedUrl?: string;
      };
      const rawUrl = data.url ?? data.signedURL ?? data.signedUrl;
      if (!rawUrl) {
        throw new Error("Supabase signed upload URL missing in response");
      }

      return { uploadUrl: resolveStorageUrl(config.url, rawUrl) };
    },

    async createSignedReadUrl(
      storagePath: string,
      opts?: { expiresIn?: number; download?: string | boolean },
    ) {
      const expiresIn = opts?.expiresIn ?? 300;
      const endpoint = `${config.url}/storage/v1/object/sign/${encodeURIComponent(config.bucket)}/${encodeStoragePath(storagePath)}`;
      const res = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          ...buildSupabaseHeaders(config.serviceKey),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ expiresIn }),
      });

      if (!res.ok) {
        throw new Error(`Supabase signed read URL failed (${res.status})`);
      }

      const data = (await res.json()) as {
        signedUrl?: string;
        signedURL?: string;
        url?: string;
      };
      const rawUrl = data.signedUrl ?? data.signedURL ?? data.url;
      if (!rawUrl) {
        throw new Error("Supabase signed read URL missing in response");
      }

      const resolved = new URL(resolveStorageUrl(config.url, rawUrl));
      if (opts?.download) {
        resolved.searchParams.set(
          "download",
          typeof opts.download === "string"
            ? sanitizeDownloadFilename(opts.download)
            : "",
        );
      }

      return { signedUrl: resolved.toString() };
    },
  };
}

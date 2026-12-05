// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  buildStoragePath,
  buildSupabaseHeaders,
  createSupabaseStorageClient,
  encodeStoragePath,
  readSupabaseStorageConfig,
  sanitizeDownloadFilename,
} from "./supabaseStorage";

describe("supabaseStorage", () => {
  describe("readSupabaseStorageConfig", () => {
    it("returns null when any required env var is missing", () => {
      expect(readSupabaseStorageConfig({})).toBeNull();
      expect(
        readSupabaseStorageConfig({
          SUPABASE_URL: "https://proj.supabase.co",
          SUPABASE_SERVICE_ROLE_KEY: "sb_secret_123",
        }),
      ).toBeNull();
    });

    it("strips trailing slashes and accidental /rest/v1 suffix from SUPABASE_URL", () => {
      expect(
        readSupabaseStorageConfig({
          SUPABASE_URL: "https://proj.supabase.co/rest/v1/",
          SUPABASE_SERVICE_ROLE_KEY: "sb_secret_123",
          SUPABASE_STORAGE_BUCKET: "noetree-private",
          SUPABASE_STORAGE_PREFIX: "/dev/",
        }),
      ).toEqual({
        url: "https://proj.supabase.co",
        serviceKey: "sb_secret_123",
        bucket: "noetree-private",
        prefix: "dev",
      });
    });
  });

  describe("buildSupabaseHeaders", () => {
    it("sends only apikey for opaque sb_secret_ keys (never Authorization Bearer)", () => {
      const headers = buildSupabaseHeaders("sb_secret_abc123");
      expect(headers).toEqual({ apikey: "sb_secret_abc123" });
      expect(headers.Authorization).toBeUndefined();
    });

    it("sends both apikey and Authorization Bearer for legacy JWT keys", () => {
      const jwt = "eyJhbGciOiJIUzI1NiJ9.payload.sig";
      expect(buildSupabaseHeaders(jwt)).toEqual({
        apikey: jwt,
        Authorization: `Bearer ${jwt}`,
      });
    });
  });

  describe("path and filename helpers", () => {
    it("encodes each path segment without encoding slashes", () => {
      expect(encodeStoragePath("dev/user_1/file name.png")).toBe(
        "dev/user_1/file%20name.png",
      );
    });

    it("builds safe storage paths using prefix, sanitized owner, uuid, and safe ext", () => {
      expect(
        buildStoragePath({
          prefix: "/dev/",
          ownerSegment: "user|123/abc",
          uuid: "uuid-999",
          filename: "../weird name.pdf",
          mimeType: "application/pdf",
        }),
      ).toBe("dev/user_123_abc/uuid-999.pdf");

      expect(
        buildStoragePath({
          prefix: "",
          ownerSegment: "user_1",
          uuid: "uuid-1",
          filename: "evil.svg",
          mimeType: "image/png",
        }),
      ).toBe("user_1/uuid-1.png");
    });

    it("sanitizes download filenames", () => {
      expect(sanitizeDownloadFilename('../../bad\n"file".pdf')).toBe(
        ".._.._bad__file_.pdf",
      );
      expect(sanitizeDownloadFilename("   ")).toBe("download");
    });
  });

  describe("createSupabaseStorageClient", () => {
    it("creates signed upload URL and resolves relative storage path", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            url: "/object/upload/sign/noetree-private/dev/u1/abc.png?token=up_tok",
            token: "up_tok",
          }),
          { status: 200 },
        ),
      );

      const client = createSupabaseStorageClient(
        {
          url: "https://proj.supabase.co",
          serviceKey: "sb_secret_xyz",
          bucket: "noetree-private",
          prefix: "dev",
        },
        fetchMock,
      );

      const out = await client.createSignedUploadUrl("dev/u1/abc.png");

      expect(out.uploadUrl).toBe(
        "https://proj.supabase.co/storage/v1/object/upload/sign/noetree-private/dev/u1/abc.png?token=up_tok",
      );
      expect(fetchMock).toHaveBeenCalledWith(
        "https://proj.supabase.co/storage/v1/object/upload/sign/noetree-private/dev/u1/abc.png",
        expect.objectContaining({
          method: "POST",
          headers: {
            apikey: "sb_secret_xyz",
            "Content-Type": "application/json",
          },
          body: "{}",
        }),
      );
    });

    it("creates signed read URL (supporting signedURL & signedUrl) and appends download param", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            signedURL:
              "/object/sign/noetree-private/dev/u1/spec.pdf?token=read_tok",
          }),
          { status: 200 },
        ),
      );

      const client = createSupabaseStorageClient(
        {
          url: "https://proj.supabase.co",
          serviceKey: "sb_secret_xyz",
          bucket: "noetree-private",
          prefix: "dev",
        },
        fetchMock,
      );

      const out = await client.createSignedReadUrl("dev/u1/spec.pdf", {
        expiresIn: 120,
        download: "spec.pdf",
      });

      expect(out.signedUrl).toBe(
        "https://proj.supabase.co/storage/v1/object/sign/noetree-private/dev/u1/spec.pdf?token=read_tok&download=spec.pdf",
      );
      expect(fetchMock).toHaveBeenCalledWith(
        "https://proj.supabase.co/storage/v1/object/sign/noetree-private/dev/u1/spec.pdf",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ expiresIn: 120 }),
        }),
      );
    });
  });
});

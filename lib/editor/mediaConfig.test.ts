import { describe, expect, it } from "vitest";
import {
  MAX_FILE_SIZE_BYTES,
  MAX_IMAGE_SIZE_BYTES,
  appendMediaQueryParams,
  buildAttachmentUrl,
  formatFileSize,
  getFileExtension,
  isAllowedMediaMimeType,
  resolveMimeType,
  validateMediaFile,
} from "./mediaConfig";

describe("mediaConfig", () => {
  describe("resolveMimeType", () => {
    it("uses explicit non-octet MIME types lowercased", () => {
      expect(
        resolveMimeType({ name: "pic.PNG", type: "IMAGE/PNG; charset=utf-8" }),
      ).toBe("image/png");
    });

    it("falls back to extension for safe files when type is empty or octet-stream", () => {
      expect(resolveMimeType({ name: "notes.md", type: "" })).toBe(
        "text/markdown",
      );
      expect(
        resolveMimeType({
          name: "sheet.xlsx",
          type: "application/octet-stream",
        }),
      ).toBe(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
    });

    it("never maps dangerous extensions like svg or html", () => {
      expect(resolveMimeType({ name: "icon.svg", type: "" })).toBe("");
      expect(resolveMimeType({ name: "page.html", type: "" })).toBe("");
      expect(resolveMimeType({ name: "script.js", type: "" })).toBe("");
    });
  });

  describe("isAllowedMediaMimeType", () => {
    it("allows safe images and files and rejects svg/html", () => {
      expect(isAllowedMediaMimeType("image/webp")).toBe(true);
      expect(isAllowedMediaMimeType("application/pdf")).toBe(true);
      expect(isAllowedMediaMimeType("image/svg+xml")).toBe(false);
      expect(isAllowedMediaMimeType("text/html")).toBe(false);
    });
  });

  describe("validateMediaFile", () => {
    it("rejects empty files", () => {
      expect(
        validateMediaFile({ name: "empty.png", size: 0, type: "image/png" }),
      ).toEqual({ ok: false, code: "EMPTY_FILE" });
    });

    it("rejects unsupported MIME types such as SVG and HTML", () => {
      expect(
        validateMediaFile({
          name: "vector.svg",
          size: 1024,
          type: "image/svg+xml",
        }),
      ).toEqual({ ok: false, code: "UNSUPPORTED_TYPE" });

      expect(
        validateMediaFile({ name: "evil.html", size: 512, type: "text/html" }),
      ).toEqual({ ok: false, code: "UNSUPPORTED_TYPE" });
    });

    it("enforces image-only mode when expectedKind is image", () => {
      expect(
        validateMediaFile(
          { name: "doc.pdf", size: 1024, type: "application/pdf" },
          "image",
        ),
      ).toEqual({ ok: false, code: "UNSUPPORTED_TYPE" });
    });

    it("enforces separate size limits for images (10 MB) and files (25 MB)", () => {
      expect(
        validateMediaFile({
          name: "huge.png",
          size: MAX_IMAGE_SIZE_BYTES + 1,
          type: "image/png",
        }),
      ).toEqual({
        ok: false,
        code: "FILE_TOO_LARGE",
        maxBytes: MAX_IMAGE_SIZE_BYTES,
      });

      expect(
        validateMediaFile({
          name: "report.pdf",
          size: MAX_IMAGE_SIZE_BYTES + 1,
          type: "application/pdf",
        }),
      ).toEqual({ ok: true, kind: "file", mimeType: "application/pdf" });

      expect(
        validateMediaFile({
          name: "huge.pdf",
          size: MAX_FILE_SIZE_BYTES + 1,
          type: "application/pdf",
        }),
      ).toEqual({
        ok: false,
        code: "FILE_TOO_LARGE",
        maxBytes: MAX_FILE_SIZE_BYTES,
      });
    });

    it("accepts valid images and markdown files with empty MIME type", () => {
      expect(
        validateMediaFile({
          name: "photo.jpg",
          size: 2048,
          type: "image/jpeg",
        }),
      ).toEqual({ ok: true, kind: "image", mimeType: "image/jpeg" });

      expect(
        validateMediaFile({ name: "readme.md", size: 512, type: "" }),
      ).toEqual({ ok: true, kind: "file", mimeType: "text/markdown" });
    });
  });

  describe("formatting and URL helpers", () => {
    it("formats file sizes cleanly", () => {
      expect(formatFileSize(0)).toBe("0 B");
      expect(formatFileSize(512)).toBe("512 B");
      expect(formatFileSize(1536)).toBe("1.5 KB");
      expect(formatFileSize(10 * 1024 * 1024)).toBe("10 MB");
    });

    it("extracts uppercase file extensions", () => {
      expect(getFileExtension("notes.pdf")).toBe("PDF");
      expect(getFileExtension("archive.tar.gz")).toBe("GZ");
      expect(getFileExtension("Makefile")).toBe("FILE");
    });

    it("builds attachment URLs and appends query params only for /api/files/", () => {
      expect(buildAttachmentUrl("att_123")).toBe("/api/files/att_123");
      expect(
        buildAttachmentUrl("att_123", { download: true, shareToken: "tok_9" }),
      ).toBe("/api/files/att_123?download=1&token=tok_9");

      expect(
        appendMediaQueryParams("https://cdn.example.com/pic.png", {
          download: true,
          shareToken: "tok_9",
        }),
      ).toBe("https://cdn.example.com/pic.png");
    });
  });
});

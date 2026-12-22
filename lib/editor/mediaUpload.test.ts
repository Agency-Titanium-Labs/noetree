// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MediaUploadError,
  getLocalPreview,
  registerLocalPreview,
  releaseLocalPreview,
  uploadMediaFile,
} from "./mediaUpload";

type MockXhrBehavior = {
  status: number;
  progressLoaded?: number;
  progressTotal?: number;
  triggerError?: boolean;
};

let xhrBehavior: MockXhrBehavior;
let lastXhrRequest: {
  method?: string;
  url?: string;
  headers: Record<string, string>;
  body?: unknown;
};

class MockXMLHttpRequest {
  status = 200;
  upload: { onprogress: ((e: ProgressEvent) => void) | null } = {
    onprogress: null,
  };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  private aborted = false;

  open(method: string, url: string) {
    lastXhrRequest.method = method;
    lastXhrRequest.url = url;
  }

  setRequestHeader(name: string, value: string) {
    lastXhrRequest.headers[name] = value;
  }

  abort() {
    this.aborted = true;
    this.onabort?.();
  }

  send(body: unknown) {
    lastXhrRequest.body = body;
    queueMicrotask(() => {
      if (this.aborted) return;
      if (xhrBehavior.triggerError) {
        this.onerror?.();
        return;
      }
      if (xhrBehavior.progressTotal) {
        this.upload.onprogress?.({
          lengthComputable: true,
          loaded: xhrBehavior.progressLoaded ?? xhrBehavior.progressTotal,
          total: xhrBehavior.progressTotal,
        } as ProgressEvent);
      }
      this.status = xhrBehavior.status;
      this.onload?.();
    });
  }
}

describe("uploadMediaFile", () => {
  beforeEach(() => {
    xhrBehavior = { status: 200, progressLoaded: 50, progressTotal: 100 };
    lastXhrRequest = { headers: {} };
    vi.stubGlobal("XMLHttpRequest", MockXMLHttpRequest);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("executes the 3-step signed upload flow and reports progress", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            attachmentId: "att_1",
            uploadUrl: "https://storage.supabase.co/signed-put",
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            attachmentId: "att_1",
            url: "/api/files/att_1",
            filename: "photo.png",
            mimeType: "image/png",
            size: 120,
            kind: "image",
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const onProgress = vi.fn();
    const file = new File([new Uint8Array(120)], "photo.png", {
      type: "image/png",
    });

    const result = await uploadMediaFile(file, {
      noteId: "note_1",
      onProgress,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/files/upload-url");
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/files/confirm");
    expect(lastXhrRequest.method).toBe("PUT");
    expect(lastXhrRequest.url).toBe("https://storage.supabase.co/signed-put");
    expect(lastXhrRequest.headers["Content-Type"]).toBe("image/png");
    expect(onProgress).toHaveBeenCalledWith(50);
    expect(onProgress).toHaveBeenCalledWith(100);
    expect(result).toEqual({
      attachmentId: "att_1",
      url: "/api/files/att_1",
      filename: "photo.png",
      mimeType: "image/png",
      size: 120,
      kind: "image",
    });
  });

  it("rejects invalid file types before calling fetch", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const svg = new File(["<svg/>"], "evil.svg", { type: "image/svg+xml" });

    await expect(uploadMediaFile(svg, {})).rejects.toMatchObject({
      code: "UNSUPPORTED_TYPE",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [404, "BACKEND_NOT_READY"],
    [503, "BACKEND_NOT_READY"],
    [401, "UNAUTHENTICATED"],
    [403, "FORBIDDEN"],
    [413, "FILE_TOO_LARGE"],
    [415, "UNSUPPORTED_TYPE"],
    [500, "UPLOAD_FAILED"],
  ] as const)(
    "maps HTTP %s from /api/files/upload-url to %s",
    async (status, expectedCode) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValueOnce(new Response(null, { status })),
      );
      const file = new File(["hello"], "doc.pdf", { type: "application/pdf" });

      await expect(uploadMediaFile(file, {})).rejects.toMatchObject({
        code: expectedCode,
      });
    },
  );

  it("throws UPLOAD_FAILED when the direct PUT fails", async () => {
    xhrBehavior = { status: 403, triggerError: true };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            attachmentId: "att_1",
            uploadUrl: "https://storage.supabase.co/signed-put",
          }),
          { status: 200 },
        ),
      ),
    );
    const file = new File(["hello"], "doc.pdf", { type: "application/pdf" });

    await expect(uploadMediaFile(file, {})).rejects.toBeInstanceOf(
      MediaUploadError,
    );
  });

  it("maps aborted signal to ABORTED", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error("Aborted"), { name: "AbortError" }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const file = new File(["hello"], "doc.pdf", { type: "application/pdf" });

    await expect(
      uploadMediaFile(file, { signal: controller.signal }),
    ).rejects.toMatchObject({
      code: "ABORTED",
    });
  });

  it("registers, retrieves, and releases local preview URLs", () => {
    const revokeSpy = vi.fn();
    vi.stubGlobal("URL", { ...URL, revokeObjectURL: revokeSpy });

    registerLocalPreview("att_x", "blob:first");
    expect(getLocalPreview("att_x")).toBe("blob:first");

    registerLocalPreview("att_x", "blob:second");
    expect(revokeSpy).toHaveBeenCalledWith("blob:first");
    expect(getLocalPreview("att_x")).toBe("blob:second");

    releaseLocalPreview("att_x");
    expect(revokeSpy).toHaveBeenCalledWith("blob:second");
    expect(getLocalPreview("att_x")).toBeUndefined();
  });
});

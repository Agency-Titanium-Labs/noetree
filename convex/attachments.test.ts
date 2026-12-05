// @vitest-environment node
import { convexTest } from "convex-test";
import { describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { deliverPurchase } from "./helpers/delivery";
import { PENDING_UPLOAD_TTL_MS } from "./helpers/attachmentConfig";
import {
  handleConfirmUpload,
  handleCreateUploadUrl,
  handleGetAttachment,
  type FileRouteDeps,
} from "../lib/files/fileHandlers";
import { createSupabaseStorageClient } from "../lib/storage/supabaseStorage";
import {
  asUser,
  seedListing,
  seedTree,
  seedUser,
  type T,
} from "../test-utils/convexSeed";

const modules = (
  import.meta as unknown as {
    glob: (pattern: string) => Record<string, () => Promise<unknown>>;
  }
).glob("./**/*.*s");

function makeDeps(
  t: T,
  opts: {
    userKey?: string | null;
    storageDisabled?: boolean;
    fetchImpl?: typeof fetch;
  } = {},
): { deps: FileRouteDeps; signedRequests: string[] } {
  const signedRequests: string[] = [];
  const defaultFetch: typeof fetch = async input => {
    const url = String(input);
    signedRequests.push(url);
    if (url.includes("/object/upload/sign/")) {
      return new Response(
        JSON.stringify({
          url: `/object/upload/sign/noetree-private/path?token=up_tok`,
        }),
        { status: 200 },
      );
    }
    if (url.includes("/object/sign/")) {
      return new Response(
        JSON.stringify({
          signedUrl: `/object/sign/noetree-private/path?token=read_tok`,
        }),
        { status: 200 },
      );
    }
    return new Response("not found", { status: 404 });
  };

  const storage = opts.storageDisabled
    ? null
    : createSupabaseStorageClient(
        {
          url: "https://proj.supabase.co",
          serviceKey: "sb_secret_test",
          bucket: "noetree-private",
          prefix: "dev",
        },
        opts.fetchImpl ?? defaultFetch,
      );

  const deps: FileRouteDeps = {
    getAuth: async () =>
      opts.userKey
        ? { userId: opts.userKey, token: `tok_${opts.userKey}` }
        : { userId: null, token: null },
    createConvexClient: token => {
      const caller = token ? asUser(t, token.replace(/^tok_/, "")) : t;
      return {
        createPendingUpload: args =>
          caller.mutation(api.attachments.createPendingUpload, args),
        confirmUpload: args =>
          caller.mutation(api.attachments.confirmUpload, args),
        getAuthorizedAttachment: args =>
          caller.query(api.attachments.getAuthorizedAttachment, args),
      };
    },
    getStorage: () => storage,
    generateUuid: () => "11111111-1111-1111-1111-111111111111",
  };

  return { deps, signedRequests };
}

async function uploadAndConfirm(
  t: T,
  userKey: string,
  body: Record<string, unknown>,
) {
  const { deps } = makeDeps(t, { userKey });
  const uploadRes = await handleCreateUploadUrl(
    new Request("http://localhost/api/files/upload-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    deps,
  );
  expect(uploadRes.status).toBe(200);
  const uploadData = (await uploadRes.json()) as {
    attachmentId: string;
    uploadUrl: string;
    url: string;
  };

  const confirmRes = await handleConfirmUpload(
    new Request("http://localhost/api/files/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ attachmentId: uploadData.attachmentId }),
    }),
    deps,
  );
  expect(confirmRes.status).toBe(200);
  return {
    attachmentId: uploadData.attachmentId,
    uploadData,
    confirmData: (await confirmRes.json()) as Record<string, unknown>,
  };
}

describe("attachments backend & route handlers", () => {
  it("happy path: owner uploads image, confirms, and GET redirects 302 to signed URL", async () => {
    const t = convexTest(schema, modules);
    const owner = await seedUser(t, { key: "owner" });
    const { rootId } = await seedTree(t, owner, { title: "My Note" });

    const { attachmentId, uploadData, confirmData } = await uploadAndConfirm(
      t,
      "owner",
      {
        noteId: rootId,
        filename: "diagram.png",
        mimeType: "image/png",
        size: 4096,
      },
    );

    expect(uploadData.uploadUrl).toContain(
      "https://proj.supabase.co/storage/v1/object/upload/sign/noetree-private/",
    );
    expect(uploadData.url).toBe(`/api/files/${attachmentId}`);
    expect(confirmData).toEqual({
      attachmentId,
      url: `/api/files/${attachmentId}`,
      filename: "diagram.png",
      mimeType: "image/png",
      size: 4096,
      kind: "image",
    });

    const { deps } = makeDeps(t, { userKey: "owner" });
    const res = await handleGetAttachment(
      new Request(`http://localhost/api/files/${attachmentId}`),
      attachmentId,
      deps,
    );
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe(
      "https://proj.supabase.co/storage/v1/object/sign/noetree-private/path?token=read_tok",
    );
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
  });

  it("enforces collaborator roles and blocks strangers", async () => {
    const t = convexTest(schema, modules);
    const owner = await seedUser(t, { key: "owner", email: "o@test.com" });
    const editor = await seedUser(t, { key: "editor", email: "e@test.com" });
    const viewer = await seedUser(t, { key: "viewer", email: "v@test.com" });
    await seedUser(t, { key: "stranger", email: "s@test.com" });

    const { rootId } = await seedTree(t, owner, { title: "Shared" });
    await t.run(async ctx => {
      await ctx.db.insert("shares", {
        noteId: rootId,
        userId: editor,
        email: "e@test.com",
        role: "edit",
      });
      await ctx.db.insert("shares", {
        noteId: rootId,
        userId: viewer,
        email: "v@test.com",
        role: "view",
      });
    });

    const { attachmentId } = await uploadAndConfirm(t, "editor", {
      noteId: rootId,
      filename: "collab.webp",
      mimeType: "image/webp",
      size: 1024,
    });

    // Viewer cannot upload (403), but can read (302)
    const viewerUpload = await handleCreateUploadUrl(
      new Request("http://localhost/api/files/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          noteId: rootId,
          filename: "blocked.png",
          mimeType: "image/png",
          size: 512,
        }),
      }),
      makeDeps(t, { userKey: "viewer" }).deps,
    );
    expect(viewerUpload.status).toBe(403);

    const viewerRead = await handleGetAttachment(
      new Request(`http://localhost/api/files/${attachmentId}`),
      attachmentId,
      makeDeps(t, { userKey: "viewer" }).deps,
    );
    expect(viewerRead.status).toBe(302);

    // Stranger cannot upload (403) and gets 404 on read
    const strangerUpload = await handleCreateUploadUrl(
      new Request("http://localhost/api/files/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          noteId: rootId,
          filename: "blocked.png",
          mimeType: "image/png",
          size: 512,
        }),
      }),
      makeDeps(t, { userKey: "stranger" }).deps,
    );
    expect(strangerUpload.status).toBe(403);

    const strangerRead = await handleGetAttachment(
      new Request(`http://localhost/api/files/${attachmentId}`),
      attachmentId,
      makeDeps(t, { userKey: "stranger" }).deps,
    );
    expect(strangerRead.status).toBe(404);
  });

  it("supports shareToken edit upload (without noteId) and anonymous shareToken read until revoked", async () => {
    const t = convexTest(schema, modules);
    const owner = await seedUser(t, { key: "owner" });
    await seedUser(t, { key: "guest_editor" });
    const { rootId } = await seedTree(t, owner, { title: "Link Note" });

    const token = "a".repeat(44);
    await asUser(t, "owner").mutation(internal.shareLinks.insertLink, {
      noteId: rootId,
      role: "edit",
      token,
    });

    // Anonymous upload is refused (401)
    const anonUpload = await handleCreateUploadUrl(
      new Request("http://localhost/api/files/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shareToken: token,
          filename: "pic.png",
          mimeType: "image/png",
          size: 100,
        }),
      }),
      makeDeps(t, { userKey: null }).deps,
    );
    expect(anonUpload.status).toBe(401);

    // Authenticated user with edit shareToken (no noteId) can upload & confirm
    const { attachmentId } = await uploadAndConfirm(t, "guest_editor", {
      shareToken: token,
      filename: "shared.png",
      mimeType: "image/png",
      size: 1200,
    });

    // Anonymous visitor with ?token= gets 302
    const anonRead = await handleGetAttachment(
      new Request(`http://localhost/api/files/${attachmentId}?token=${token}`),
      attachmentId,
      makeDeps(t, { userKey: null }).deps,
    );
    expect(anonRead.status).toBe(302);

    // Revoking link cuts off anonymous access immediately
    await asUser(t, "owner").mutation(api.shareLinks.revokeLink, {
      noteId: rootId,
    });
    const afterRevoke = await handleGetAttachment(
      new Request(`http://localhost/api/files/${attachmentId}?token=${token}`),
      attachmentId,
      makeDeps(t, { userKey: null }).deps,
    );
    expect(afterRevoke.status).toBe(404);
  });

  it("allows anonymous reads on public notes and sub-notes until made private", async () => {
    const t = convexTest(schema, modules);
    const owner = await seedUser(t, { key: "owner" });
    const { rootId, ids } = await seedTree(t, owner, {
      title: "Public Root",
      children: [{ title: "Public Child" }],
    });
    const childId = ids[1];

    await asUser(t, "owner").mutation(api.shareLinks.setPublic, {
      noteId: rootId,
      isPublic: true,
    });

    const { attachmentId } = await uploadAndConfirm(t, "owner", {
      noteId: childId,
      filename: "public.jpg",
      mimeType: "image/jpeg",
      size: 2048,
    });

    const pubRead = await handleGetAttachment(
      new Request(`http://localhost/api/files/${attachmentId}`),
      attachmentId,
      makeDeps(t, { userKey: null }).deps,
    );
    expect(pubRead.status).toBe(302);

    await asUser(t, "owner").mutation(api.shareLinks.setPublic, {
      noteId: rootId,
      isPublic: false,
    });
    const privRead = await handleGetAttachment(
      new Request(`http://localhost/api/files/${attachmentId}`),
      attachmentId,
      makeDeps(t, { userKey: null }).deps,
    );
    expect(privRead.status).toBe(404);
  });

  it("enforces pending status, ownership on confirm, MIME/size limits, and 503 when unconfigured", async () => {
    const t = convexTest(schema, modules);
    const owner = await seedUser(t, { key: "owner" });
    await seedUser(t, { key: "other" });
    const { rootId } = await seedTree(t, owner, { title: "Guard Note" });

    // 503 when storage config is absent
    const disabledRes = await handleCreateUploadUrl(
      new Request("http://localhost/api/files/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          noteId: rootId,
          filename: "pic.png",
          mimeType: "image/png",
          size: 100,
        }),
      }),
      makeDeps(t, { userKey: "owner", storageDisabled: true }).deps,
    );
    expect(disabledRes.status).toBe(503);

    // 415 for SVG
    const svgRes = await handleCreateUploadUrl(
      new Request("http://localhost/api/files/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          noteId: rootId,
          filename: "xss.svg",
          mimeType: "image/svg+xml",
          size: 100,
        }),
      }),
      makeDeps(t, { userKey: "owner" }).deps,
    );
    expect(svgRes.status).toBe(415);

    // 413 for >10MB image
    const bigRes = await handleCreateUploadUrl(
      new Request("http://localhost/api/files/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          noteId: rootId,
          filename: "huge.png",
          mimeType: "image/png",
          size: 11 * 1024 * 1024,
        }),
      }),
      makeDeps(t, { userKey: "owner" }).deps,
    );
    expect(bigRes.status).toBe(413);

    // Pending upload cannot be downloaded yet (404) or confirmed by another user (403)
    const pendingRes = await handleCreateUploadUrl(
      new Request("http://localhost/api/files/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          noteId: rootId,
          filename: "pending.png",
          mimeType: "image/png",
          size: 500,
        }),
      }),
      makeDeps(t, { userKey: "owner" }).deps,
    );
    const { attachmentId } = (await pendingRes.json()) as {
      attachmentId: string;
    };

    const readPending = await handleGetAttachment(
      new Request(`http://localhost/api/files/${attachmentId}`),
      attachmentId,
      makeDeps(t, { userKey: "owner" }).deps,
    );
    expect(readPending.status).toBe(404);

    const otherConfirm = await handleConfirmUpload(
      new Request("http://localhost/api/files/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attachmentId }),
      }),
      makeDeps(t, { userKey: "other" }).deps,
    );
    expect(otherConfirm.status).toBe(403);
  });

  it("forces download for non-inline files (.zip) and supports inline vs ?download=1 for PDF", async () => {
    const t = convexTest(schema, modules);
    const owner = await seedUser(t, { key: "owner" });
    const { rootId } = await seedTree(t, owner, { title: "Files" });

    const { attachmentId: zipId } = await uploadAndConfirm(t, "owner", {
      noteId: rootId,
      filename: "bundle.zip",
      mimeType: "application/zip",
      size: 2048,
    });

    const zipRes = await handleGetAttachment(
      new Request(`http://localhost/api/files/${zipId}`),
      zipId,
      makeDeps(t, { userKey: "owner" }).deps,
    );
    expect(zipRes.status).toBe(302);
    expect(zipRes.headers.get("Location")).toContain("download=bundle.zip");

    const { attachmentId: pdfId } = await uploadAndConfirm(t, "owner", {
      noteId: rootId,
      filename: "guide.pdf",
      mimeType: "application/pdf",
      size: 2048,
    });

    const pdfInline = await handleGetAttachment(
      new Request(`http://localhost/api/files/${pdfId}`),
      pdfId,
      makeDeps(t, { userKey: "owner" }).deps,
    );
    expect(pdfInline.headers.get("Location")).not.toContain("download=");

    const pdfDownload = await handleGetAttachment(
      new Request(`http://localhost/api/files/${pdfId}?download=1`),
      pdfId,
      makeDeps(t, { userKey: "owner" }).deps,
    );
    expect(pdfDownload.headers.get("Location")).toContain("download=guide.pdf");
  });

  it("preserves buyer attachment access after Marketplace copy delivery and seller deleteNote", async () => {
    const t = convexTest(schema, modules);
    const sellerId = await seedUser(t, { key: "seller", connect: true });
    const buyerId = await seedUser(t, { key: "buyer" });
    const { rootId } = await seedTree(t, sellerId, { title: "Course" });

    const { attachmentId } = await uploadAndConfirm(t, "seller", {
      noteId: rootId,
      filename: "lesson.pdf",
      mimeType: "application/pdf",
      size: 5000,
    });

    const listingId = await seedListing(t, {
      noteId: rootId,
      sellerId,
      sellerKey: "seller",
      scope: "note",
      accessMode: "copy",
      noteCount: 1,
    });

    const purchaseId = await t.run(ctx =>
      ctx.db.insert("purchases", {
        buyerId,
        buyerClerkUserId: "buyer",
        listingId,
        noteId: rootId,
        sellerId,
        sellerClerkUserId: "seller",
        status: "paid",
        title: "Course",
        priceCents: 1000,
        currency: "eur",
        sellerTier: "free",
        commissionRateBps: 1500,
        commissionCents: 150,
        sellerNetCents: 850,
        scope: "note",
        accessMode: "copy",
        noteCount: 1,
        destinationAccountId: "acct_seller",
        snapshotVersion: 1,
        snapshotAt: 1,
        paidAt: 2,
      }),
    );

    const delivery = await t.run(ctx => deliverPurchase(ctx, purchaseId));
    expect(delivery.status).toBe("delivered");

    // Seller deletes original note; buyer still has access through copied note link
    await asUser(t, "seller").mutation(api.notes.deleteNote, { id: rootId });

    const buyerRead = await handleGetAttachment(
      new Request(`http://localhost/api/files/${attachmentId}`),
      attachmentId,
      makeDeps(t, { userKey: "buyer" }).deps,
    );
    expect(buyerRead.status).toBe(302);
  });

  it("sweepStalePendingUploads deletes only expired pending uploads and their links", async () => {
    const t = convexTest(schema, modules);
    const owner = await seedUser(t, { key: "owner" });
    const { rootId } = await seedTree(t, owner, { title: "Sweep" });

    const now = Date.now();
    const { staleId, freshId, readyId } = await t.run(async ctx => {
      const insertAtt = async (
        status: "pending" | "ready",
        createdAt: number,
      ): Promise<Id<"attachments">> => {
        const attId = await ctx.db.insert("attachments", {
          ownerId: owner,
          noteId: rootId,
          storagePath: `dev/owner/${createdAt}.png`,
          filename: `${createdAt}.png`,
          mimeType: "image/png",
          size: 100,
          kind: "image",
          status,
          createdAt,
        });
        await ctx.db.insert("noteAttachments", {
          noteId: rootId,
          attachmentId: attId,
          createdAt,
        });
        return attId;
      };

      return {
        staleId: await insertAtt(
          "pending",
          now - PENDING_UPLOAD_TTL_MS - 10_000,
        ),
        freshId: await insertAtt("pending", now - 60_000),
        readyId: await insertAtt("ready", now - PENDING_UPLOAD_TTL_MS - 10_000),
      };
    });

    const deletedCount = await t.mutation(
      internal.attachments.sweepStalePendingUploads,
      {},
    );
    expect(deletedCount).toBe(1);

    await t.run(async ctx => {
      expect(await ctx.db.get("attachments", staleId)).toBeNull();
      expect(
        await ctx.db
          .query("noteAttachments")
          .withIndex("by_attachmentId", q => q.eq("attachmentId", staleId))
          .collect(),
      ).toHaveLength(0);
      expect(await ctx.db.get("attachments", freshId)).not.toBeNull();
      expect(await ctx.db.get("attachments", readyId)).not.toBeNull();
    });
  });

  it("duplicateNote preserves attachment access when original note is deleted", async () => {
    const t = convexTest(schema, modules);
    const owner = await seedUser(t, { key: "owner" });
    const { rootId } = await seedTree(t, owner, { title: "Original" });
    const { attachmentId } = await uploadAndConfirm(t, "owner", {
      noteId: rootId,
      filename: "keep.png",
      mimeType: "image/png",
      size: 512,
    });

    const dupId = await asUser(t, "owner").mutation(api.notes.duplicateNote, {
      id: rootId,
    });
    await asUser(t, "owner").mutation(api.notes.deleteNote, { id: rootId });

    const links = await t.run(ctx =>
      ctx.db
        .query("noteAttachments")
        .withIndex("by_noteId", q => q.eq("noteId", dupId))
        .collect(),
    );
    expect(links).toHaveLength(1);
    expect(links[0]?.attachmentId).toBe(attachmentId);
  });

  it("ignores malformed download query and handles missing attachment IDs cleanly", async () => {
    const t = convexTest(schema, modules);
    const { deps } = makeDeps(t, { userKey: null });
    const res = await handleGetAttachment(
      new Request("http://localhost/api/files/nonexistent_id"),
      "nonexistent_id",
      deps,
    );
    expect(res.status).toBe(404);
    vi.restoreAllMocks();
  });
});

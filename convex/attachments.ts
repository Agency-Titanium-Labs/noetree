import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  PENDING_UPLOAD_TTL_MS,
  validateAttachmentMeta,
} from "./helpers/attachmentConfig";
import { canEditNote, getUserPermission } from "./helpers/permissions";
import {
  getCurrentUserOrNull,
  getLinkByToken,
  resolvePublicRoot,
} from "./helpers/sharing";

const kindValidator = v.union(v.literal("image"), v.literal("file"));

const authorizedAttachmentValidator = v.object({
  attachmentId: v.id("attachments"),
  storagePath: v.string(),
  filename: v.string(),
  mimeType: v.string(),
  size: v.number(),
  kind: kindValidator,
});

export const createPendingUpload = mutation({
  args: {
    noteId: v.optional(v.string()),
    shareToken: v.optional(v.string()),
    storagePath: v.string(),
    filename: v.string(),
    mimeType: v.string(),
    size: v.number(),
  },
  returns: v.object({
    attachmentId: v.id("attachments"),
    noteId: v.id("notes"),
    storagePath: v.string(),
    kind: kindValidator,
  }),
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrNull(ctx);
    if (!user) throw new ConvexError("UNAUTHENTICATED");

    const validated = validateAttachmentMeta({
      filename: args.filename,
      mimeType: args.mimeType,
      size: args.size,
      storagePath: args.storagePath,
    });
    if (!validated.ok) {
      throw new ConvexError(validated.code);
    }

    let targetNote: Doc<"notes"> | null = null;
    if (args.noteId !== undefined) {
      const normalizedId = ctx.db.normalizeId("notes", args.noteId);
      if (!normalizedId) throw new ConvexError("NOT_FOUND");
      targetNote = await ctx.db.get("notes", normalizedId);
      if (!targetNote) throw new ConvexError("NOT_FOUND");

      const role = await getUserPermission(ctx, targetNote._id, user._id);
      let allowed = canEditNote(targetNote, user._id, role);
      if (!allowed && args.shareToken) {
        const link = await getLinkByToken(ctx, args.shareToken);
        if (link && link.noteId === targetNote._id && link.role === "edit") {
          allowed = true;
        }
      }
      if (!allowed) throw new ConvexError("FORBIDDEN");
    } else if (args.shareToken) {
      const link = await getLinkByToken(ctx, args.shareToken);
      if (!link || link.role !== "edit") throw new ConvexError("FORBIDDEN");
      targetNote = await ctx.db.get("notes", link.noteId);
      if (!targetNote) throw new ConvexError("NOT_FOUND");
    } else {
      throw new ConvexError("BAD_REQUEST");
    }

    const now = Date.now();
    const attachmentId = await ctx.db.insert("attachments", {
      ownerId: user._id,
      noteId: targetNote._id,
      storagePath: validated.storagePath,
      filename: validated.filename,
      mimeType: validated.mimeType,
      size: args.size,
      kind: validated.kind,
      status: "pending",
      createdAt: now,
    });

    await ctx.db.insert("noteAttachments", {
      noteId: targetNote._id,
      attachmentId,
      createdAt: now,
    });

    return {
      attachmentId,
      noteId: targetNote._id,
      storagePath: validated.storagePath,
      kind: validated.kind,
    };
  },
});

export const confirmUpload = mutation({
  args: {
    attachmentId: v.string(),
  },
  returns: authorizedAttachmentValidator,
  handler: async (ctx, args) => {
    const user = await getCurrentUserOrNull(ctx);
    if (!user) throw new ConvexError("UNAUTHENTICATED");

    const id = ctx.db.normalizeId("attachments", args.attachmentId);
    if (!id) throw new ConvexError("NOT_FOUND");

    const att = await ctx.db.get("attachments", id);
    if (!att) throw new ConvexError("NOT_FOUND");
    if (att.ownerId !== user._id) throw new ConvexError("FORBIDDEN");

    if (att.status === "pending") {
      await ctx.db.patch("attachments", att._id, {
        status: "ready",
        confirmedAt: Date.now(),
      });
    }

    return {
      attachmentId: att._id,
      storagePath: att.storagePath,
      filename: att.filename,
      mimeType: att.mimeType,
      size: att.size,
      kind: att.kind,
    };
  },
});

export const getAuthorizedAttachment = query({
  args: {
    attachmentId: v.string(),
    shareToken: v.optional(v.string()),
  },
  returns: v.union(v.null(), authorizedAttachmentValidator),
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("attachments", args.attachmentId);
    if (!id) return null;

    const att = await ctx.db.get("attachments", id);
    if (!att || att.status !== "ready") return null;

    const user = await getCurrentUserOrNull(ctx);
    let authorized = Boolean(user && att.ownerId === user._id);

    if (!authorized) {
      const links = await ctx.db
        .query("noteAttachments")
        .withIndex("by_attachmentId", q => q.eq("attachmentId", id))
        .take(50);

      const noteIds: Id<"notes">[] = [];
      const seen = new Set<string>();
      for (const link of links) {
        if (!seen.has(link.noteId)) {
          seen.add(link.noteId);
          noteIds.push(link.noteId);
        }
      }
      if (!seen.has(att.noteId)) {
        noteIds.push(att.noteId);
      }

      const shareLink = args.shareToken
        ? await getLinkByToken(ctx, args.shareToken)
        : null;

      for (const noteId of noteIds) {
        if (shareLink && shareLink.noteId === noteId) {
          authorized = true;
          break;
        }
        if (user && (await getUserPermission(ctx, noteId, user._id)) !== null) {
          authorized = true;
          break;
        }
        if ((await resolvePublicRoot(ctx, noteId)) !== null) {
          authorized = true;
          break;
        }
      }
    }

    if (!authorized) return null;

    return {
      attachmentId: att._id,
      storagePath: att.storagePath,
      filename: att.filename,
      mimeType: att.mimeType,
      size: att.size,
      kind: att.kind,
    };
  },
});

export const sweepStalePendingUploads = internalMutation({
  args: {},
  returns: v.number(),
  handler: async ctx => {
    const cutoff = Date.now() - PENDING_UPLOAD_TTL_MS;
    const stale = await ctx.db
      .query("attachments")
      .withIndex("by_status_and_createdAt", q =>
        q.eq("status", "pending").lt("createdAt", cutoff),
      )
      .take(100);

    for (const att of stale) {
      const links = await ctx.db
        .query("noteAttachments")
        .withIndex("by_attachmentId", q => q.eq("attachmentId", att._id))
        .take(50);
      for (const link of links) {
        await ctx.db.delete("noteAttachments", link._id);
      }
      await ctx.db.delete("attachments", att._id);
    }

    return stale.length;
  },
});

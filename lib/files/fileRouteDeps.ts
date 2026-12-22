import { auth } from "@clerk/nextjs/server";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import {
  createSupabaseStorageClient,
  readSupabaseStorageConfig,
} from "@/lib/storage/supabaseStorage";
import type { FileRouteDeps } from "./fileHandlers";

export function realFileDeps(): FileRouteDeps {
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL!;
  return {
    async getAuth() {
      const { userId, getToken } = await auth();
      if (!userId) return { userId: null, token: null };
      return { userId, token: await getToken({ template: "convex" }) };
    },
    createConvexClient(token) {
      const convex = new ConvexHttpClient(convexUrl);
      if (token) {
        convex.setAuth(token);
      }
      return {
        createPendingUpload: args =>
          convex.mutation(api.attachments.createPendingUpload, args),
        confirmUpload: args =>
          convex.mutation(api.attachments.confirmUpload, args),
        getAuthorizedAttachment: args =>
          convex.query(api.attachments.getAuthorizedAttachment, args),
      };
    },
    getStorage() {
      const cfg = readSupabaseStorageConfig();
      return cfg ? createSupabaseStorageClient(cfg) : null;
    },
  };
}

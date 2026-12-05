import { handleCreateUploadUrl } from "@/lib/files/fileHandlers";
import { realFileDeps } from "@/lib/files/fileRouteDeps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  return handleCreateUploadUrl(req, realFileDeps());
}

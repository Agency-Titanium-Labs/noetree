import { handleGetAttachment } from "@/lib/files/fileHandlers";
import { realFileDeps } from "@/lib/files/fileRouteDeps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ attachmentId: string }> },
): Promise<Response> {
  const { attachmentId } = await context.params;
  return handleGetAttachment(req, attachmentId, realFileDeps());
}

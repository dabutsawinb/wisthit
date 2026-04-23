import { ensureWorkspaceRoot, listTree } from "@/lib/fs-utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/files/tree  -> list the full workspace tree as FileNode[] */
export async function GET() {
  try {
    await ensureWorkspaceRoot();
    const tree = await listTree("");
    return Response.json({ ok: true, data: tree });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "unknown error";
    return Response.json({ ok: false, error: msg }, { status: 400 });
  }
}

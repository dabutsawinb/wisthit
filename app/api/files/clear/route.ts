import { clearWorkspace } from "@/lib/fs-utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/files/clear
 * Deletes every file & folder inside the workspace root (keeps the root).
 * Destructive — caller must confirm on the client side first.
 */
export async function POST() {
  try {
    const { removed } = await clearWorkspace();
    return Response.json({ ok: true, data: { removed } });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "unknown error";
    return Response.json({ ok: false, error: msg }, { status: 500 });
  }
}

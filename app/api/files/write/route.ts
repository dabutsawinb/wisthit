import { writeTextFile } from "@/lib/fs-utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/files/write
 * Body: { path: string; content: string }
 * Jailed to workspace root. Text files only. Creates parent dirs if needed.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as {
    path?: string;
    content?: string;
  } | null;

  if (!body || typeof body.path !== "string" || typeof body.content !== "string") {
    return Response.json(
      { ok: false, error: "Body must be { path: string, content: string }" },
      { status: 400 }
    );
  }
  try {
    const meta = await writeTextFile(body.path, body.content);
    return Response.json({ ok: true, data: { path: body.path, ...meta } });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "unknown error";
    return Response.json({ ok: false, error: msg }, { status: 400 });
  }
}

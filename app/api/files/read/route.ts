import { readFileAny } from "@/lib/fs-utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/files/read?path=foo/bar.md
 *
 * Returns text content for text files, or binary metadata (kind, size,
 * mimeType) for images / documents / audio / video. The caller can then
 * fetch /api/files/raw for the actual bytes.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const p = url.searchParams.get("path");
  if (!p) {
    return Response.json(
      { ok: false, error: "Missing 'path' query parameter" },
      { status: 400 }
    );
  }
  try {
    const data = await readFileAny(p);
    return Response.json({ ok: true, data });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "unknown error";
    return Response.json({ ok: false, error: msg }, { status: 400 });
  }
}

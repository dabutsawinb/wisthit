import { readRawBytes } from "@/lib/fs-utils";
import path from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/files/raw?path=foo/bar.pdf[&download=1]
 *
 * Serves a file from the workspace with the correct Content-Type so
 * images / PDFs can be rendered inline via <img> or <embed>. Pass
 * `download=1` to force a Content-Disposition: attachment header.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const p = url.searchParams.get("path");
  if (!p) {
    return new Response("Missing 'path' query parameter", { status: 400 });
  }
  const asDownload = url.searchParams.get("download") === "1";

  try {
    const { bytes, size, mimeType } = await readRawBytes(p);
    const fileName = path.basename(p);
    // Re-encode as a plain ArrayBuffer so Response accepts it across Node versions.
    const ab = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength
    ) as ArrayBuffer;
    return new Response(ab, {
      status: 200,
      headers: {
        "content-type": mimeType,
        "content-length": String(size),
        "cache-control": "private, max-age=0, must-revalidate",
        "content-disposition": `${asDownload ? "attachment" : "inline"}; filename="${encodeURIComponent(fileName)}"`,
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "unknown error";
    return new Response(msg, { status: 400 });
  }
}

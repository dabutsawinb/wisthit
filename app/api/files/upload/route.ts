import {
  writeTextFile,
  writeBinaryFile,
  isLikelyText,
  isAllowedUpload,
} from "@/lib/fs-utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/files/upload (multipart/form-data)
 *
 * Fields:
 *  - file      (one or more File objects – required)
 *  - prefix    (optional string; e.g. "inbox" → "inbox/<filename>")
 *
 * Accepts text and document/image/audio/video files. Binary is stored
 * verbatim; text is decoded to UTF-8 so Monaco can open it later.
 */
export async function POST(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json(
      { ok: false, error: "Expected multipart/form-data" },
      { status: 400 }
    );
  }

  const prefix = (form.get("prefix") as string | null)?.trim() || "";
  const entries = form.getAll("file").filter((v): v is File => v instanceof File);
  if (entries.length === 0) {
    return Response.json(
      { ok: false, error: "No files provided (expected 'file' field)" },
      { status: 400 }
    );
  }

  const results: Array<{
    path: string;
    size: number;
    modifiedAt: string;
    kind: "text" | "binary";
  }> = [];
  const failures: Array<{ name: string; error: string }> = [];

  for (const f of entries) {
    const name = f.name.replace(/^[/\\]+/, "");
    const relPath = prefix ? `${prefix.replace(/\/+$/, "")}/${name}` : name;
    try {
      if (!isAllowedUpload(relPath)) {
        throw new Error("File type not allowed");
      }
      if (isLikelyText(relPath)) {
        const text = await f.text();
        const meta = await writeTextFile(relPath, text);
        results.push({ path: relPath, kind: "text", ...meta });
      } else {
        const buf = new Uint8Array(await f.arrayBuffer());
        const meta = await writeBinaryFile(relPath, buf);
        results.push({ path: relPath, kind: "binary", ...meta });
      }
    } catch (err: unknown) {
      failures.push({
        name,
        error: err instanceof Error ? err.message : "unknown error",
      });
    }
  }

  return Response.json({
    ok: failures.length === 0,
    data: { uploaded: results, failed: failures },
  });
}

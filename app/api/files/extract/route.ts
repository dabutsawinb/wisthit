import path from "node:path";
import {
  readRawBytes,
  readTextFile,
  isLikelyText,
  classifyFile,
} from "@/lib/fs-utils";
import {
  extractDocxText,
  extractPptxText,
  extractXlsxText,
} from "@/lib/extract-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Keep context size sane for free-tier LLMs. ~32k chars ≈ 8-10k tokens.
const MAX_CHARS = 32_000;

function truncate(s: string): { text: string; truncated: boolean } {
  if (s.length <= MAX_CHARS) return { text: s, truncated: false };
  return { text: s.slice(0, MAX_CHARS) + "\n\n[...truncated]", truncated: true };
}

/**
 * GET /api/files/extract?path=foo/bar.docx
 * Returns plain text extracted from the file so the chat can reference it.
 *
 * - text/code (.md, .ts, .txt, ...) → read as UTF-8
 * - DOCX / XLSX / PPTX → parsed on the server using a tiny built-in
 *   ZIP reader (no npm deps since the sandbox blocks installs)
 * - PDF → server returns {clientExtract: true}; the client extracts
 *   the text via pdf.js loaded from a CDN
 * - Everything else → {unsupported: true}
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
    if (isLikelyText(p)) {
      const t = await readTextFile(p);
      const { text, truncated } = truncate(t.content);
      return Response.json({
        ok: true,
        data: {
          path: p,
          kind: "text",
          text,
          chars: t.content.length,
          truncated,
        },
      });
    }

    const ext = path.extname(p).replace(/^\./, "").toLowerCase();
    const kind = classifyFile(p);

    if (ext === "pdf") {
      return Response.json({
        ok: true,
        data: {
          path: p,
          kind: "pdf",
          text: "",
          chars: 0,
          clientExtract: true,
        },
      });
    }

    const { bytes } = await readRawBytes(p);
    let raw = "";
    if (ext === "docx") raw = extractDocxText(bytes);
    else if (ext === "pptx") raw = extractPptxText(bytes);
    else if (ext === "xlsx") raw = extractXlsxText(bytes);
    else {
      return Response.json({
        ok: true,
        data: { path: p, kind, text: "", chars: 0, unsupported: true },
      });
    }

    const { text, truncated } = truncate(raw);
    return Response.json({
      ok: true,
      data: {
        path: p,
        kind,
        text,
        chars: raw.length,
        truncated,
      },
    });
  } catch (err: unknown) {
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : "unknown" },
      { status: 400 }
    );
  }
}

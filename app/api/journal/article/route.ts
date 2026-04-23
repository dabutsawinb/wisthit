import { extractReadable } from "@/lib/readability";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Same browser-looking UA the feed route uses — many journal sites return
// 403 to default Node fetch.
const UA =
  "Mozilla/5.0 (compatible; Wishit/1.0; +https://wishit.local) Chrome/124 Safari/537.36";

/**
 * GET /api/journal/article?url=<absolute-https-url>
 *
 * Fetches the article page at `url`, extracts the main content using our
 * readability heuristics, and returns Markdown. Used by the journal page's
 * "Save to Workspace" action so the note contains the full article — not
 * just the short RSS snippet.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const target = url.searchParams.get("url");
  if (!target) {
    return Response.json(
      { ok: false, error: "missing url" },
      { status: 400 }
    );
  }
  // Basic sanity-check: only http(s), and no obviously-local destinations.
  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    return Response.json({ ok: false, error: "invalid url" }, { status: 400 });
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return Response.json(
      { ok: false, error: "only http(s) urls are allowed" },
      { status: 400 }
    );
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return Response.json(
      { ok: false, error: "blocked host" },
      { status: 400 }
    );
  }

  try {
    const res = await fetch(parsed.toString(), {
      headers: {
        "User-Agent": UA,
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.8,th;q=0.6",
      },
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
      redirect: "follow",
    });
    if (!res.ok) {
      return Response.json(
        { ok: false, error: `upstream HTTP ${res.status}` },
        { status: 502 }
      );
    }
    const ct = res.headers.get("content-type") || "";
    if (!/text\/html|xhtml|application\/xml/i.test(ct)) {
      return Response.json(
        { ok: false, error: `unsupported content-type: ${ct}` },
        { status: 415 }
      );
    }
    const html = await res.text();
    const article = extractReadable(html);
    return Response.json({
      ok: true,
      data: {
        url: parsed.toString(),
        title: article.title,
        byline: article.byline,
        markdown: article.markdown,
        length: article.markdown.length,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "fetch failed";
    return Response.json({ ok: false, error: msg }, { status: 502 });
  }
}

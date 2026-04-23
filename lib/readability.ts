/**
 * Minimal readability extractor — no npm deps, no DOM.
 * Pulls the "main" textual content out of a news/article HTML page using
 * a handful of heuristics that work well for the sites we actually scrape
 * (ScienceDaily, NEJM, Lancet, BMJ, PubMed Central, nature.com, …).
 *
 * The approach, in order of preference:
 *   1. The first `<article>` … `</article>` block.
 *   2. A `<main>` … `</main>` block.
 *   3. A `<div>` whose id/class looks like article body
 *      (entry-content, article-body, post-content, story-body, …).
 *   4. The densest `<div>` by visible text length (fallback).
 *
 * Then we walk `<p>`, `<h1>`–`<h6>`, `<li>`, and `<blockquote>` elements
 * in document order and emit them as Markdown. Images and links are
 * preserved as inline Markdown so the saved note can be re-opened later
 * with context.
 */

const BLOCK_TAGS = [
  "script",
  "style",
  "noscript",
  "nav",
  "header",
  "footer",
  "aside",
  "form",
  "iframe",
  "svg",
  "button",
];

function stripBoilerplate(html: string): string {
  let out = html;
  for (const tag of BLOCK_TAGS) {
    const re = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, "gi");
    out = out.replace(re, " ");
    // Self-closing/unpaired variants
    out = out.replace(new RegExp(`<${tag}\\b[^>]*/?>(?!<\\/${tag}>)`, "gi"), " ");
  }
  // HTML comments
  out = out.replace(/<!--[\s\S]*?-->/g, " ");
  return out;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)));
}

function plainText(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

/** Pull the raw HTML of the `<article>` or `<main>` block if present. */
function extractContainer(html: string): string | null {
  const articleRe = /<article\b[^>]*>([\s\S]*?)<\/article>/i;
  const mainRe = /<main\b[^>]*>([\s\S]*?)<\/main>/i;
  const m = articleRe.exec(html) || mainRe.exec(html);
  return m ? m[1] : null;
}

/** Pull content from a div whose id/class matches common article patterns. */
function extractByClassName(html: string): string | null {
  const classPattern =
    "article-body|entry-content|post-content|story-body|content-body|news-body|article__body|article-content|articleBody|main-content|c-article-body|paper-body";
  const re = new RegExp(
    `<(?:div|section)\\b[^>]*\\b(?:id|class)\\s*=\\s*["'][^"']*\\b(?:${classPattern})\\b[^"']*["'][^>]*>`,
    "i"
  );
  const m = re.exec(html);
  if (!m) return null;
  // Balance <div>/<section> tags from match position forward.
  const startTag = m[0];
  const openTagName = /^<(\w+)/.exec(startTag)?.[1]?.toLowerCase() ?? "div";
  let i = m.index + startTag.length;
  let depth = 1;
  const openRe = new RegExp(`<${openTagName}\\b`, "gi");
  const closeRe = new RegExp(`<\\/${openTagName}\\b[^>]*>`, "gi");
  openRe.lastIndex = i;
  closeRe.lastIndex = i;
  while (depth > 0 && i < html.length) {
    openRe.lastIndex = i;
    closeRe.lastIndex = i;
    const nextOpen = openRe.exec(html);
    const nextClose = closeRe.exec(html);
    if (!nextClose) break;
    if (nextOpen && nextOpen.index < nextClose.index) {
      depth++;
      i = nextOpen.index + nextOpen[0].length;
    } else {
      depth--;
      i = nextClose.index + nextClose[0].length;
      if (depth === 0) {
        return html.slice(m.index + startTag.length, nextClose.index);
      }
    }
  }
  return null;
}

/** Last-resort fallback: pick the densest `<div>` in the page. */
function extractDensestDiv(html: string): string {
  const re = /<div\b[^>]*>([\s\S]*?)<\/div>/gi;
  let best = "";
  let bestLen = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const text = plainText(m[1]);
    if (text.length > bestLen) {
      bestLen = text.length;
      best = m[1];
    }
  }
  return best || html;
}

/**
 * Walk the block-level elements inside `container` in document order and
 * emit a Markdown paragraph for each. Returns Markdown, blank-line separated.
 */
function blocksToMarkdown(container: string): string[] {
  // Match in document order so the output preserves article flow.
  const blockRe =
    /<(p|h[1-6]|li|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(container)) !== null) {
    const tag = m[1].toLowerCase();
    // Preserve inline formatting: **bold**, *italic*, links, code.
    const inner = m[2]
      // <strong>/<b> → **
      .replace(/<\/?(?:strong|b)\b[^>]*>/gi, "**")
      // <em>/<i> → *
      .replace(/<\/?(?:em|i)\b[^>]*>/gi, "*")
      // <code> → `
      .replace(/<\/?code\b[^>]*>/gi, "`")
      // <br> → newline (markdown soft-break)
      .replace(/<br\s*\/?>/gi, "  \n")
      // <a href="…">text</a>  → [text](href)
      .replace(
        /<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi,
        (_all, h1, h2, h3, inner) => {
          const href = h1 || h2 || h3 || "";
          const txt = decodeEntities(inner.replace(/<[^>]+>/g, "")).trim();
          if (!txt) return "";
          if (!href) return txt;
          return `[${txt}](${href})`;
        }
      );
    const text = decodeEntities(inner.replace(/<[^>]+>/g, " "))
      .replace(/[ \u00A0]+/g, " ")
      .replace(/ *\n */g, "\n")
      .trim();
    if (!text) continue;
    if (tag === "li") out.push(`- ${text}`);
    else if (tag === "blockquote") out.push(`> ${text}`);
    else if (/^h[1-6]$/.test(tag)) {
      const level = Math.min(3, parseInt(tag[1], 10)); // cap at ### inside articles
      out.push(`${"#".repeat(level + 1)} ${text}`); // shift so page title stays #1
    } else {
      // <p>
      if (text.length < 3) continue;
      out.push(text);
    }
  }
  return out;
}

export type ReadableArticle = {
  title?: string;
  byline?: string;
  markdown: string;
};

function extractTitle(html: string): string | undefined {
  const og = /<meta\b[^>]*property\s*=\s*["']og:title["'][^>]*\bcontent\s*=\s*["']([^"']+)["']/i.exec(html);
  if (og) return decodeEntities(og[1]).trim();
  const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  if (h1) return plainText(h1[1]);
  const t = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (t) return plainText(t[1]);
  return undefined;
}

function extractByline(html: string): string | undefined {
  // <meta name="author" content="…">
  const byMeta = /<meta\b[^>]*\bname\s*=\s*["']author["'][^>]*\bcontent\s*=\s*["']([^"']+)["']/i.exec(html);
  if (byMeta) return decodeEntities(byMeta[1]).trim();
  // Common byline classes
  const byClass = /<[^>]*\b(?:class|id)\s*=\s*["'][^"']*\b(?:byline|author|c-article-author)\b[^"']*["'][^>]*>([\s\S]*?)</i.exec(html);
  if (byClass) {
    const t = plainText(byClass[1]);
    if (t && t.length < 200) return t;
  }
  return undefined;
}

/**
 * Main entry point. Accepts raw HTML, returns a Markdown article body plus
 * title/byline if we can find them. If every extraction path fails, we
 * return the full plain text of the page (clipped to 20k chars) so the
 * caller still has something to save.
 */
export function extractReadable(html: string): ReadableArticle {
  const cleaned = stripBoilerplate(html);

  const title = extractTitle(cleaned);
  const byline = extractByline(cleaned);

  const container =
    extractContainer(cleaned) ||
    extractByClassName(cleaned) ||
    extractDensestDiv(cleaned);

  const blocks = blocksToMarkdown(container);

  let markdown = blocks.join("\n\n").trim();
  if (!markdown) {
    // Nothing useful was found — fall back to a flat plain-text dump.
    markdown = plainText(cleaned).slice(0, 20_000);
  }

  // Safety cap so a runaway page can't balloon the saved file.
  if (markdown.length > 30_000) markdown = markdown.slice(0, 30_000) + "\n\n…(truncated)";

  return { title, byline, markdown };
}

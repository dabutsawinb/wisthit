import { unzip } from "./zip";

/**
 * Text extraction for OOXML files (DOCX / PPTX / XLSX) using only Node
 * built-ins — no npm deps. "Good enough" extraction: collects every
 * runnable text token, preserving paragraph/slide/row breaks. Formatting
 * is intentionally dropped — the downstream LLM only cares about content.
 */

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) =>
      String.fromCodePoint(parseInt(h, 16))
    )
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)));
}

function stripTags(xml: string): string {
  return decodeXmlEntities(xml.replace(/<[^>]+>/g, ""));
}

function collectText(xml: string, tag: string): string[] {
  // Match any <ns:tag ...>content</ns:tag> regardless of namespace.
  const re = new RegExp(
    `<(?:[A-Za-z0-9]+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[A-Za-z0-9]+:)?${tag}>`,
    "g"
  );
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    out.push(stripTags(m[1]));
  }
  return out;
}

/**
 * Pull tokens out of a paragraph in document order: real text runs (`<w:t>`),
 * tab stops (`<w:tab/>`), and soft line breaks (`<w:br/>`). Preserving this
 * order matters for TOC entries where the page number sits after a tab run,
 * and for headings that span multiple runs.
 */
function extractRunTokens(xml: string): string {
  const re =
    /<(?:[A-Za-z0-9]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9]+:)?t>|<(?:[A-Za-z0-9]+:)?tab\b[^>]*\/?>|<(?:[A-Za-z0-9]+:)?br\b[^>]*\/?>/g;
  const parts: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    const full = m[0];
    if (/<(?:[A-Za-z0-9]+:)?tab\b/.test(full)) {
      parts.push("\t");
    } else if (/<(?:[A-Za-z0-9]+:)?br\b/.test(full)) {
      parts.push("\n");
    } else {
      parts.push(decodeXmlEntities(m[1] ?? ""));
    }
  }
  return parts.join("");
}

/**
 * Map a Word `w:pStyle` value to a semantic tag the renderer understands.
 * We emit a `@@...@@` sentinel at the start of each paragraph so the
 * preview renderer can classify without re-parsing styles, while keeping
 * the output still human-readable for the AI.
 */
function classifyParagraphStyle(style: string): string {
  const s = style.toLowerCase();
  if (!s) return "p";
  if (s === "title") return "title";
  // Word uses "Heading1" (no space) in styles.xml, UI shows "Heading 1".
  if (/^heading\s*1$|^(h1|heading1)$/i.test(style)) return "h1";
  if (/^heading\s*2$|^(h2|heading2)$/i.test(style)) return "h2";
  if (/^heading\s*3$|^(h3|heading3)$/i.test(style)) return "h3";
  if (/^heading\s*[4-6]$/i.test(style)) return "h4";
  if (/^toc/i.test(style)) return "toc";
  if (s.includes("subtitle")) return "subtitle";
  return "p";
}

/**
 * Pull rows × cells out of a `<w:tbl>…</w:tbl>` blob. Each cell is the
 * concatenation of its run tokens (tabs, soft breaks, text) with outer
 * whitespace trimmed. Empty rows are dropped.
 */
function extractTableRows(tblXml: string): string[][] {
  const rows: string[][] = [];
  const rowRe = /<(?:[A-Za-z0-9]+:)?tr\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9]+:)?tr>/g;
  let rm: RegExpExecArray | null;
  while ((rm = rowRe.exec(tblXml)) !== null) {
    const rowXml = rm[1];
    const cells: string[] = [];
    const cellRe = /<(?:[A-Za-z0-9]+:)?tc\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9]+:)?tc>/g;
    let cm: RegExpExecArray | null;
    while ((cm = cellRe.exec(rowXml)) !== null) {
      const txt = extractRunTokens(cm[1])
        .replace(/\r\n?/g, "\n")
        .replace(/[ \u00A0]+/g, " ")
        .replace(/^[ \t\n]+|[ \t\n]+$/g, "");
      cells.push(txt);
    }
    if (cells.some((c) => c !== "")) rows.push(cells);
  }
  return rows;
}

/** DOCX: word/document.xml → structured paragraphs with heading tags preserved. */
export function extractDocxText(bytes: Uint8Array): string {
  const files = unzip(bytes);
  const doc = files.get("word/document.xml");
  if (!doc) return "";
  let xml = doc.toString("utf8");

  // Pre-extract chart blocks. Charts are written as a pair of hidden marker
  // paragraphs carrying the original chart JSON (base64-encoded), wrapped
  // around a Word table that renders the bars. We remove the whole range
  // (markers + visual table) so the table doesn't leak through the regular
  // `<w:tbl>` pass below, and emit a `@@chart@@<json>` sentinel instead.
  const chartJson: string[] = [];
  // The negative-lookahead `(?:(?!<\/w:p>)[\s\S])*?` keeps the begin/end
  // marker matching anchored inside a single `<w:p>…</w:p>` — otherwise a
  // plain `[\s\S]*?` would match from the document's FIRST `<w:p>` and
  // hungrily swallow every heading and paragraph before the chart.
  xml = xml.replace(
    /<(?:[A-Za-z0-9]+:)?p\b[^>]*>(?:(?!<\/(?:[A-Za-z0-9]+:)?p>)[\s\S])*?@@__CHART_BEGIN__([A-Za-z0-9+/=]+)__@@(?:(?!<\/(?:[A-Za-z0-9]+:)?p>)[\s\S])*?<\/(?:[A-Za-z0-9]+:)?p>[\s\S]*?<(?:[A-Za-z0-9]+:)?p\b[^>]*>(?:(?!<\/(?:[A-Za-z0-9]+:)?p>)[\s\S])*?@@__CHART_END__@@(?:(?!<\/(?:[A-Za-z0-9]+:)?p>)[\s\S])*?<\/(?:[A-Za-z0-9]+:)?p>/g,
    (_match, b64: string) => {
      try {
        const json = Buffer.from(b64, "base64").toString("utf8");
        // Sanity-check: must parse and must have labels.
        JSON.parse(json);
        const idx = chartJson.push(json) - 1;
        return `<w:p><w:r><w:t>@@__CHRT_${idx}__@@</w:t></w:r></w:p>`;
      } catch {
        return "";
      }
    }
  );

  // Pre-extract `<w:tbl>` blocks so they don't get shredded by the paragraph
  // splitter below. Each table becomes a placeholder paragraph that we turn
  // back into a `@@table@@<json>` sentinel during the main pass.
  const tableJson: string[] = [];
  xml = xml.replace(
    /<(?:[A-Za-z0-9]+:)?tbl\b[^>]*>[\s\S]*?<\/(?:[A-Za-z0-9]+:)?tbl>/g,
    (match) => {
      const rows = extractTableRows(match);
      const idx = tableJson.push(JSON.stringify(rows)) - 1;
      return `<w:p><w:r><w:t>@@__TBL_${idx}__@@</w:t></w:r></w:p>`;
    }
  );

  // Split on paragraph boundaries.
  const paragraphs = xml.split(/<\/(?:[A-Za-z0-9]+:)?p[\s>]/);
  const out: string[] = [];
  for (const p of paragraphs) {
    if (!p.trim()) continue;

    // Detect paragraph style (Heading1, TOC1, Title, …)
    const styleMatch =
      /<(?:[A-Za-z0-9]+:)?pStyle\s+(?:[A-Za-z0-9]+:)?val\s*=\s*"([^"]+)"/.exec(
        p
      );
    const style = styleMatch ? styleMatch[1] : "";
    const tag = classifyParagraphStyle(style);

    // Detect whether every run in the paragraph is bold — a common
    // "heading without a real heading style" pattern.
    const hasAnyRun = /<(?:[A-Za-z0-9]+:)?r\b/.test(p);
    const runsBold = p.match(/<(?:[A-Za-z0-9]+:)?r\b[\s\S]*?(?=<\/(?:[A-Za-z0-9]+:)?r>)/g);
    const allBold = hasAnyRun && Array.isArray(runsBold) && runsBold.length > 0 &&
      runsBold.every((r) => /<(?:[A-Za-z0-9]+:)?b\b(?![A-Za-z])[^>]*\/?>/.test(r));

    // Gather ordered tokens, then normalise whitespace (keep tabs).
    const raw = extractRunTokens(p);
    if (!raw) continue;

    // Chart placeholder — emit the chart JSON verbatim.
    const chrtPlaceholder = /^@@__CHRT_(\d+)__@@$/.exec(raw.trim());
    if (chrtPlaceholder) {
      const idx = parseInt(chrtPlaceholder[1], 10);
      const json = chartJson[idx];
      if (json) out.push(`@@chart@@${json}`);
      continue;
    }

    // Table placeholder — emit the JSON rows verbatim.
    const tblPlaceholder = /^@@__TBL_(\d+)__@@$/.exec(raw.trim());
    if (tblPlaceholder) {
      const idx = parseInt(tblPlaceholder[1], 10);
      const json = tableJson[idx];
      if (json) out.push(`@@table@@${json}`);
      continue;
    }

    const text = raw
      .replace(/\r\n?/g, "\n")
      // collapse runs of plain spaces, but don't touch tabs
      .replace(/[ \u00A0]+/g, " ")
      // line breaks inside paragraph → markdown soft break
      .replace(/\s*\n\s*/g, "  \n")
      // trim outer whitespace but keep internal tabs
      .replace(/^[ \t]+|[ \t]+$/g, "");
    if (!text) continue;

    // TOC entries commonly look like "Title\tPageNumber". Keep the tab
    // so the client-side renderer can split and right-align.
    const looksLikeToc =
      tag === "toc" || /\t\d+\s*$/.test(text);

    const finalTag =
      looksLikeToc ? "toc"
      : tag === "p" && allBold && text.length < 100 ? "h3"
      : tag;

    // Sentinel-prefixed emit. Simple to parse on the client; doesn't
    // collide with any legitimate paragraph content.
    out.push(`@@${finalTag}@@${text}`);
  }
  return out.join("\n").trim();
}

/** PPTX: each ppt/slides/slideN.xml → <a:t> runs. */
export function extractPptxText(bytes: Uint8Array): string {
  const files = unzip(bytes);
  const slides: string[] = [];
  for (const name of files.keys()) {
    if (/^ppt\/slides\/slide\d+\.xml$/.test(name)) slides.push(name);
  }
  slides.sort((a, b) => {
    const na = parseInt(a.match(/(\d+)\.xml$/)?.[1] ?? "0", 10);
    const nb = parseInt(b.match(/(\d+)\.xml$/)?.[1] ?? "0", 10);
    return na - nb;
  });
  const out: string[] = [];
  for (let i = 0; i < slides.length; i++) {
    const xml = files.get(slides[i])!.toString("utf8");
    const runs = collectText(xml, "t");
    if (runs.length) {
      out.push(`--- Slide ${i + 1} ---`);
      out.push(runs.join(" ").replace(/\s+/g, " ").trim());
    }
  }
  return out.join("\n").trim();
}

/** XLSX: shared strings + each sheet → TSV of cell values. */
export function extractXlsxText(bytes: Uint8Array): string {
  const files = unzip(bytes);

  // Shared string table
  const strings: string[] = [];
  const ss = files.get("xl/sharedStrings.xml");
  if (ss) {
    const xml = ss.toString("utf8");
    const siRe = /<(?:[A-Za-z0-9]+:)?si\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9]+:)?si>/g;
    let m: RegExpExecArray | null;
    while ((m = siRe.exec(xml)) !== null) {
      const inner = m[1];
      const tMatches = [
        ...inner.matchAll(
          /<(?:[A-Za-z0-9]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9]+:)?t>/g
        ),
      ];
      strings.push(tMatches.map((mm) => decodeXmlEntities(mm[1])).join(""));
    }
  }

  // Sheets (ordered by numeric suffix)
  const sheetNames: string[] = [];
  for (const name of files.keys()) {
    if (/^xl\/worksheets\/sheet\d+\.xml$/.test(name)) sheetNames.push(name);
  }
  sheetNames.sort((a, b) => {
    const na = parseInt(a.match(/sheet(\d+)\.xml$/)?.[1] ?? "0", 10);
    const nb = parseInt(b.match(/sheet(\d+)\.xml$/)?.[1] ?? "0", 10);
    return na - nb;
  });

  const out: string[] = [];
  for (let i = 0; i < sheetNames.length; i++) {
    const xml = files.get(sheetNames[i])!.toString("utf8");
    out.push(`--- Sheet ${i + 1} ---`);

    const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
    let r: RegExpExecArray | null;
    while ((r = rowRe.exec(xml)) !== null) {
      const rowXml = r[1];
      const cells: string[] = [];
      const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
      let c: RegExpExecArray | null;
      while ((c = cellRe.exec(rowXml)) !== null) {
        const attrs = c[1];
        const body = c[2];
        const tAttr = /\st\s*=\s*"([^"]+)"/.exec(attrs);
        const type = tAttr ? tAttr[1] : "n";
        if (type === "s") {
          const v = /<(?:[A-Za-z0-9]+:)?v\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9]+:)?v>/.exec(
            body
          );
          if (v) {
            const idx = parseInt(v[1], 10);
            cells.push(strings[idx] ?? "");
          } else {
            cells.push("");
          }
        } else if (type === "inlineStr") {
          const texts = [
            ...body.matchAll(
              /<(?:[A-Za-z0-9]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9]+:)?t>/g
            ),
          ];
          cells.push(texts.map((mm) => decodeXmlEntities(mm[1])).join(""));
        } else {
          const v = /<(?:[A-Za-z0-9]+:)?v\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9]+:)?v>/.exec(
            body
          );
          cells.push(v ? decodeXmlEntities(v[1]) : "");
        }
      }
      if (cells.some((x) => x.trim() !== "")) out.push(cells.join("\t"));
    }
  }
  return out.join("\n").trim();
}

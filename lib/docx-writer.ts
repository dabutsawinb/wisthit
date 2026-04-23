import { writeZip } from "./zip-writer";

/**
 * Build a minimal but valid `.docx` (Word 2007+) from plain text with a
 * tiny subset of Markdown interpreted as real Word formatting:
 *
 *   `# Heading`    → Heading 1 (28pt, bold)
 *   `## Heading`   → Heading 2 (22pt, bold)
 *   `### Heading`  → Heading 3 (16pt, bold)
 *   `**bold**`     → bold run
 *   `*italic*`     → italic run
 *
 * Blank lines split paragraphs. Within a paragraph, single line breaks
 * become soft breaks (`<w:br/>`).
 *
 * The writer emits both:
 *  - `<w:pStyle>` (so our own extractor/preview recognises the heading)
 *  - direct character formatting (so Word/Pages/LibreOffice still render it
 *    correctly even though we don't ship a styles.xml part)
 *
 * Parts produced: `[Content_Types].xml`, `_rels/.rels`, `word/document.xml`.
 */

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

type Run = { text: string; bold?: boolean; italic?: boolean };

/**
 * Break a line into formatted runs.
 * - Matches `**bold**` first (greedy pair), then `*italic*`.
 * - Unpaired `*` / `**` stays literal so things like "5 * 6 = 30" survive.
 */
function parseInlineRuns(line: string): Run[] {
  const runs: Run[] = [];
  // Splitting by a capturing alternation lets us walk segments in order:
  //   plain | **bold** | plain | *italic* | plain …
  const tokens = line.split(/(\*\*[^*\n]+?\*\*|\*[^*\n]+?\*)/g);
  for (const tok of tokens) {
    if (!tok) continue;
    if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
      runs.push({ text: tok.slice(2, -2), bold: true });
    } else if (tok.startsWith("*") && tok.endsWith("*") && tok.length > 2) {
      runs.push({ text: tok.slice(1, -1), italic: true });
    } else {
      runs.push({ text: tok });
    }
  }
  return runs.filter((r) => r.text.length > 0);
}

function runXml(run: Run, extraRPr = ""): string {
  const rPrInner =
    (run.bold ? "<w:b/>" : "") +
    (run.italic ? "<w:i/>" : "") +
    extraRPr;
  const rPr = rPrInner ? `<w:rPr>${rPrInner}</w:rPr>` : "";
  return `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(run.text)}</w:t></w:r>`;
}

/** Detect a leading `#`/`##`/`###` and return the heading level + stripped text. */
function detectHeading(
  line: string
): { level: 1 | 2 | 3; text: string } | null {
  const m = /^(#{1,3})\s+(.+?)\s*$/.exec(line);
  if (!m) return null;
  return { level: m[1].length as 1 | 2 | 3, text: m[2] };
}

/** Pipe-table helpers. GFM-style `| c1 | c2 |` with a `|---|---|` separator. */
function isTableRow(line: string): boolean {
  return /^\s*\|.*\|\s*$/.test(line);
}
function isTableSeparator(line: string): boolean {
  return /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
}
function splitCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|\s*$/, "");
  return trimmed.split("|").map((c) => c.trim());
}

/** Build a Word <w:tbl> with bordered cells. Header row is bold. */
function tableXml(header: string[], rows: string[][]): string {
  const numCols = Math.max(header.length, ...rows.map((r) => r.length), 1);
  // Total table width ~9000 twips (≈ 6.25 in, sits inside 1-inch margins).
  const colWidth = Math.floor(9000 / numCols);

  const tblPr =
    `<w:tblPr>` +
    `<w:tblW w:w="5000" w:type="pct"/>` +
    `<w:tblBorders>` +
    `<w:top w:val="single" w:sz="4" w:color="auto"/>` +
    `<w:left w:val="single" w:sz="4" w:color="auto"/>` +
    `<w:bottom w:val="single" w:sz="4" w:color="auto"/>` +
    `<w:right w:val="single" w:sz="4" w:color="auto"/>` +
    `<w:insideH w:val="single" w:sz="4" w:color="auto"/>` +
    `<w:insideV w:val="single" w:sz="4" w:color="auto"/>` +
    `</w:tblBorders>` +
    `</w:tblPr>`;

  const tblGrid =
    `<w:tblGrid>` +
    Array.from({ length: numCols }, () => `<w:gridCol w:w="${colWidth}"/>`).join("") +
    `</w:tblGrid>`;

  const cellXml = (text: string, headerCell: boolean): string => {
    const runs = parseInlineRuns(text).map((r) =>
      headerCell ? { ...r, bold: true } : r
    );
    const runsXml =
      runs.length > 0
        ? runs.map((r) => runXml(r)).join("")
        : `<w:r><w:t xml:space="preserve"></w:t></w:r>`;
    const shd = headerCell
      ? `<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>`
      : "";
    return (
      `<w:tc>` +
      `<w:tcPr><w:tcW w:w="${colWidth}" w:type="dxa"/>${shd}</w:tcPr>` +
      `<w:p>${runsXml}</w:p>` +
      `</w:tc>`
    );
  };

  const headerRow =
    `<w:tr><w:trPr><w:tblHeader/></w:trPr>` +
    Array.from({ length: numCols }, (_, i) => cellXml(header[i] ?? "", true)).join("") +
    `</w:tr>`;

  const bodyRowsXml = rows
    .map(
      (row) =>
        `<w:tr>` +
        Array.from({ length: numCols }, (_, i) => cellXml(row[i] ?? "", false)).join("") +
        `</w:tr>`
    )
    .join("");

  return `<w:tbl>${tblPr}${tblGrid}${headerRow}${bodyRowsXml}</w:tbl>`;
}

// ─── Chart (bar) support ─────────────────────────────────────────────────
// Syntax inside the source markdown:
//
//   ```chart
//   type: bar
//   title: My Chart Title
//
//   | Label | Value |
//   |-------|-------|
//   | Foo   | 12    |
//   | Bar   | 7     |
//   ```
//
// The writer produces a real Word bar chart (outer table: label / value /
// shaded bar cell) *and* a hidden paragraph pair carrying the original data
// as base64 JSON. The extractor uses that pair to emit `@@chart@@<json>`
// so the in-app preview can re-render the chart natively.
export type ChartData = {
  type: "bar";
  title?: string;
  headerLabel: string;
  headerValue: string;
  labels: string[];
  values: number[];
  rawValues: string[];
};

function isChartFenceStart(line: string): boolean {
  return /^\s*```+\s*chart\b/i.test(line);
}
function isFenceEnd(line: string): boolean {
  return /^\s*```+\s*$/.test(line);
}

function parseChartBlock(lines: string[]): ChartData | null {
  let title: string | undefined;
  const type: "bar" = "bar";
  let headerLabel = "Label";
  let headerValue = "Value";
  let metaLabelHeader: string | undefined;
  let metaValueHeader: string | undefined;

  let i = 0;
  // Metadata lines (key: value) until blank line or first table row.
  while (i < lines.length) {
    const ln = lines[i];
    if (ln.trim() === "") { i++; break; }
    if (isTableRow(ln)) break;
    const m = /^\s*(\w+)\s*:\s*(.+?)\s*$/.exec(ln);
    if (m) {
      const key = m[1].toLowerCase();
      if (key === "title") title = m[2];
      else if (key === "label" || key === "x" || key === "xaxis") metaLabelHeader = m[2];
      else if (key === "value" || key === "y" || key === "yaxis") metaValueHeader = m[2];
      // "type" is accepted but we only ship bar charts today.
    }
    i++;
  }
  while (i < lines.length && lines[i].trim() === "") i++;

  if (i >= lines.length || !isTableRow(lines[i])) {
    return null;
  }

  // Proper GFM table: header row + separator row, then data rows.
  // Lenient form: only data rows, no header, no separator — we treat every
  // pipe row as data and fall back to metadata-supplied or default headers.
  const hasProperHeader =
    i + 1 < lines.length && isTableSeparator(lines[i + 1]);

  if (hasProperHeader) {
    const header = splitCells(lines[i]);
    if (header.length >= 2) {
      headerLabel = header[0];
      headerValue = header[1];
    }
    i += 2;
  } else {
    if (metaLabelHeader) headerLabel = metaLabelHeader;
    if (metaValueHeader) headerValue = metaValueHeader;
  }

  const labels: string[] = [];
  const values: number[] = [];
  const rawValues: string[] = [];
  while (i < lines.length) {
    const ln = lines[i];
    if (ln.trim() === "") { i++; continue; }
    // Skip any stray separator row that appears inside the data block.
    if (isTableSeparator(ln)) { i++; continue; }
    if (!isTableRow(ln)) break;
    const row = splitCells(ln);
    if (row.length >= 2) {
      labels.push(row[0]);
      rawValues.push(row[1]);
      const num = parseFloat(row[1].replace(/[^0-9.\-]/g, ""));
      values.push(Number.isFinite(num) ? num : 0);
    }
    i++;
  }
  if (labels.length === 0) return null;
  return { type, title, headerLabel, headerValue, labels, values, rawValues };
}

/**
 * Render a bar chart as a Word table. The "bar" column of each data row
 * hosts a nested 1×2 table — the left cell is shaded solid green and its
 * width is proportional to value/max, the right cell fills the remainder.
 * The result looks like a horizontal bar chart in Word / Pages / LibreOffice.
 */
function chartXml(chart: ChartData): string {
  const LABEL_W = 2200;
  const VALUE_W = 1200;
  const BAR_W = 5600;
  const TOTAL = LABEL_W + VALUE_W + BAR_W;

  const max = Math.max(...chart.values, 0.00001);

  const tblPr =
    `<w:tblPr>` +
    `<w:tblW w:w="${TOTAL}" w:type="dxa"/>` +
    `<w:tblBorders>` +
    `<w:top w:val="single" w:sz="4" w:color="E5E7EB"/>` +
    `<w:left w:val="single" w:sz="4" w:color="E5E7EB"/>` +
    `<w:bottom w:val="single" w:sz="4" w:color="E5E7EB"/>` +
    `<w:right w:val="single" w:sz="4" w:color="E5E7EB"/>` +
    `<w:insideH w:val="single" w:sz="4" w:color="E5E7EB"/>` +
    `</w:tblBorders>` +
    `</w:tblPr>`;

  const tblGrid =
    `<w:tblGrid>` +
    `<w:gridCol w:w="${LABEL_W}"/>` +
    `<w:gridCol w:w="${VALUE_W}"/>` +
    `<w:gridCol w:w="${BAR_W}"/>` +
    `</w:tblGrid>`;

  const rowsXml: string[] = [];

  if (chart.title) {
    rowsXml.push(
      `<w:tr>` +
      `<w:tc>` +
      `<w:tcPr>` +
      `<w:tcW w:w="${TOTAL}" w:type="dxa"/>` +
      `<w:gridSpan w:val="3"/>` +
      `<w:shd w:val="clear" w:color="auto" w:fill="F3F4F6"/>` +
      `</w:tcPr>` +
      `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>` +
      `<w:r><w:rPr><w:b/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr>` +
      `<w:t xml:space="preserve">${escapeXml(chart.title)}</w:t></w:r>` +
      `</w:p>` +
      `</w:tc>` +
      `</w:tr>`
    );
  }

  // Header row.
  const headerCell = (text: string, w: number): string =>
    `<w:tc>` +
    `<w:tcPr>` +
    `<w:tcW w:w="${w}" w:type="dxa"/>` +
    `<w:shd w:val="clear" w:color="auto" w:fill="F9FAFB"/>` +
    `</w:tcPr>` +
    `<w:p><w:r><w:rPr><w:b/></w:rPr>` +
    `<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>` +
    `</w:tc>`;
  rowsXml.push(
    `<w:tr><w:trPr><w:tblHeader/></w:trPr>` +
    headerCell(chart.headerLabel, LABEL_W) +
    headerCell(chart.headerValue, VALUE_W) +
    headerCell("", BAR_W) +
    `</w:tr>`
  );

  for (let k = 0; k < chart.labels.length; k++) {
    const label = chart.labels[k];
    const raw = chart.rawValues[k];
    const ratio = Math.min(1, Math.max(0, chart.values[k] / max));
    // Keep at least a sliver so zero bars are still visible.
    const fillW = Math.max(40, Math.round(ratio * (BAR_W - 40)));
    const restW = Math.max(40, BAR_W - fillW);

    const nested =
      `<w:tbl>` +
      `<w:tblPr>` +
      `<w:tblW w:w="${BAR_W}" w:type="dxa"/>` +
      `<w:tblBorders>` +
      `<w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/>` +
      `<w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/>` +
      `</w:tblBorders>` +
      `</w:tblPr>` +
      `<w:tblGrid>` +
      `<w:gridCol w:w="${fillW}"/>` +
      `<w:gridCol w:w="${restW}"/>` +
      `</w:tblGrid>` +
      `<w:tr>` +
      `<w:tc>` +
      `<w:tcPr>` +
      `<w:tcW w:w="${fillW}" w:type="dxa"/>` +
      `<w:shd w:val="clear" w:color="auto" w:fill="22C55E"/>` +
      `</w:tcPr>` +
      `<w:p><w:pPr><w:rPr><w:sz w:val="4"/></w:rPr></w:pPr></w:p>` +
      `</w:tc>` +
      `<w:tc>` +
      `<w:tcPr><w:tcW w:w="${restW}" w:type="dxa"/></w:tcPr>` +
      `<w:p><w:pPr><w:rPr><w:sz w:val="4"/></w:rPr></w:pPr></w:p>` +
      `</w:tc>` +
      `</w:tr>` +
      `</w:tbl>` +
      // A paragraph after a nested table is required by the Word schema.
      `<w:p><w:pPr><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>`;

    rowsXml.push(
      `<w:tr>` +
      // Label
      `<w:tc>` +
      `<w:tcPr><w:tcW w:w="${LABEL_W}" w:type="dxa"/></w:tcPr>` +
      `<w:p><w:r><w:t xml:space="preserve">${escapeXml(label)}</w:t></w:r></w:p>` +
      `</w:tc>` +
      // Value
      `<w:tc>` +
      `<w:tcPr><w:tcW w:w="${VALUE_W}" w:type="dxa"/></w:tcPr>` +
      `<w:p><w:pPr><w:jc w:val="right"/></w:pPr>` +
      `<w:r><w:t xml:space="preserve">${escapeXml(raw)}</w:t></w:r></w:p>` +
      `</w:tc>` +
      // Bar (nested table)
      `<w:tc>` +
      `<w:tcPr>` +
      `<w:tcW w:w="${BAR_W}" w:type="dxa"/>` +
      `<w:vAlign w:val="center"/>` +
      `</w:tcPr>` +
      nested +
      `</w:tc>` +
      `</w:tr>`
    );
  }

  return `<w:tbl>${tblPr}${tblGrid}${rowsXml.join("")}</w:tbl>`;
}

/**
 * Wrap the chart XML with hidden "marker" paragraphs that carry the original
 * chart data as base64 JSON. The extractor uses the markers to emit a
 * `@@chart@@<json>` sentinel so the preview can re-render the chart without
 * having to reverse-engineer the bar-table XML.
 */
function chartWithMarkers(chart: ChartData): string {
  const b64 = Buffer.from(JSON.stringify(chart), "utf8").toString("base64");
  const begin =
    `<w:p><w:r><w:rPr><w:vanish/><w:sz w:val="2"/></w:rPr>` +
    `<w:t xml:space="preserve">@@__CHART_BEGIN__${b64}__@@</w:t>` +
    `</w:r></w:p>`;
  const end =
    `<w:p><w:r><w:rPr><w:vanish/><w:sz w:val="2"/></w:rPr>` +
    `<w:t xml:space="preserve">@@__CHART_END__@@</w:t>` +
    `</w:r></w:p>`;
  return begin + chartXml(chart) + end;
}

/**
 * Direct-formatting to apply to every run inside a heading paragraph, so the
 * result looks right even in readers that ignore `<w:pStyle>`. Sizes are in
 * half-points (Word's native unit): 56 = 28pt, 44 = 22pt, 32 = 16pt.
 */
const HEADING_RPR: Record<1 | 2 | 3, string> = {
  1: "<w:b/><w:sz w:val=\"56\"/><w:szCs w:val=\"56\"/>",
  2: "<w:b/><w:sz w:val=\"44\"/><w:szCs w:val=\"44\"/>",
  3: "<w:b/><w:sz w:val=\"32\"/><w:szCs w:val=\"32\"/>",
};

function paragraphXml(line: string, isHeading?: 1 | 2 | 3): string {
  const runs = parseInlineRuns(line);
  const extra = isHeading ? HEADING_RPR[isHeading] : "";
  const runXmls = runs.map((r) => runXml(r, extra)).join("");
  const pPr = isHeading
    ? `<w:pPr><w:pStyle w:val="Heading${isHeading}"/></w:pPr>`
    : "";
  return `<w:p>${pPr}${runXmls}</w:p>`;
}

/**
 * Walk through a block's lines and emit XML for mixed content: headings,
 * pipe tables, and regular paragraphs can all live in the same block.
 */
function emitBlock(lines: string[], out: string[]): void {
  let i = 0;
  while (i < lines.length) {
    // Pipe table detection — header row followed by a separator row.
    if (
      i + 1 < lines.length &&
      isTableRow(lines[i]) &&
      isTableSeparator(lines[i + 1])
    ) {
      const header = splitCells(lines[i]);
      const rows: string[][] = [];
      let j = i + 2;
      while (j < lines.length && isTableRow(lines[j])) {
        rows.push(splitCells(lines[j]));
        j++;
      }
      out.push(tableXml(header, rows));
      i = j;
      continue;
    }

    // Heading on its own line.
    const h = detectHeading(lines[i]);
    if (h) {
      out.push(paragraphXml(h.text, h.level));
      i++;
      continue;
    }

    // Collect consecutive plain lines into a single paragraph with soft
    // breaks between them. Stop when we hit the start of a table/heading
    // so those get their own dedicated emission above.
    const textLines: string[] = [];
    while (i < lines.length) {
      const ln = lines[i];
      if (
        i + 1 < lines.length &&
        isTableRow(ln) &&
        isTableSeparator(lines[i + 1])
      )
        break;
      if (detectHeading(ln)) break;
      textLines.push(ln);
      i++;
    }
    if (textLines.length === 0) continue;

    if (textLines.length === 1) {
      out.push(paragraphXml(textLines[0]));
    } else {
      const runs: string[] = [];
      textLines.forEach((ln, idx) => {
        if (idx > 0) runs.push(`<w:r><w:br/></w:r>`);
        for (const r of parseInlineRuns(ln)) runs.push(runXml(r));
      });
      out.push(`<w:p>${runs.join("")}</w:p>`);
    }
  }
}

function textToParagraphs(text: string): string {
  const normalised = text.replace(/\r\n?/g, "\n");
  const lines = normalised.split("\n");

  // First pass: slice the stream into "chart fence" blocks and plain text
  // blocks. Chart fences are extracted whole because they can contain blank
  // lines internally (metadata + table separated by a blank line).
  type Block =
    | { kind: "chart"; chart: ChartData }
    | { kind: "text"; lines: string[] };
  const blocks: Block[] = [];
  let buffer: string[] = [];
  const flushText = () => {
    // Drop leading/trailing blank lines so the paragraph splitter doesn't
    // glue an empty "soft-break" paragraph onto the surrounding content.
    while (buffer.length > 0 && buffer[0].trim() === "") buffer.shift();
    while (buffer.length > 0 && buffer[buffer.length - 1].trim() === "") buffer.pop();
    if (buffer.length > 0) {
      blocks.push({ kind: "text", lines: buffer });
      buffer = [];
    }
  };

  let i = 0;
  while (i < lines.length) {
    if (isChartFenceStart(lines[i])) {
      flushText();
      i++; // consume opening ```chart
      const fenceLines: string[] = [];
      while (i < lines.length && !isFenceEnd(lines[i])) {
        fenceLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // consume closing ```
      const chart = parseChartBlock(fenceLines);
      if (chart) {
        blocks.push({ kind: "chart", chart });
      } else {
        // Malformed fence → emit the raw lines as plain text so we don't
        // silently swallow user content.
        blocks.push({ kind: "text", lines: fenceLines });
      }
      continue;
    }
    buffer.push(lines[i]);
    i++;
  }
  flushText();

  // Second pass: expand each block to Word XML.
  const paraXml: string[] = [];
  for (const blk of blocks) {
    if (blk.kind === "chart") {
      paraXml.push(chartWithMarkers(blk.chart));
      continue;
    }
    const joined = blk.lines.join("\n");
    const paragraphs = joined.split(/\n{2,}/);
    for (const p of paragraphs) {
      const plines = p
        .split("\n")
        .filter((l, idx, arr) => !(idx === arr.length - 1 && l === ""));
      if (plines.length === 0) continue;
      emitBlock(plines, paraXml);
    }
  }

  // Word wants at least one paragraph in the body.
  if (paraXml.length === 0) paraXml.push(`<w:p/>`);
  return paraXml.join("");
}

export function buildDocxFromText(text: string): Buffer {
  const body = textToParagraphs(text ?? "");
  const documentXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    `<w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body>` +
    `</w:document>`;

  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
    `</Types>`;

  const rels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
    `</Relationships>`;

  return writeZip([
    { name: "[Content_Types].xml", data: contentTypes },
    { name: "_rels/.rels", data: rels },
    { name: "word/document.xml", data: documentXml },
  ]);
}

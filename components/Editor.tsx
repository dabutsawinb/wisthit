"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

const MonacoEditor = dynamic(
  () => import("@monaco-editor/react").then((m) => m.default),
  {
    ssr: false,
    loading: () => (
      <div className="p-6 text-sm text-ink-400">Loading editor…</div>
    ),
  }
);

type SaveStatus = "idle" | "dirty" | "saving" | "saved" | "error";
type FileKind = "text" | "image" | "document" | "audio" | "video" | "binary";

type Props = {
  path: string | null;
  onAskAI?: (selectedText: string, action: "explain" | "refactor" | "test") => void;
};

type TextState = {
  kind: "text";
  content: string;
  language: string;
  size: number;
  modifiedAt?: string;
};
type BinaryState = {
  kind: Exclude<FileKind, "text">;
  size: number;
  modifiedAt?: string;
  mimeType: string;
};
type FileState = TextState | BinaryState;

function useDebounced<T>(value: T, delay: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return v;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function isMarkdownPath(p: string | null): boolean {
  if (!p) return false;
  return /\.(md|markdown|mdown|mkd)$/i.test(p);
}

export function Editor({ path, onAskAI }: Props) {
  const [file, setFile] = useState<FileState | null>(null);
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [selection, setSelection] = useState<string>("");
  // For .md files: "preview" renders formatted markdown, "source" opens Monaco.
  // Default to preview so journal articles look like articles, not code.
  const [mdView, setMdView] = useState<"preview" | "source">("preview");

  const editorRef = useRef<any>(null);
  const lastSavedRef = useRef<string>("");

  useEffect(() => {
    if (!path) {
      setFile(null);
      return;
    }
    // Reset the md view mode when opening a different file so the default
    // (preview) wins on every new journal article the user opens.
    setMdView("preview");
    let cancelled = false;
    (async () => {
      setStatus("idle");
      setError(null);
      setFile(null);
      try {
        const res = await fetch(`/api/files/read?path=${encodeURIComponent(path)}`);
        const json = await res.json();
        if (!json.ok) throw new Error(json.error);
        if (cancelled) return;
        const d = json.data;
        if (d.kind === "text" && typeof d.content === "string") {
          setFile({
            kind: "text",
            content: d.content,
            language: d.language ?? "plaintext",
            size: d.size,
            modifiedAt: d.modifiedAt,
          });
          lastSavedRef.current = d.content;
        } else {
          setFile({
            kind: d.kind,
            size: d.size,
            modifiedAt: d.modifiedAt,
            mimeType: d.mimeType,
          });
          lastSavedRef.current = "";
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "unknown error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [path]);

  const currentText = file?.kind === "text" ? file.content : "";
  const debouncedContent = useDebounced(currentText, 600);
  useEffect(() => {
    if (!path || !file || file.kind !== "text") return;
    if (debouncedContent === lastSavedRef.current) return;
    const controller = new AbortController();
    (async () => {
      try {
        setStatus("saving");
        const res = await fetch("/api/files/write", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ path, content: debouncedContent }),
          signal: controller.signal,
        });
        const json = await res.json();
        if (!json.ok) throw new Error(json.error);
        lastSavedRef.current = debouncedContent;
        setStatus("saved");
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setStatus("error");
        setError(e instanceof Error ? e.message : "unknown error");
      }
    })();
    return () => controller.abort();
  }, [debouncedContent, path, file]);

  const handleChange = useCallback((v: string | undefined) => {
    if (v === undefined) return;
    setFile((prev) =>
      prev && prev.kind === "text" ? { ...prev, content: v } : prev
    );
    setStatus("dirty");
  }, []);

  const onMount = useCallback((editor: any) => {
    editorRef.current = editor;
    editor.onDidChangeCursorSelection(() => {
      const model = editor.getModel();
      const sel = editor.getSelection();
      if (!model || !sel) return;
      setSelection(model.getValueInRange(sel));
    });
  }, []);

  const askAI = (action: "explain" | "refactor" | "test") => {
    if (!onAskAI || !file || file.kind !== "text") return;
    const text =
      selection && selection.trim().length > 0 ? selection : file.content;
    if (!text.trim()) return;
    onAskAI(text, action);
  };

  const badge = useMemo(() => {
    const map: Record<SaveStatus, { label: string; cls: string }> = {
      idle: { label: "—", cls: "bg-paper-100 text-ink-500" },
      dirty: { label: "● unsaved", cls: "bg-amber-50 text-amber-700" },
      saving: { label: "saving…", cls: "bg-brand-50 text-brand-700" },
      saved: { label: "✓ saved", cls: "bg-brand-50 text-brand-700" },
      error: { label: "⚠ error", cls: "bg-red-50 text-red-700" },
    };
    return map[status];
  }, [status]);

  if (!path) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="text-center max-w-sm px-6">
          <div className="mx-auto w-16 h-16 rounded-2xl bg-brand-50 flex items-center justify-center mb-4">
            <svg viewBox="0 0 24 24" className="w-8 h-8 text-brand-500" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M6 4h9l4 4v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z" />
              <path d="M15 4v4h4" strokeLinejoin="round" />
              <path d="M9 13h6M9 17h4" strokeLinecap="round" />
            </svg>
          </div>
          <h2 className="text-base font-semibold text-ink-900">เริ่มต้นด้วยการเลือกไฟล์</h2>
          <p className="text-sm text-ink-500 mt-1.5">
            เลือกไฟล์จากแผงด้านซ้าย หรือเพิ่มไฟล์ใหม่เพื่อเปิดในโปรแกรมแก้ไข
          </p>
        </div>
      </div>
    );
  }

  if (error && !file) {
    return (
      <div className="h-full flex items-center justify-center text-sm text-red-600">
        ⚠ {error}
      </div>
    );
  }

  const isText = file?.kind === "text";
  const isMarkdown = isText && isMarkdownPath(path);
  const rawUrl = `/api/files/raw?path=${encodeURIComponent(path)}`;
  const downloadUrl = `${rawUrl}&download=1`;

  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center justify-between px-4 py-2 border-b border-paper-200 bg-white">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono text-sm text-ink-700 truncate">{path}</span>
          {isText ? (
            <span
              className={clsx(
                "ml-1 px-2 py-0.5 rounded-full text-[11px] font-medium",
                badge.cls
              )}
            >
              {badge.label}
            </span>
          ) : (
            file && (
              <span className="ml-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-paper-100 text-ink-500">
                {file.kind} · {formatBytes(file.size)}
              </span>
            )
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {isText ? (
            <>
              {isMarkdown && (
                <div className="flex items-center rounded-full bg-paper-100 p-0.5 mr-1">
                  <ViewTab
                    active={mdView === "preview"}
                    onClick={() => setMdView("preview")}
                  >
                    👁 Preview
                  </ViewTab>
                  <ViewTab
                    active={mdView === "source"}
                    onClick={() => setMdView("source")}
                  >
                    &lt;/&gt; Source
                  </ViewTab>
                </div>
              )}
              <ActionBtn onClick={() => askAI("explain")} disabled={!onAskAI}>
                🧠 Explain
              </ActionBtn>
              <ActionBtn onClick={() => askAI("refactor")} disabled={!onAskAI}>
                ✨ Refactor
              </ActionBtn>
              <ActionBtn onClick={() => askAI("test")} disabled={!onAskAI}>
                🧪 Tests
              </ActionBtn>
            </>
          ) : (
            file && (
              <a
                href={downloadUrl}
                className="rounded-full px-2.5 py-1 text-xs bg-brand-500 hover:bg-brand-600 text-white transition"
              >
                ⬇ ดาวน์โหลด
              </a>
            )
          )}
        </div>
      </div>
      <div className="flex-1 min-h-0 bg-white">
        {file?.kind === "text" && isMarkdown && mdView === "preview" && (
          <MarkdownPreview text={file.content} />
        )}

        {file?.kind === "text" &&
          (!isMarkdown || mdView === "source") && (
            <MonacoEditor
              height="100%"
              language={file.language}
              value={file.content}
              onChange={handleChange}
              onMount={onMount}
              options={{
                fontSize: 13,
                minimap: { enabled: false },
                automaticLayout: true,
                wordWrap: "on",
                tabSize: 2,
                scrollBeyondLastLine: false,
                padding: { top: 12, bottom: 12 },
                renderLineHighlight: "line",
                fontFamily:
                  "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace",
              }}
              theme="vs"
            />
          )}

        {file?.kind === "image" && (
          <div className="h-full overflow-auto flex items-center justify-center bg-paper-100 p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={rawUrl}
              alt={path}
              className="max-w-full max-h-full object-contain rounded-lg shadow-soft bg-white"
            />
          </div>
        )}

        {file?.kind === "document" && file.mimeType === "application/pdf" && (
          <object
            data={rawUrl}
            type="application/pdf"
            className="w-full h-full"
          >
            <DocumentFallback
              path={path}
              kind={file.kind}
              size={file.size}
              downloadUrl={downloadUrl}
            />
          </object>
        )}

        {file?.kind === "document" && file.mimeType !== "application/pdf" && (
          <DocumentPreview
            path={path}
            size={file.size}
            downloadUrl={downloadUrl}
          />
        )}

        {file?.kind === "audio" && (
          <div className="h-full flex items-center justify-center p-6 bg-paper-100">
            <audio controls src={rawUrl} className="w-full max-w-lg">
              Your browser does not support the audio element.
            </audio>
          </div>
        )}

        {file?.kind === "video" && (
          <div className="h-full flex items-center justify-center p-4 bg-paper-100">
            <video
              controls
              src={rawUrl}
              className="max-w-full max-h-full rounded-lg bg-black"
            />
          </div>
        )}

        {file?.kind === "binary" && (
          <DocumentFallback
            path={path}
            kind="binary"
            size={file.size}
            downloadUrl={downloadUrl}
          />
        )}
      </div>
    </div>
  );
}

/**
 * Best-effort preview for office docs (.docx / .pptx / .xlsx).
 * Fetches plain-text extraction from /api/files/extract and renders it
 * with format-specific layout: Word as paragraphs, Excel as a table,
 * PowerPoint as stacked slide blocks.
 */
function DocumentPreview({
  path,
  size,
  downloadUrl,
}: {
  path: string;
  size: number;
  downloadUrl: string;
}) {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "ready"; text: string; truncated: boolean }
    | { kind: "unsupported"; reason?: string }
    | { kind: "error"; error: string }
  >({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    setState({ kind: "loading" });
    (async () => {
      try {
        const res = await fetch(
          `/api/files/extract?path=${encodeURIComponent(path)}`
        );
        const json = await res.json();
        if (!json.ok) throw new Error(json.error || "extract failed");
        if (cancelled) return;
        const d = json.data;
        if (d.unsupported) {
          setState({ kind: "unsupported", reason: d.kind });
          return;
        }
        if (typeof d.text !== "string" || !d.text.trim()) {
          setState({ kind: "unsupported", reason: "empty" });
          return;
        }
        setState({
          kind: "ready",
          text: d.text,
          truncated: !!d.truncated,
        });
      } catch (e) {
        if (cancelled) return;
        setState({
          kind: "error",
          error: e instanceof Error ? e.message : "unknown error",
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [path]);

  if (state.kind === "loading") {
    return (
      <div className="h-full flex items-center justify-center text-sm text-ink-400">
        กำลังอ่านไฟล์…
      </div>
    );
  }

  if (state.kind === "error") {
    return (
      <div className="h-full flex items-center justify-center p-6">
        <div className="max-w-md text-center text-sm text-red-700 bg-red-50 border border-red-100 rounded-xl px-4 py-3">
          ⚠ อ่านไฟล์ไม่สำเร็จ: {state.error}
        </div>
      </div>
    );
  }

  if (state.kind === "unsupported") {
    return (
      <DocumentFallback
        path={path}
        kind="document"
        size={size}
        downloadUrl={downloadUrl}
      />
    );
  }

  // state.kind === "ready"
  const body = (() => {
    if (ext === "xlsx" || ext === "xls" || ext === "csv" || ext === "tsv") {
      return <ExcelTablePreview text={state.text} />;
    }
    if (ext === "pptx") {
      return <SlidePreview text={state.text} />;
    }
    return <WordPreview text={state.text} />;
  })();

  return (
    <div className="h-full overflow-auto bg-paper-50">
      <div className="max-w-3xl mx-auto px-6 py-6">
        <div className="bg-white rounded-2xl border border-paper-200 shadow-soft p-8">
          {body}
        </div>
        {state.truncated && (
          <p className="text-[11px] text-ink-400 text-center mt-3">
            เนื้อหายาวเกินขีดจำกัดแสดงผล แสดงเฉพาะส่วนแรก —{" "}
            <a
              href={downloadUrl}
              className="text-brand-700 underline underline-offset-2"
            >
              ดาวน์โหลดไฟล์เต็ม
            </a>
          </p>
        )}
      </div>
    </div>
  );
}

type ChartData = {
  type: "bar";
  title?: string;
  headerLabel: string;
  headerValue: string;
  labels: string[];
  values: number[];
  rawValues: string[];
};

type DocBlock =
  | { tag: "title" | "subtitle" | "h1" | "h2" | "h3" | "h4" | "p"; text: string }
  | { tag: "toc"; label: string; page: string }
  | { tag: "table"; rows: string[][] }
  | { tag: "chart"; data: ChartData };

/**
 * Parse the `@@tag@@text` format emitted by `extractDocxText`. Lines without
 * a sentinel fall back to plain paragraphs so legacy output still renders.
 */
function parseDocBlocks(text: string): DocBlock[] {
  const lines = text.split("\n");
  const blocks: DocBlock[] = [];
  const tagRe = /^@@(title|subtitle|h1|h2|h3|h4|p|toc|table|chart)@@([\s\S]*)$/;
  for (const raw of lines) {
    if (!raw.trim()) continue;
    const m = tagRe.exec(raw);
    const tag = (m?.[1] as DocBlock["tag"]) ?? "p";
    const body = m ? m[2] : raw;
    if (tag === "toc") {
      // Split off the trailing page number so we can right-align it.
      const tocMatch = /^(.*?)[\t ]+(\d+)\s*$/.exec(body);
      if (tocMatch) {
        blocks.push({ tag: "toc", label: tocMatch[1].trim(), page: tocMatch[2] });
      } else {
        blocks.push({ tag: "p", text: body });
      }
    } else if (tag === "table") {
      try {
        const rows = JSON.parse(body) as unknown;
        if (
          Array.isArray(rows) &&
          rows.every(
            (r) => Array.isArray(r) && r.every((c) => typeof c === "string")
          )
        ) {
          blocks.push({ tag: "table", rows: rows as string[][] });
          continue;
        }
      } catch {
        /* fall through to plain paragraph */
      }
      blocks.push({ tag: "p", text: body });
    } else if (tag === "chart") {
      try {
        const data = JSON.parse(body) as ChartData;
        if (
          data &&
          Array.isArray(data.labels) &&
          Array.isArray(data.values) &&
          data.labels.length > 0
        ) {
          blocks.push({ tag: "chart", data });
          continue;
        }
      } catch {
        /* fall through to plain paragraph */
      }
      blocks.push({ tag: "p", text: body });
    } else {
      blocks.push({ tag, text: body });
    }
  }
  return blocks;
}

/**
 * Render the plain-text output with typography that matches a report:
 * centered title, bold headings with real size hierarchy, TOC rows with
 * right-aligned page numbers and dotted leaders.
 */
function WordPreview({ text }: { text: string }) {
  const blocks = parseDocBlocks(text);

  return (
    <div className="text-ink-900 leading-relaxed">
      {blocks.map((b, i) => {
        switch (b.tag) {
          case "title":
            return (
              <h1
                key={i}
                className="text-3xl font-bold tracking-tight text-center mt-2 mb-5"
              >
                {b.text}
              </h1>
            );
          case "subtitle":
            return (
              <p
                key={i}
                className="text-lg text-ink-700 text-center italic mb-4"
              >
                {b.text}
              </p>
            );
          case "h1":
            return (
              <h2
                key={i}
                className="text-2xl font-bold tracking-tight mt-7 mb-3 pb-1.5 border-b border-paper-200"
              >
                {b.text}
              </h2>
            );
          case "h2":
            return (
              <h3 key={i} className="text-xl font-semibold mt-6 mb-2.5">
                {b.text}
              </h3>
            );
          case "h3":
            return (
              <h4 key={i} className="text-base font-semibold mt-5 mb-2">
                {b.text}
              </h4>
            );
          case "h4":
            return (
              <h5 key={i} className="text-[15px] font-semibold mt-4 mb-1.5">
                {b.text}
              </h5>
            );
          case "toc":
            return (
              <div
                key={i}
                className="flex items-baseline gap-2 text-[14px] my-1"
              >
                <span>{b.label}</span>
                <span className="flex-1 border-b border-dotted border-paper-300 translate-y-[-4px]" />
                <span className="tabular-nums text-ink-600">{b.page}</span>
              </div>
            );
          case "chart": {
            const data = b.data;
            const max = Math.max(...data.values, 0.0001);
            return (
              <div
                key={i}
                className="my-5 rounded-xl border border-paper-200 overflow-hidden"
              >
                {data.title && (
                  <div className="bg-paper-100 text-center font-semibold py-2 px-3 text-[14px] text-ink-900 border-b border-paper-200">
                    {data.title}
                  </div>
                )}
                <div className="p-4 space-y-2.5">
                  {data.labels.map((label, j) => {
                    const v = data.values[j] ?? 0;
                    const raw = data.rawValues?.[j] ?? String(v);
                    const pct = Math.max(
                      2,
                      Math.min(100, (v / max) * 100)
                    );
                    return (
                      <div
                        key={j}
                        className="flex items-center gap-3 text-[13px]"
                      >
                        <div className="w-28 shrink-0 text-ink-800 truncate">
                          {label}
                        </div>
                        <div className="w-16 shrink-0 text-right tabular-nums text-ink-700">
                          {raw}
                        </div>
                        <div className="flex-1 h-5 rounded bg-paper-100 overflow-hidden">
                          <div
                            className="h-full bg-brand-500"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          }
          case "table": {
            const rows = b.rows;
            if (rows.length === 0) return null;
            const maxCols = rows.reduce((n, r) => Math.max(n, r.length), 0);
            const [headerRow, ...bodyRows] = rows;
            return (
              <div key={i} className="overflow-x-auto my-4">
                <table className="min-w-full text-[13px] border-collapse border border-paper-200 rounded-md">
                  <thead>
                    <tr className="bg-paper-100">
                      {Array.from({ length: maxCols }).map((_, ci) => (
                        <th
                          key={ci}
                          className="text-left font-semibold border border-paper-200 px-3 py-1.5 align-top"
                        >
                          {headerRow[ci] ?? ""}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {bodyRows.map((row, ri) => (
                      <tr
                        key={ri}
                        className={ri % 2 === 1 ? "bg-paper-50/60" : ""}
                      >
                        {Array.from({ length: maxCols }).map((_, ci) => (
                          <td
                            key={ci}
                            className="border border-paper-200 px-3 py-1.5 align-top"
                          >
                            {row[ci] ?? ""}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }
          case "p":
          default:
            // Render soft breaks (markdown "  \n") as real line breaks.
            return (
              <p
                key={i}
                className="text-[14px] text-ink-800 my-2 whitespace-pre-wrap"
              >
                {b.text.replace(/ {2}\n/g, "\n")}
              </p>
            );
        }
      })}
    </div>
  );
}

function SlidePreview({ text }: { text: string }) {
  // Extractor emits `--- Slide N ---` headers followed by slide text.
  const chunks: { title: string; body: string }[] = [];
  const lines = text.split("\n");
  let current: { title: string; body: string[] } | null = null;
  const headerRe = /^---\s*Slide\s+(\d+)\s*---\s*$/i;
  for (const line of lines) {
    const m = headerRe.exec(line);
    if (m) {
      if (current) chunks.push({ title: current.title, body: current.body.join("\n") });
      current = { title: `Slide ${m[1]}`, body: [] };
    } else if (current) {
      current.body.push(line);
    }
  }
  if (current) chunks.push({ title: current.title, body: current.body.join("\n") });
  if (chunks.length === 0) return <WordPreview text={text} />;
  return (
    <div className="space-y-4">
      {chunks.map((c, i) => (
        <div
          key={i}
          className="rounded-xl border border-paper-200 bg-paper-50 px-4 py-3"
        >
          <div className="text-[11px] font-semibold text-brand-700 mb-1.5 uppercase tracking-wide">
            {c.title}
          </div>
          <div className="text-[13.5px] leading-relaxed whitespace-pre-wrap text-ink-900">
            {c.body.trim()}
          </div>
        </div>
      ))}
    </div>
  );
}

function ExcelTablePreview({ text }: { text: string }) {
  // Extractor emits `--- Sheet N ---` headers then tab-separated rows.
  const sheets: { title: string; rows: string[][] }[] = [];
  const lines = text.split("\n");
  let current: { title: string; rows: string[][] } | null = null;
  const headerRe = /^---\s*Sheet\s+(\d+)\s*---\s*$/i;
  for (const line of lines) {
    const m = headerRe.exec(line);
    if (m) {
      if (current) sheets.push(current);
      current = { title: `Sheet ${m[1]}`, rows: [] };
    } else if (current) {
      current.rows.push(line.split("\t"));
    } else {
      // CSV/TSV has no sheet header — treat the whole file as one sheet.
      current = { title: "Sheet", rows: [line.split(/[\t,]/)] };
    }
  }
  if (current) sheets.push(current);

  if (sheets.length === 0) return <WordPreview text={text} />;

  return (
    <div className="space-y-5">
      {sheets.map((s, i) => {
        const maxCols = s.rows.reduce((n, r) => Math.max(n, r.length), 0);
        return (
          <div key={i}>
            <div className="text-[11px] font-semibold text-brand-700 mb-1.5 uppercase tracking-wide">
              {s.title}
            </div>
            <div className="overflow-x-auto rounded-lg border border-paper-200">
              <table className="min-w-full text-[12.5px] border-collapse">
                <tbody>
                  {s.rows.map((row, ri) => (
                    <tr
                      key={ri}
                      className={ri === 0 ? "bg-paper-100 font-medium" : ""}
                    >
                      {Array.from({ length: maxCols }).map((_, ci) => (
                        <td
                          key={ci}
                          className="border border-paper-200 px-2.5 py-1.5 align-top"
                        >
                          {row[ci] ?? ""}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function DocumentFallback({
  path,
  kind,
  size,
  downloadUrl,
}: {
  path: string;
  kind: string;
  size: number;
  downloadUrl: string;
}) {
  return (
    <div className="h-full flex items-center justify-center p-6 bg-paper-100">
      <div className="bg-white rounded-2xl shadow-soft border border-paper-200 p-6 max-w-sm w-full text-center">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-brand-50 flex items-center justify-center mb-3">
          <svg viewBox="0 0 24 24" className="w-7 h-7 text-brand-500" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M6 4h9l4 4v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z" />
            <path d="M15 4v4h4" strokeLinejoin="round" />
          </svg>
        </div>
        <p className="font-mono text-xs text-ink-700 truncate">{path}</p>
        <p className="text-[11px] text-ink-400 mt-1">
          {kind} · {formatBytes(size)}
        </p>
        <p className="text-xs text-ink-500 mt-3">
          ไฟล์ประเภทนี้ยังแสดงตัวอย่างในเบราว์เซอร์ไม่ได้
        </p>
        <a
          href={downloadUrl}
          className="mt-4 inline-flex items-center gap-2 rounded-full bg-brand-500 hover:bg-brand-600 text-white text-sm px-4 py-2 transition"
        >
          ⬇ ดาวน์โหลดไฟล์
        </a>
      </div>
    </div>
  );
}

function ActionBtn({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="rounded-full px-2.5 py-1 text-xs bg-paper-100 hover:bg-paper-200 text-ink-700 disabled:opacity-50 transition"
    >
      {children}
    </button>
  );
}

function ViewTab({
  children,
  active,
  onClick,
}: {
  children: React.ReactNode;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={clsx(
        "rounded-full px-2.5 py-0.5 text-[11px] font-medium transition",
        active
          ? "bg-white text-ink-900 shadow-soft"
          : "text-ink-500 hover:text-ink-700"
      )}
    >
      {children}
    </button>
  );
}

// Renderers for the in-editor markdown preview. Tuned for document viewing
// (bigger headings, roomier spacing) vs. the compact chat variant used in
// ChatPanel.
const DOC_MARKDOWN_COMPONENTS: Components = {
  h1: (props) => (
    <h1
      className="text-2xl font-bold tracking-tight text-ink-900 mt-1 mb-4 pb-2 border-b border-paper-200"
      {...props}
    />
  ),
  h2: (props) => (
    <h2 className="text-lg font-semibold text-ink-900 mt-6 mb-2" {...props} />
  ),
  h3: (props) => (
    <h3 className="text-base font-semibold text-ink-900 mt-4 mb-1.5" {...props} />
  ),
  p: (props) => (
    <p className="text-[14px] leading-relaxed text-ink-800 my-2" {...props} />
  ),
  ul: (props) => (
    <ul className="list-disc pl-6 my-2 space-y-1 text-[14px] text-ink-800" {...props} />
  ),
  ol: (props) => (
    <ol
      className="list-decimal pl-6 my-2 space-y-1 text-[14px] text-ink-800"
      {...props}
    />
  ),
  li: (props) => <li className="leading-relaxed" {...props} />,
  a: (props) => (
    <a
      className="text-brand-700 underline underline-offset-2 hover:text-brand-800 break-all"
      target="_blank"
      rel="noreferrer"
      {...props}
    />
  ),
  strong: (props) => (
    <strong className="font-semibold text-ink-900" {...props} />
  ),
  em: (props) => <em className="italic" {...props} />,
  code: ({ className, children, ...props }) => {
    const isBlock = /language-/.test(className ?? "");
    if (isBlock) {
      return (
        <code
          className={clsx(
            "block overflow-x-auto rounded-lg bg-paper-50 border border-paper-200 px-3 py-2 text-[12.5px] font-mono leading-relaxed my-2",
            className
          )}
          {...props}
        >
          {children}
        </code>
      );
    }
    return (
      <code
        className="rounded bg-paper-100 px-1 py-0.5 text-[12.5px] font-mono"
        {...props}
      >
        {children}
      </code>
    );
  },
  pre: (props) => <pre className="my-2" {...props} />,
  blockquote: (props) => (
    <blockquote
      className="border-l-3 border-brand-300 pl-4 italic text-ink-700 my-3"
      {...props}
    />
  ),
  hr: () => <hr className="my-4 border-paper-200" />,
  table: (props) => (
    <div className="overflow-x-auto my-3">
      <table
        className="min-w-full text-[13px] border-collapse border border-paper-200"
        {...props}
      />
    </div>
  ),
  th: (props) => (
    <th
      className="text-left font-semibold bg-paper-100 border border-paper-200 px-3 py-1.5"
      {...props}
    />
  ),
  td: (props) => (
    <td className="border border-paper-200 px-3 py-1.5 align-top" {...props} />
  ),
};

function MarkdownPreview({ text }: { text: string }) {
  return (
    <div className="h-full overflow-auto bg-paper-50">
      <div className="max-w-3xl mx-auto px-6 py-6">
        <article className="bg-white rounded-2xl border border-paper-200 shadow-soft px-8 py-7">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={DOC_MARKDOWN_COMPONENTS}
          >
            {text}
          </ReactMarkdown>
        </article>
      </div>
    </div>
  );
}

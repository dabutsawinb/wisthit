"use client";

import { useChat } from "ai/react";
import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { UsageBar } from "./UsageBar";
import { extractPdfText } from "@/lib/pdf-client";

type Props = {
  model: string;
  system?: string;
  inject?: { key: string; content: string } | null;
  /** Currently-open file path in the workspace — used as AI reading context. */
  contextPath?: string | null;
  /** Called when an AI tool wrote a new file, so the FileTree can refresh. */
  onFilesChanged?: (createdPath?: string) => void;
};

type ContextState =
  | null
  | { state: "loading"; path: string }
  | { state: "ready"; path: string; text: string; chars: number; truncated: boolean; kind: string }
  | { state: "unsupported"; path: string; kind: string; reason?: string }
  | { state: "error"; path: string; error: string };

export function ChatPanel({
  model,
  system,
  inject,
  contextPath,
  onFilesChanged,
}: Props) {
  const [usageTick, setUsageTick] = useState(0);
  const [fileContext, setFileContext] = useState<ContextState>(null);
  const [contextEnabled, setContextEnabled] = useState(true);

  // Fetch / compute extracted text whenever the open file changes.
  useEffect(() => {
    if (!contextPath) {
      setFileContext(null);
      return;
    }
    let cancelled = false;
    (async () => {
      setFileContext({ state: "loading", path: contextPath });
      try {
        const res = await fetch(
          `/api/files/extract?path=${encodeURIComponent(contextPath)}`
        );
        const json = await res.json();
        if (!json.ok) throw new Error(json.error);
        if (cancelled) return;
        const d = json.data;
        if (d.unsupported) {
          setFileContext({ state: "unsupported", path: contextPath, kind: d.kind });
          return;
        }
        if (d.clientExtract) {
          // PDF — fetch raw bytes via pdf.js in the browser.
          const rawUrl = `/api/files/raw?path=${encodeURIComponent(contextPath)}`;
          const text = await extractPdfText(rawUrl, 32_000);
          if (cancelled) return;
          if (!text.trim()) {
            setFileContext({
              state: "unsupported",
              path: contextPath,
              kind: "pdf",
              reason: "PDF นี้ดึงข้อความไม่ได้ (อาจเป็น scanned PDF)",
            });
            return;
          }
          setFileContext({
            state: "ready",
            path: contextPath,
            text,
            chars: text.length,
            truncated: text.length >= 32_000,
            kind: "pdf",
          });
          return;
        }
        setFileContext({
          state: "ready",
          path: contextPath,
          text: d.text,
          chars: d.chars ?? d.text.length,
          truncated: !!d.truncated,
          kind: d.kind ?? "text",
        });
      } catch (e) {
        if (!cancelled) {
          setFileContext({
            state: "error",
            path: contextPath,
            error: e instanceof Error ? e.message : "extract failed",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [contextPath]);

  const activeContext =
    contextEnabled && fileContext?.state === "ready" ? fileContext : null;

  const {
    messages,
    input,
    handleInputChange,
    handleSubmit,
    isLoading,
    append,
    setMessages,
    error,
    reload,
  } = useChat({
    api: "/api/chat",
    // Allow multi-step tool calls to stream back in a single HTTP response.
    maxSteps: 3,
    body: {
      model,
      system,
      context: activeContext?.text ?? "",
      contextPath: activeContext?.path ?? "",
    },
    onFinish(message) {
      setUsageTick((n) => n + 1);
      // If the model just wrote files via tool calls, tell the parent so
      // it can refresh the FileTree.
      const created = findCreatedFiles(message);
      if (created.length) {
        onFilesChanged?.(created[0]);
      }
    },
    onError(e) {
      console.error("[chat] error:", e);
      setUsageTick((n) => n + 1);
    },
  });

  const lastInjectedKey = useRef<string | null>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!inject) return;
    if (lastInjectedKey.current === inject.key) return;
    lastInjectedKey.current = inject.key;
    append({ role: "user", content: inject.content });
  }, [inject, append]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages]);

  return (
    <div className="h-full flex flex-col bg-white">
      <div className="px-4 py-3 border-b border-paper-200 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="relative flex w-2 h-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-brand-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-brand-500"></span>
            </span>
            <h3 className="text-sm font-semibold text-ink-900">AI Chat</h3>
          </div>
          <button
            onClick={() => setMessages([])}
            className="text-xs text-ink-500 hover:text-ink-900"
            title="Clear conversation"
          >
            ล้างการสนทนา
          </button>
        </div>
        <UsageBar refreshKey={usageTick} focusedModelId={model} />
        <ContextChip
          ctx={fileContext}
          enabled={contextEnabled}
          onToggle={() => setContextEnabled((v) => !v)}
        />
      </div>

      <div
        ref={scrollerRef}
        className="flex-1 overflow-auto px-4 py-4 space-y-3 text-sm"
      >
        {messages.length === 0 && <EmptyChat hasContext={!!activeContext} />}
        {messages.map((m) => (
          <Bubble
            key={m.id}
            role={m.role}
            content={m.content}
            toolInvocations={getToolInvocations(m)}
          />
        ))}
        {isLoading && (
          <div className="text-xs text-ink-400 pl-1">
            AI กำลังพิมพ์<span className="dots"></span>
          </div>
        )}
        {error && !isLoading && (
          <div className="rounded-xl bg-red-50 border border-red-100 px-3 py-2 text-xs text-red-700 space-y-2">
            <div className="font-medium">⚠ AI ตอบกลับไม่สำเร็จ</div>
            <div className="whitespace-pre-wrap break-words">
              {error.message}
            </div>
            <button
              onClick={() => reload()}
              className="inline-flex items-center gap-1 rounded-full bg-red-600 hover:bg-red-700 text-white text-[11px] px-2.5 py-1"
            >
              ↻ ลองใหม่
            </button>
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="border-t border-paper-200 p-3">
        <div className="flex items-end gap-2 rounded-2xl border border-paper-200 bg-paper-50 focus-within:border-brand-400 focus-within:bg-white transition px-3 py-2">
          <textarea
            value={input}
            onChange={handleInputChange}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder="เริ่มพิมพ์..."
            rows={1}
            className="flex-1 resize-none bg-transparent text-sm focus:outline-none placeholder:text-ink-400 py-1 max-h-32"
          />
          <button
            type="submit"
            disabled={isLoading || !input.trim()}
            className="shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-full bg-brand-500 hover:bg-brand-600 text-white disabled:opacity-40 transition"
            aria-label="ส่งข้อความ"
          >
            <svg
              viewBox="0 0 20 20"
              className="w-4 h-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 10h11M10 5l5 5-5 5" />
            </svg>
          </button>
        </div>
      </form>
    </div>
  );
}

function ContextChip({
  ctx,
  enabled,
  onToggle,
}: {
  ctx: ContextState;
  enabled: boolean;
  onToggle: () => void;
}) {
  if (!ctx) return null;
  const fname = ctx.path.split("/").pop() || ctx.path;

  if (ctx.state === "loading") {
    return (
      <div className="flex items-center gap-2 text-[11px] text-ink-500 rounded-lg bg-paper-100 px-2.5 py-1.5">
        <ClipIcon />
        <span className="truncate">กำลังอ่าน {fname}…</span>
      </div>
    );
  }
  if (ctx.state === "error") {
    return (
      <div className="flex items-center gap-2 text-[11px] text-red-700 rounded-lg bg-red-50 border border-red-100 px-2.5 py-1.5">
        <ClipIcon />
        <span className="truncate">อ่าน {fname} ไม่สำเร็จ: {ctx.error}</span>
      </div>
    );
  }
  if (ctx.state === "unsupported") {
    return (
      <div className="flex items-center gap-2 text-[11px] text-amber-700 rounded-lg bg-amber-50 border border-amber-100 px-2.5 py-1.5">
        <ClipIcon />
        <span className="truncate">
          {ctx.reason ?? `ยังไม่รองรับการอ่านไฟล์ ${ctx.kind}`}
        </span>
      </div>
    );
  }
  return (
    <button
      onClick={onToggle}
      className={clsx(
        "w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] border transition",
        enabled
          ? "bg-brand-50 border-brand-100 text-brand-700 hover:bg-brand-100"
          : "bg-paper-100 border-paper-200 text-ink-500 hover:bg-paper-200"
      )}
      title={enabled ? "ปิดการใช้ไฟล์เป็นบริบท" : "เปิดการใช้ไฟล์เป็นบริบท"}
    >
      <ClipIcon />
      <span className="truncate flex-1 text-left">
        {enabled ? "อ้างอิง" : "ข้าม"}: {fname}
      </span>
      <span className="tabular-nums text-[10px] opacity-75">
        {ctx.chars.toLocaleString()} ตัวอักษร
        {ctx.truncated && " · ตัดบางส่วน"}
      </span>
    </button>
  );
}

function ClipIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      className="w-3.5 h-3.5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M13 7l-5 5a2 2 0 0 0 2.83 2.83l6-6a3.5 3.5 0 0 0-4.95-4.95l-6.5 6.5a5 5 0 0 0 7.07 7.07L17 12" />
    </svg>
  );
}

/**
 * Normalises common "wrong-format" patterns the model sometimes emits so they
 * still render cleanly as markdown:
 *  - `<br>` / `<br/>` → real newlines
 *  - bare `\r` → `\n`
 *  - inline "Label ** Value" (run-together bold) left to remark-gfm
 */
function normaliseAssistantMarkdown(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/<br\s*\/?>/gi, "  \n")
    .replace(/&nbsp;/g, " ");
}

// Custom renderers applied to assistant Markdown. Typed as `Components` so
// we can destructure through `...props` without TypeScript complaining about
// the ReactMarkdown-specific `node` prop.
const MARKDOWN_COMPONENTS: Components = {
  table: (props) => (
    <div className="overflow-x-auto my-2">
      <table className="min-w-full text-[12.5px] border-collapse" {...props} />
    </div>
  ),
  th: (props) => (
    <th
      className="text-left font-semibold bg-white/60 border border-paper-200 px-2 py-1"
      {...props}
    />
  ),
  td: (props) => (
    <td className="border border-paper-200 px-2 py-1 align-top" {...props} />
  ),
  a: (props) => (
    <a
      className="text-brand-700 underline underline-offset-2 hover:text-brand-800"
      target="_blank"
      rel="noreferrer"
      {...props}
    />
  ),
  code: ({ className, children, ...props }) => {
    const isBlock = /language-/.test(className ?? "");
    if (isBlock) {
      return (
        <code
          className={clsx(
            "block overflow-x-auto rounded-lg bg-white border border-paper-200 px-3 py-2 text-[12.5px] font-mono leading-relaxed",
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
        className="rounded bg-white border border-paper-200 px-1 py-0.5 text-[12.5px] font-mono"
        {...props}
      >
        {children}
      </code>
    );
  },
  pre: (props) => <pre className="my-2" {...props} />,
  ul: (props) => <ul className="list-disc pl-5 space-y-0.5 my-1" {...props} />,
  ol: (props) => <ol className="list-decimal pl-5 space-y-0.5 my-1" {...props} />,
  li: (props) => <li className="leading-relaxed" {...props} />,
  h1: (props) => <h1 className="text-base font-semibold mt-2 mb-1" {...props} />,
  h2: (props) => <h2 className="text-sm font-semibold mt-2 mb-1" {...props} />,
  h3: (props) => <h3 className="text-sm font-semibold mt-2 mb-1" {...props} />,
  blockquote: (props) => (
    <blockquote
      className="border-l-2 border-brand-300 pl-3 text-ink-700 italic my-2"
      {...props}
    />
  ),
  hr: () => <hr className="my-2 border-paper-200" />,
};

/**
 * Tool-invocation shape emitted by AI SDK v4. Both the legacy
 * `toolInvocations` array and the newer `parts: [{type: "tool-invocation",...}]`
 * carry objects of this form, which is why we normalise to it.
 */
type ToolInvocation = {
  toolCallId: string;
  toolName: string;
  state: "partial-call" | "call" | "result";
  args?: Record<string, unknown>;
  result?: unknown;
};

/** Pull tool invocations off a message regardless of SDK version. */
function getToolInvocations(msg: unknown): ToolInvocation[] {
  if (!msg || typeof msg !== "object") return [];
  const m = msg as Record<string, unknown>;

  const direct = m.toolInvocations;
  if (Array.isArray(direct)) return direct as ToolInvocation[];

  const parts = m.parts;
  if (Array.isArray(parts)) {
    const out: ToolInvocation[] = [];
    for (const part of parts as Array<Record<string, unknown>>) {
      if (part && part.type === "tool-invocation" && part.toolInvocation) {
        out.push(part.toolInvocation as ToolInvocation);
      }
    }
    return out;
  }
  return [];
}

/** Find paths of files successfully created via tool calls in this message. */
function findCreatedFiles(msg: unknown): string[] {
  const invs = getToolInvocations(msg);
  const out: string[] = [];
  for (const t of invs) {
    if (t.state !== "result" || !t.result) continue;
    const r = t.result as { ok?: boolean; path?: string };
    if (r.ok && typeof r.path === "string") out.push(r.path);
  }
  return out;
}

function Bubble({
  role,
  content,
  toolInvocations,
}: {
  role: string;
  content: string;
  toolInvocations: ToolInvocation[];
}) {
  const isUser = role === "user";

  if (isUser) {
    // User bubbles stay plain text — preserves exactly what the user typed,
    // including raw code blocks coming from the Explain/Refactor/Tests buttons.
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-md px-4 py-2.5 whitespace-pre-wrap break-words text-[13.5px] leading-relaxed bg-brand-500 text-white">
          {content}
        </div>
      </div>
    );
  }

  const hasText = content.trim().length > 0;
  const hasTools = toolInvocations.length > 0;

  return (
    <div className="flex justify-start">
      <div className="max-w-[85%] rounded-2xl rounded-bl-md px-4 py-3 break-words text-[13.5px] leading-relaxed bg-paper-100 text-ink-900 prose-ai space-y-2">
        {hasTools && (
          <div className="space-y-1.5">
            {toolInvocations.map((t) => (
              <ToolInvocationCard key={t.toolCallId} inv={t} />
            ))}
          </div>
        )}
        {hasText && (
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={MARKDOWN_COMPONENTS}
          >
            {normaliseAssistantMarkdown(content)}
          </ReactMarkdown>
        )}
      </div>
    </div>
  );
}

function ToolInvocationCard({ inv }: { inv: ToolInvocation }) {
  const args = (inv.args ?? {}) as { path?: string; content?: string };
  const isFileTool =
    inv.toolName === "create_workspace_file" ||
    inv.toolName === "create_docx_file";
  const label = isFileTool ? "สร้างไฟล์" : inv.toolName;
  const filePath = args.path;
  const bytes =
    inv.state === "result" &&
    inv.result &&
    typeof (inv.result as { bytes?: unknown }).bytes === "number"
      ? ((inv.result as { bytes: number }).bytes as number)
      : null;
  const failed =
    inv.state === "result" &&
    inv.result &&
    (inv.result as { ok?: boolean }).ok === false;
  const errorMsg =
    failed && (inv.result as { error?: string }).error
      ? (inv.result as { error: string }).error
      : null;

  let statusIcon = "⏳";
  let statusText = "กำลังทำ";
  let tone = "bg-paper-50 border-paper-200 text-ink-600";
  if (inv.state === "result") {
    if (failed) {
      statusIcon = "⚠";
      statusText = "ล้มเหลว";
      tone = "bg-red-50 border-red-100 text-red-700";
    } else {
      statusIcon = "✓";
      statusText = "สำเร็จ";
      tone = "bg-brand-50 border-brand-100 text-brand-800";
    }
  }

  return (
    <div
      className={clsx(
        "rounded-lg border px-3 py-2 text-[12px] flex items-start gap-2",
        tone
      )}
    >
      <span className="mt-0.5 select-none">{statusIcon}</span>
      <div className="min-w-0 flex-1">
        <div className="font-medium">
          {label}
          {filePath && (
            <>
              : <code className="text-[11.5px]">{filePath}</code>
            </>
          )}
        </div>
        <div className="text-[11px] opacity-80 mt-0.5">
          {statusText}
          {bytes != null && !failed && ` · ${bytes.toLocaleString()} bytes`}
          {errorMsg && ` · ${errorMsg}`}
        </div>
      </div>
    </div>
  );
}

function EmptyChat({ hasContext }: { hasContext: boolean }) {
  return (
    <div className="text-center pt-10 px-4">
      <div className="mx-auto w-12 h-12 rounded-2xl bg-brand-50 flex items-center justify-center mb-3">
        <svg
          viewBox="0 0 24 24"
          className="w-6 h-6 text-brand-500"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
        >
          <path d="M21 12c0 4.418-4.03 8-9 8-1.27 0-2.48-.23-3.58-.64L3 20l1.27-3.8C3.47 15.03 3 13.56 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8Z" />
        </svg>
      </div>
      <h4 className="text-sm font-semibold text-ink-900">พร้อมให้ช่วย</h4>
      <p className="text-xs text-ink-500 mt-1 leading-relaxed">
        {hasContext ? (
          <>AI กำลังอ้างอิงไฟล์ที่คุณเปิดอยู่ — ถามได้เลย</>
        ) : (
          <>
            ถาม AI เกี่ยวกับไฟล์ที่คุณเปิดอยู่
            <br />
            หรือใช้ปุ่ม{" "}
            <span className="text-ink-700 font-medium">
              Explain · Refactor · Tests
            </span>{" "}
            ในโปรแกรมแก้ไข
          </>
        )}
      </p>
    </div>
  );
}

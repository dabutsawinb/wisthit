import { streamText, tool, type CoreMessage } from "ai";
import { z } from "zod";
import { pickModel, DEFAULT_MODEL } from "@/lib/openrouter";
import { bumpUsage } from "@/lib/usage";
import {
  writeTextFile,
  writeBinaryFile,
  isLikelyText,
} from "@/lib/fs-utils";
import { buildDocxFromText } from "@/lib/docx-writer";

// Node runtime is safest for OpenRouter streaming.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/chat
 * Body: { messages: CoreMessage[]; model?: string; system?: string }
 *
 * Streams the assistant reply using Vercel AI SDK (`streamText`) -> OpenRouter.
 *
 * Resilience:
 *  - The OpenRouter client in `lib/openrouter.ts` injects a `models`
 *    fallback chain so upstream provider errors are retried transparently.
 *  - Errors that survive all fallbacks are translated into a friendly
 *    Thai/English message via `getErrorMessage` so the UI surfaces them
 *    instead of hanging silently.
 */
export async function POST(req: Request) {
  if (!process.env.OPENROUTER_API_KEY) {
    return new Response(
      JSON.stringify({
        error:
          "OPENROUTER_API_KEY is missing. Copy .env.example to .env.local and set it.",
      }),
      { status: 500, headers: { "content-type": "application/json" } }
    );
  }

  let body: {
    messages?: CoreMessage[];
    model?: string;
    system?: string;
    context?: string;
    contextPath?: string;
  };
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), {
      status: 400,
    });
  }

  const messages = body.messages ?? [];
  const modelId = body.model || DEFAULT_MODEL;
  const model = pickModel(body.model);

  // Compose the system prompt. If the client attached file context, embed
  // it verbatim so the model can answer questions about the open file.
  const baseSystem =
    body.system ??
    "You are a helpful programming & writing copilot. Respond in the user's language. Keep code blocks properly fenced.";

  // Format rules: the chat UI renders GitHub-flavoured Markdown via
  // react-markdown + remark-gfm. Telling the model to avoid raw HTML (<br>,
  // <div>) stops the "literal tag" leakage we've seen in screenshots.
  const formatRules = [
    "",
    "",
    "รูปแบบคำตอบ (สำคัญมาก):",
    "- ตอบเป็น Markdown (GitHub-flavoured) เท่านั้น ห้ามใส่ HTML tag เช่น <br>, <div>, <span>",
    "- ขึ้นบรรทัดใหม่ด้วยการเว้นบรรทัดว่าง (blank line) แทน <br>",
    "- ใช้ **ตัวหนา**, *เอียง*, `inline code` ตามมาตรฐาน Markdown",
    "- ถ้าจะทำตาราง ให้ใช้ pipe table เว้นบรรทัดก่อน/หลังตาราง ไม่เกิน 4 คอลัมน์",
    "- บล็อกโค้ดต้องใส่ใน ```<lang> ... ``` ที่ปิดครบ",
    "- ใช้รายการด้วย `-` หรือ `1.` แทนจุด •",
    "- ตอบเป็นภาษาเดียวกับผู้ใช้ กระชับ ชัดเจน ไม่อ้อมค้อม",
    "",
    "การสร้างไฟล์ (สำคัญ):",
    "- ถ้าผู้ใช้ขอให้สร้างไฟล์ (เช่น \"สร้างไฟล์ word ชื่อ X\", \"create a markdown file\", \"generate .csv\") ให้เรียก tool `create_workspace_file` หรือ `create_docx_file` เสมอ",
    "- ห้ามตอบเป็นข้อความ Base64 / hex dump / หรือไฟล์ binary ใน chat เด็ดขาด",
    "- หลังสร้างไฟล์สำเร็จ บอกผู้ใช้สั้น ๆ ว่าไฟล์ชื่ออะไร ไปดูได้ที่แผงด้านซ้าย",
    "- ถ้าผู้ใช้ไม่ระบุชื่อไฟล์ ให้ตั้งชื่อเองแบบสั้น สื่อความหมาย และเติมนามสกุลให้เหมาะสม",
  ].join("\n");

  const ctx = (body.context ?? "").trim();
  const systemPrompt = ctx
    ? `${baseSystem}${formatRules}\n\n---\n[ไฟล์ที่ผู้ใช้เปิดอยู่: ${body.contextPath ?? "(unknown)"}]\n\n${ctx}\n---\nเวลาตอบคำถามเกี่ยวกับไฟล์นี้ ให้อ้างอิงเนื้อหาข้างต้นก่อน ถ้าในไฟล์ไม่มีข้อมูลที่ถามให้บอกตรง ๆ`
    : `${baseSystem}${formatRules}`;

  // ── File-creation tools ──────────────────────────────────────────────
  // The AI can invoke these to write real files into the user's workspace
  // (left panel) instead of pasting base64 / huge code dumps into chat.
  const fileTools = {
    create_workspace_file: tool({
      description:
        "Create a TEXT-based file in the user's workspace — shows up in the left file panel. Use for markdown, plain text, HTML, CSS, JSON, CSV, source code, etc. Do NOT use for .docx/.xlsx/.pptx/.pdf — those need dedicated tools.",
      parameters: z.object({
        path: z
          .string()
          .describe(
            "Relative path inside the workspace, e.g. 'notes/todo.md' or 'hello.html'. Include the extension. No leading slash."
          ),
        content: z
          .string()
          .describe("Full UTF-8 text content of the file."),
      }),
      execute: async ({ path: relPath, content }) => {
        try {
          if (!isLikelyText(relPath)) {
            return {
              ok: false,
              error: `'${relPath}' is not a text file. For .docx use create_docx_file.`,
            };
          }
          const meta = await writeTextFile(relPath, content);
          return { ok: true, path: relPath, bytes: meta.size };
        } catch (e) {
          return {
            ok: false,
            error: e instanceof Error ? e.message : "write failed",
          };
        }
      },
    }),
    create_docx_file: tool({
      description:
        "Create a Microsoft Word (.docx) file in the user's workspace. A small subset of Markdown is converted into real Word formatting (headings, bold, italic).",
      parameters: z.object({
        path: z
          .string()
          .describe(
            "Must end with .docx. Example: 'letter.docx' or 'reports/2026-Q1.docx'."
          ),
        content: z
          .string()
          .describe(
            [
              "Body of the document. Paragraphs are separated by blank lines.",
              "Supported formatting (becomes real Word formatting):",
              "  `# Heading`   -> Word Heading 1",
              "  `## Heading`  -> Word Heading 2",
              "  `### Heading` -> Word Heading 3",
              "  `**bold**`    -> bold text",
              "  `*italic*`    -> italic text",
              "Pipe tables (GitHub-flavoured) are also supported, e.g.:",
              "  | Col A | Col B |",
              "  |-------|-------|",
              "  | 1     | 2     |",
              "They render as real Word tables with a bold header row.",
              "",
              "Bar CHARTS / GRAPHS are supported via a ```chart fenced block.",
              "CRITICAL: the fence must open with exactly ```chart on its own line and close with ``` on its own line. Inside the fence:",
              "  1. Optional metadata lines like `title: ...`, `label: ...`, `value: ...` (each on its own line).",
              "  2. A blank line.",
              "  3. A pipe table with header row + separator row + data rows (GFM style).",
              "Example:",
              "  ```chart",
              "  type: bar",
              "  title: Model Performance Comparison",
              "",
              "  | Model    | Accuracy |",
              "  |----------|----------|",
              "  | GPT-4    | 0.94     |",
              "  | Claude 3 | 0.92     |",
              "  ```",
              "The header row (`| Model | Accuracy |`) and the separator row (`|----------|----------|`) are REQUIRED for the chart to render — do not skip them. First column = label, second column = numeric value. Units like '%', 'ms' are OK (they will be stripped for bar sizing but shown as-is).",
              "Use this whenever the user asks for a 'graph', 'chart', 'กราฟ', or visual comparison of numeric values — do NOT answer with 'graphs can't be generated'; generate one with the fence above.",
              "If the user asks for BOTH a comparison table AND a chart of the same data, emit BOTH: the pipe table first (normal), then the ```chart fence block after it. Do not merge them.",
              "Do NOT include HTML tags, images, or other code fences — they will be stored literally.",
            ].join("\n")
          ),
      }),
      execute: async ({ path: relPath, content }) => {
        try {
          if (!/\.docx$/i.test(relPath)) {
            return {
              ok: false,
              error: "path must end with .docx",
            };
          }
          const buf = buildDocxFromText(content);
          const meta = await writeBinaryFile(relPath, buf);
          return { ok: true, path: relPath, bytes: meta.size };
        } catch (e) {
          return {
            ok: false,
            error: e instanceof Error ? e.message : "write failed",
          };
        }
      },
    }),
  };

  try {
    const result = await streamText({
      model,
      system: systemPrompt,
      messages,
      temperature: 0.4,
      maxRetries: 1,
      tools: fileTools,
      // Lets the model call a tool, then generate a follow-up text message
      // confirming what it did, all within one HTTP request.
      maxSteps: 3,
      onError({ error }) {
        console.error("[chat] streamText error:", error);
      },
      onFinish({ finishReason }) {
        // Only count as used when we actually got a reply.
        if (finishReason !== "error") bumpUsage(modelId);
      },
    });

    return result.toDataStreamResponse({
      getErrorMessage(err) {
        const raw =
          err instanceof Error
            ? err.message
            : typeof err === "string"
              ? err
              : JSON.stringify(err);
        if (/401|unauthor/i.test(raw)) {
          return "OpenRouter ปฏิเสธคีย์ — ตรวจสอบ OPENROUTER_API_KEY ใน .env.local";
        }
        if (/402|payment|credit|insufficient/i.test(raw)) {
          return `โมเดล "${modelId}" ต้องใช้เครดิต หรือโควต้าฟรีหมดวันนี้ — ลองโมเดลอื่นจากรายการ`;
        }
        if (/404|not found/i.test(raw)) {
          return `ไม่พบโมเดล "${modelId}" บน OpenRouter — เลือกโมเดลอื่น`;
        }
        if (/429|rate/i.test(raw)) {
          return `ถูกจำกัดอัตรา (rate limit) ของ "${modelId}" — รอสักครู่แล้วลองใหม่ หรือเปลี่ยนโมเดล`;
        }
        if (/provider returned error|failed after/i.test(raw)) {
          return `ผู้ให้บริการของ "${modelId}" ล่มอยู่ และโมเดลสำรองทั้งหมดก็ล่ม — ลองเปลี่ยนโมเดลจากเมนูด้านบนครับ`;
        }
        if (/'models' array|models array/i.test(raw)) {
          return `การตั้งค่า fallback ของระบบผิดพลาด (${raw}) — โปรดรีโหลดหน้าและลองใหม่`;
        }
        return `AI error: ${raw}`;
      },
    });
  } catch (err) {
    console.error("[chat] fatal error:", err);
    const msg = err instanceof Error ? err.message : "unknown error";
    return new Response(
      JSON.stringify({ error: `AI error: ${msg}` }),
      { status: 500, headers: { "content-type": "application/json" } }
    );
  }
}

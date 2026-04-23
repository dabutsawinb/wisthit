import { generateText } from "ai";
import { pickModel } from "@/lib/openrouter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Action = "explain" | "refactor" | "test";

const SYSTEM_BY_ACTION: Record<Action, string> = {
  explain:
    "You are a senior engineer. Explain the provided code/text clearly and concisely. " +
    "Use bullet points when useful. Respond in the user's language (match the surrounding context).",
  refactor:
    "You are a senior engineer. Refactor the provided code for readability, safety, and idiomatic style. " +
    "Return ONLY the refactored code inside a single fenced code block, preceded by a one-sentence rationale.",
  test:
    "You are a senior engineer. Write unit tests for the provided code using the most idiomatic " +
    "framework for its language (Jest/Vitest for JS/TS, pytest for Python, Go testing for Go, etc.). " +
    "Return ONLY the test file contents in a single fenced code block.",
};

/**
 * POST /api/ai-edit
 * Body: { action: "explain" | "refactor" | "test", code: string, language?: string, model?: string }
 *
 * Non-streaming helper for selection-actions invoked from the Monaco editor.
 */
export async function POST(req: Request) {
  if (!process.env.OPENROUTER_API_KEY) {
    return new Response(
      JSON.stringify({ error: "OPENROUTER_API_KEY is missing" }),
      { status: 500 }
    );
  }
  const body = (await req.json().catch(() => null)) as {
    action?: Action;
    code?: string;
    language?: string;
    model?: string;
  } | null;

  if (!body || !body.action || !body.code) {
    return new Response(
      JSON.stringify({ error: "Missing 'action' or 'code'" }),
      { status: 400 }
    );
  }
  const system = SYSTEM_BY_ACTION[body.action];
  if (!system) {
    return new Response(JSON.stringify({ error: "Invalid action" }), {
      status: 400,
    });
  }

  const prompt =
    `Language: ${body.language || "auto-detect"}\n\n` +
    "```\n" +
    body.code +
    "\n```";

  const { text } = await generateText({
    model: pickModel(body.model),
    system,
    prompt,
    temperature: 0.2,
  });

  return Response.json({ ok: true, result: text });
}

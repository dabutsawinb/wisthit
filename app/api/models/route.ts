import { CURATED_MODELS, modelPriority } from "@/lib/openrouter";
import type { ModelOption } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/models
 *
 * Returns ONLY free-tier models from OpenRouter, sorted so that the
 * strongest general-purpose options appear first (see MODEL_PRIORITY
 * in lib/openrouter.ts). The first item in the list is the recommended
 * default for new users.
 */
export async function GET() {
  try {
    const res = await fetch("https://openrouter.ai/api/v1/models", {
      headers: process.env.OPENROUTER_API_KEY
        ? { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}` }
        : {},
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`OpenRouter responded ${res.status}`);
    const json = (await res.json()) as {
      data: Array<{
        id: string;
        name?: string;
        pricing?: { prompt: string; completion?: string };
      }>;
    };

    const models: ModelOption[] = json.data
      .filter((m) => {
        const promptZero = m.pricing?.prompt === "0";
        const completionZero =
          !m.pricing?.completion || m.pricing.completion === "0";
        return (promptZero && completionZero) || m.id.endsWith(":free");
      })
      .map((m) => {
        const rawName = (m.name || m.id).replace(/\s*\(free\)\s*$/i, "").trim();
        return {
          id: m.id,
          label: `${rawName}  (free)`,
          free: true,
        };
      });

    // Priority sort: higher-ranked models first, alphabetical as tiebreaker.
    models.sort((a, b) => {
      const pa = modelPriority(a.id);
      const pb = modelPriority(b.id);
      if (pa !== pb) return pa - pb;
      return a.label.localeCompare(b.label);
    });

    // Tag the top priority match as "recommended" for clearer UX.
    if (models.length > 0 && modelPriority(models[0].id) < 3) {
      const top = models[0];
      if (!/recommended/i.test(top.label)) {
        top.label = top.label.replace(/\s*\(free\)\s*$/i, "  (free · recommended)");
      }
    }

    const data =
      models.length > 0 ? models : CURATED_MODELS.filter((m) => m.free);

    return Response.json({ ok: true, data });
  } catch {
    return Response.json({
      ok: true,
      data: CURATED_MODELS.filter((m) => m.free),
    });
  }
}

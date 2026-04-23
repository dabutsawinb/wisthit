import { getUsageSnapshot } from "@/lib/usage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type KeyInfo = {
  is_free_tier?: boolean;
  usage?: number;
  limit?: number | null;
  rate_limit?: { requests: number; interval: string };
};

let cached: { data: KeyInfo | null; expiresAt: number } | null = null;

async function fetchKeyInfo(): Promise<KeyInfo | null> {
  if (cached && cached.expiresAt > Date.now()) return cached.data;
  if (!process.env.OPENROUTER_API_KEY) return null;
  try {
    const res = await fetch("https://openrouter.ai/api/v1/auth/key", {
      headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}` },
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) {
      cached = { data: null, expiresAt: Date.now() + 60_000 };
      return null;
    }
    const json = (await res.json()) as { data?: KeyInfo };
    cached = { data: json.data ?? null, expiresAt: Date.now() + 60_000 };
    return json.data ?? null;
  } catch {
    cached = { data: null, expiresAt: Date.now() + 60_000 };
    return null;
  }
}

/**
 * GET /api/usage
 * Returns the client-side daily request counter + OpenRouter key info
 * so the UI can show "ใช้ไปแล้ว X / DAILY_LIMIT".
 *
 * OpenRouter free-tier daily caps on :free models (as of 2025):
 *  - users with <10 credits purchased: 50 requests / day
 *  - users with ≥10 credits purchased: 1000 requests / day
 */
export async function GET() {
  const usage = getUsageSnapshot();
  const key = await fetchKeyInfo();
  const isFree = key?.is_free_tier ?? true;
  const dailyLimit = isFree ? 50 : 1000;

  return Response.json({
    ok: true,
    data: {
      date: usage.date,
      total: usage.total,
      perModel: usage.perModel,
      dailyLimit,
      percent: Math.min(100, Math.round((usage.total / dailyLimit) * 100)),
      isFreeTier: isFree,
      rateLimit: key?.rate_limit ?? null,
    },
  });
}

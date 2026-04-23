import Parser from "rss-parser";
import crypto from "node:crypto";
import { generateText } from "ai";
import { pickModel, DEFAULT_MODEL } from "@/lib/openrouter";
import { FEEDS, type FeedSource } from "@/lib/feeds";
import { cacheGet, cacheSet } from "@/lib/cache";
import { bumpUsage } from "@/lib/usage";
import type { JournalItem, JournalFeedResponse } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CACHE_KEY_PREFIX = "journal:v1:";
// Per-item AI summary TTL. Kept wide (7d) so a manual refresh that busts
// the week-level cache doesn't re-pay for summaries we already have.
const SUMMARY_TTL_SECONDS = 7 * 24 * 60 * 60;
// Week-level payload TTL. 8 days gives us one day of buffer past the Monday
// rollover — the ISO-week key naturally changes on Monday 00:00 UTC anyway,
// so the week cache is effectively self-invalidating.
const WEEK_TTL_SECONDS = 8 * 24 * 60 * 60;

/**
 * ISO week key: "YYYY-Www" (e.g. "2026-W17"), per ISO-8601 week-date rules.
 * Weeks start Monday; week 01 is the one containing the first Thursday of
 * that year. Using this as a cache key means the key changes automatically
 * every Monday 00:00 UTC.
 */
function isoWeekKey(d: Date = new Date()): string {
  const target = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
  );
  // Shift to Thursday of the current ISO week so dayNr aligns with the year.
  const dayNr = (target.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - dayNr + 3);
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const diffDays =
    (target.getTime() - firstThursday.getTime()) / 86400000;
  const weekNo = 1 + Math.round((diffDays - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${target.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

/** Next Monday 00:00 UTC — when the ISO week key will roll over. */
function nextWeekBoundaryUtc(d: Date = new Date()): Date {
  const out = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
  );
  const dayNr = (out.getUTCDay() + 6) % 7; // 0 = Monday … 6 = Sunday
  out.setUTCDate(out.getUTCDate() + (7 - dayNr));
  return out;
}

// Many journal sites block requests without a browser-like User-Agent (e.g.
// BMJ returns 403 for default fetch). Send a real UA + Accept header.
const UA =
  "Mozilla/5.0 (compatible; Wishit/1.0; +https://wishit.local) Chrome/124 Safari/537.36";

function stripHtml(s: string): string {
  return s
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function hash(s: string): string {
  return crypto.createHash("sha1").update(s).digest("hex").slice(0, 12);
}

/**
 * Fetch a feed robustly.
 * - Uses fetch() so we fully control headers (UA bypasses most blockers).
 * - rss-parser then parses the XML string from the response.
 */
async function fetchFeed(parser: Parser, feed: FeedSource) {
  const res = await fetch(feed.url, {
    headers: {
      "User-Agent": UA,
      Accept:
        "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5",
      "Accept-Language": "en-US,en;q=0.8,th;q=0.6",
    },
    // 10s abort
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`${feed.source}: HTTP ${res.status}`);
  }
  const xml = await res.text();
  return parser.parseString(xml);
}

async function summarize(
  item: { title: string; abstract: string },
  model?: string
): Promise<string> {
  if (!process.env.OPENROUTER_API_KEY) {
    return "(ตั้งค่า OPENROUTER_API_KEY ใน .env.local เพื่อเปิดใช้งาน AI Summary)";
  }
  const prompt =
    `หัวข้องานวิจัย: ${item.title}\n\n` +
    `บทคัดย่อ:\n${item.abstract}\n\n` +
    `สรุปเฉพาะ "Clinical Takeaways" ที่หมอนำไปใช้จริงได้ใน 2-3 บรรทัด (ภาษาไทย). ` +
    `ใช้ **ตัวหนา** เน้นคำสำคัญเมื่อเกี่ยวกับ ผลข้างเคียง/ข้อห้าม/ขนาดยา.`;
  try {
    const { text } = await generateText({
      model: pickModel(model),
      system:
        "คุณเป็นแพทย์ผู้เชี่ยวชาญที่เขียนสรุปงานวิจัยสำหรับเพื่อนแพทย์ ตอบกระชับ ชัดเจน ตรงประเด็น",
      prompt,
      temperature: 0.2,
    });
    // Count this successful call toward today's quota so UsageBar reflects
    // real spend (chat route does the same).
    bumpUsage(model || DEFAULT_MODEL);
    return text.trim();
  } catch (err) {
    return `(AI summary error: ${err instanceof Error ? err.message : "unknown"})`;
  }
}

/**
 * GET /api/journal/feed?model=<id>&limit=<n>&refresh=1
 *
 * Weekly-reset behavior:
 *  - The aggregated payload is cached under an ISO-week key so every visit
 *    within the same week returns the same digest with zero LLM calls.
 *  - The key changes automatically on Monday 00:00 UTC.
 *  - `?refresh=1` busts both the weekly payload cache AND per-item summary
 *    cache so the user can force a fresh pull (costs quota — warn in UI).
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const model = url.searchParams.get("model") || undefined;
  const limitPerFeed = Math.max(
    1,
    Math.min(10, Number(url.searchParams.get("limit") || 5))
  );
  const refresh = url.searchParams.get("refresh") === "1";

  const weekKey = isoWeekKey();
  const nextResetAt = nextWeekBoundaryUtc().toISOString();
  const weekCacheKey = `${CACHE_KEY_PREFIX}week:${weekKey}:${model || "default"}:${limitPerFeed}`;

  // Fast path: return the cached weekly digest verbatim, no RSS fetches,
  // no LLM calls. This is the common case.
  if (!refresh) {
    const cached = cacheGet<JournalFeedResponse>(weekCacheKey);
    if (cached) {
      return Response.json({
        ok: true,
        data: { ...cached, weekKey, nextResetAt, cached: true },
      });
    }
  }

  const parser = new Parser({ timeout: 10_000 });
  const items: JournalItem[] = [];
  const warnings: { source: string; reason: string }[] = [];

  // Fetch all feeds in parallel
  const settled = await Promise.allSettled(
    FEEDS.map(async (feed) => ({ feed, parsed: await fetchFeed(parser, feed) }))
  );

  for (const r of settled) {
    if (r.status === "rejected") {
      const reason = r.reason instanceof Error ? r.reason.message : String(r.reason);
      warnings.push({ source: "feed", reason });
      continue;
    }
    const { feed, parsed } = r.value;
    const entries = (parsed.items || []).slice(0, limitPerFeed);

    for (const e of entries) {
      const guid = e.guid || e.link || e.title || "";
      const id = hash(`${feed.id}::${guid}`);
      const abstract = stripHtml(
        e.contentSnippet || e.content || e.summary || ""
      ).slice(0, 1800);
      const cacheKey = `${CACHE_KEY_PREFIX}${id}:${model || "default"}`;

      // Per-item summary cache: kept across weeks so articles that reappear
      // in the feed don't get re-summarized and re-charged.
      let aiSummary = refresh ? null : cacheGet<string>(cacheKey);
      if (!aiSummary) {
        aiSummary = await summarize(
          { title: e.title || "(untitled)", abstract },
          model
        );
        cacheSet(cacheKey, aiSummary, SUMMARY_TTL_SECONDS);
      }

      items.push({
        id,
        source: feed.source,
        title: stripHtml(e.title || "(untitled)"),
        link: e.link || "",
        publishedAt: e.isoDate || e.pubDate,
        abstract,
        tags: feed.defaultTags || [],
        aiSummary,
      });
    }
  }

  // Newest first
  items.sort((a, b) => {
    const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
    const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
    return tb - ta;
  });

  const payload: JournalFeedResponse & {
    warnings?: { source: string; reason: string }[];
  } = {
    fetchedAt: new Date().toISOString(),
    items,
    weekKey,
    nextResetAt,
    cached: false,
    ...(warnings.length ? { warnings } : {}),
  };

  // Snapshot this week's digest so every other visit within the week is
  // served from cache. We strip `cached: false` before storing so the
  // marker reflects truth on retrieval.
  cacheSet(
    weekCacheKey,
    { ...payload, cached: true },
    WEEK_TTL_SECONDS
  );

  return Response.json({ ok: true, data: payload });
}

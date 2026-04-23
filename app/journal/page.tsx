"use client";

import { useCallback, useEffect, useState } from "react";
import { JournalCard } from "@/components/JournalCard";
import { ModelSelector } from "@/components/ModelSelector";
import { UsageBar } from "@/components/UsageBar";
import type { JournalItem, JournalFeedResponse } from "@/lib/types";

/**
 * Rough per-refresh cost estimate shown next to the refresh button so the
 * user knows how many AI requests a refresh might consume. `limit` mirrors
 * the default `limitPerFeed` in `/api/journal/feed`.
 */
const FEED_COUNT = 5;
const DEFAULT_LIMIT_PER_FEED = 5;
const REFRESH_COST_MAX = FEED_COUNT * DEFAULT_LIMIT_PER_FEED;

/** Render a human-friendly "in 3 วัน" / "พรุ่งนี้" string for the ISO reset ts. */
function formatNextReset(iso: string): string {
  const target = new Date(iso);
  const now = new Date();
  const diffMs = target.getTime() - now.getTime();
  const hours = Math.max(0, Math.round(diffMs / 3_600_000));
  if (hours < 24) return `อีก ~${hours} ชม.`;
  const days = Math.round(hours / 24);
  if (days === 1) return "พรุ่งนี้";
  return `อีก ~${days} วัน (${target.toLocaleDateString()})`;
}

export default function JournalPage() {
  const [model, setModel] = useState<string>(
    "meta-llama/llama-3.3-70b-instruct:free"
  );
  const [items, setItems] = useState<JournalItem[]>([]);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [weekKey, setWeekKey] = useState<string | null>(null);
  const [nextResetAt, setNextResetAt] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState<boolean>(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saveHint, setSaveHint] = useState<string | null>(null);
  // Bump every time a fetch finishes so <UsageBar/> re-queries /api/usage
  // and reflects the AI calls the journal route just made.
  const [usageVersion, setUsageVersion] = useState(0);

  const load = useCallback(
    async (refresh = false) => {
      setLoading(true);
      setError(null);
      try {
        const url = new URL("/api/journal/feed", window.location.origin);
        url.searchParams.set("model", model);
        if (refresh) url.searchParams.set("refresh", "1");
        const res = await fetch(url.toString());
        const json = (await res.json()) as
          | { ok: true; data: JournalFeedResponse }
          | { ok: false; error: string };
        if (!json.ok) throw new Error(json.error);
        setItems(json.data.items);
        setFetchedAt(json.data.fetchedAt);
        setWeekKey(json.data.weekKey ?? null);
        setNextResetAt(json.data.nextResetAt ?? null);
        setFromCache(!!json.data.cached);
      } catch (e) {
        setError(e instanceof Error ? e.message : "unknown error");
      } finally {
        setLoading(false);
        setUsageVersion((v) => v + 1);
      }
    },
    [model]
  );

  /** Ask the user to confirm before force-refreshing — it costs ~25 AI req. */
  const onManualRefresh = useCallback(() => {
    const ok = window.confirm(
      `รีเฟรชใหม่จะดึงวารสารและสรุปด้วย AI ใหม่ทั้งหมด ใช้โควต้าประมาณ ${REFRESH_COST_MAX} requests\n\nโดยปกติ digest จะรีเซ็ตอัตโนมัติทุกวันจันทร์ (UTC) อยู่แล้ว — ต้องการรีเฟรชตอนนี้หรือไม่?`
    );
    if (ok) load(true);
  }, [load]);

  useEffect(() => {
    load();
  }, [load]);

  const saveToWorkspace = useCallback(async (item: JournalItem) => {
    const safeTitle = item.title
      .replace(/[^A-Za-z0-9ก-๙\s\-_.]/g, "")
      .slice(0, 80)
      .trim()
      .replace(/\s+/g, "-");
    const path = `journal/${item.source.toLowerCase()}-${safeTitle || item.id}.md`;

    setSaveHint(`⌛ กำลังดึงบทความเต็มจาก ${item.source}…`);

    // Try to pull the full article body from the article URL. If that
    // fails (paywall, timeout, etc.) we still save the summary + abstract
    // so the user never loses what they clicked.
    let fullBody = "";
    let fullByline: string | undefined;
    let fetchedFull = false;
    if (item.link) {
      try {
        const res = await fetch(
          `/api/journal/article?url=${encodeURIComponent(item.link)}`
        );
        const json = (await res.json()) as
          | {
              ok: true;
              data: { markdown: string; byline?: string; length: number };
            }
          | { ok: false; error: string };
        if (json.ok && json.data.markdown.trim()) {
          fullBody = json.data.markdown.trim();
          fullByline = json.data.byline;
          fetchedFull = true;
        }
      } catch {
        /* fall through — we'll save without the full body */
      }
    }

    const parts: string[] = [];
    parts.push(`# ${item.title}\n`);
    parts.push(`- **Source:** ${item.source}`);
    if (fullByline) parts.push(`- **By:** ${fullByline}`);
    if (item.publishedAt) parts.push(`- **Published:** ${item.publishedAt}`);
    if (item.link) parts.push(`- **Link:** ${item.link}`);
    if (item.tags.length) parts.push(`- **Tags:** ${item.tags.join(", ")}`);

    if (fetchedFull) {
      parts.push(`\n## Full Article\n\n${fullBody}\n`);
    }

    if (item.abstract) {
      parts.push(`\n## Abstract (RSS snippet)\n\n${item.abstract}\n`);
    }

    if (item.aiSummary) {
      parts.push(`\n## AI Summary (Clinical Takeaways)\n\n${item.aiSummary}\n`);
    }

    if (!fetchedFull && item.link) {
      parts.push(
        `\n> ดึงบทความเต็มจากลิงก์ไม่สำเร็จ (อาจโดน paywall หรือ timeout) — อ่านฉบับเต็มได้ที่: ${item.link}\n`
      );
    }

    const md = parts.join("\n");
    const res = await fetch("/api/files/write", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path, content: md }),
    });
    const json = await res.json();
    if (!json.ok) {
      setSaveHint(`⚠ ${json.error}`);
    } else {
      const suffix = fetchedFull
        ? " (บทความเต็ม)"
        : " (เฉพาะบทคัดย่อ — บทความเต็มดึงไม่ได้)";
      setSaveHint(`✓ บันทึกแล้ว: ${path}${suffix}`);
    }
    setTimeout(() => setSaveHint(null), 5000);
  }, []);

  return (
    <div className="max-w-5xl mx-auto px-5 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-ink-900">
            Weekly Journal Digest
          </h1>
          <p className="text-sm text-ink-500 mt-1">
            งานวิจัยใหม่จากวารสารการแพทย์ชั้นนำ พร้อมสรุป <em>Clinical Takeaways</em> ด้วย AI —{" "}
            <span className="text-brand-700">รีเซ็ตอัตโนมัติทุกวันจันทร์</span>
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-xs text-ink-400">
            {weekKey && <span>สัปดาห์ {weekKey}</span>}
            {fetchedAt && (
              <span>
                ดึงข้อมูลเมื่อ {new Date(fetchedAt).toLocaleString()}
                {fromCache ? " · (จากแคช)" : ""}
              </span>
            )}
            {nextResetAt && (
              <span>รีเซ็ตครั้งถัดไป {formatNextReset(nextResetAt)}</span>
            )}
          </div>
        </div>
        <div className="flex items-end gap-3">
          <div className="flex flex-col gap-1 w-60">
            <ModelSelector value={model} onChange={setModel} />
            <UsageBar refreshKey={usageVersion} focusedModelId={model} />
          </div>
          <div className="flex flex-col items-end gap-1">
            <button
              onClick={onManualRefresh}
              disabled={loading}
              className="h-[34px] rounded-full bg-white border border-paper-200 hover:bg-paper-100 px-4 text-sm text-ink-700 disabled:opacity-50 transition"
              title={`รีเฟรชอาจใช้ได้ถึง ${REFRESH_COST_MAX} requests — โดยปกติรอรีเซ็ตอัตโนมัติทุกวันจันทร์ก็พอ`}
            >
              {loading ? "Loading…" : "↻ รีเฟรชตอนนี้"}
            </button>
            <span className="text-[10px] text-ink-400 leading-none">
              ไม่จำเป็น · ใช้ ~{REFRESH_COST_MAX} req
            </span>
          </div>
        </div>
      </div>

      {saveHint && (
        <div className="mb-3 rounded-xl bg-brand-50 border border-brand-100 px-3 py-2 text-xs text-brand-700">
          {saveHint}
        </div>
      )}

      {error && (
        <div className="mb-3 rounded-xl bg-red-50 border border-red-100 px-3 py-2 text-sm text-red-700">
          ⚠ {error}
        </div>
      )}

      {loading && items.length === 0 && (
        <div className="text-sm text-ink-500">
          กำลังดึงและสรุปงานวิจัย<span className="dots"></span>
        </div>
      )}

      <div className="grid gap-4">
        {items.map((it) => (
          <JournalCard
            key={it.id}
            item={it}
            onSaveToWorkspace={saveToWorkspace}
          />
        ))}
      </div>
    </div>
  );
}

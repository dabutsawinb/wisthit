"use client";

import clsx from "clsx";
import { useCallback, useEffect, useState } from "react";

type UsageData = {
  date: string;
  total: number;
  perModel: Record<string, number>;
  dailyLimit: number;
  percent: number;
  isFreeTier: boolean;
  rateLimit: { requests: number; interval: string } | null;
};

type Props = {
  /** Bump this number any time a chat message completes — triggers refetch. */
  refreshKey?: number;
  /** Optional: highlight today's usage for this model id. */
  focusedModelId?: string | null;
};

export function UsageBar({ refreshKey = 0, focusedModelId }: Props) {
  const [data, setData] = useState<UsageData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/usage");
      const json = (await res.json()) as { ok: boolean; data: UsageData };
      if (json.ok) setData(json.data);
    } catch {
      /* ignore — UI silently retries on next refreshKey */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  if (loading && !data) {
    return (
      <div className="text-[11px] text-ink-400">กำลังเช็คโควต้า…</div>
    );
  }
  if (!data) return null;

  const pct = data.percent;
  const color =
    pct >= 90
      ? "bg-red-500"
      : pct >= 70
        ? "bg-amber-500"
        : "bg-brand-500";
  const textColor =
    pct >= 90
      ? "text-red-700"
      : pct >= 70
        ? "text-amber-700"
        : "text-ink-600";

  const modelCount = focusedModelId ? data.perModel[focusedModelId] ?? 0 : null;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className={clsx("text-[11px] font-medium", textColor)}>
          โควต้าฟรีวันนี้ · {data.total}/{data.dailyLimit} req
        </span>
        <span className={clsx("text-[11px] tabular-nums", textColor)}>
          {pct}%
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-paper-200 overflow-hidden">
        <div
          className={clsx("h-full transition-all duration-300", color)}
          style={{ width: `${Math.max(2, pct)}%` }}
          aria-label={`ใช้ไปแล้ว ${pct}%`}
        />
      </div>
      <div className="flex items-center justify-between text-[10px] text-ink-400">
        <span>
          {modelCount !== null ? (
            <>โมเดลนี้ใช้ไป {modelCount} ครั้ง</>
          ) : (
            <>รีเซ็ตเวลาเที่ยงคืน UTC</>
          )}
        </span>
        <span>
          {data.isFreeTier ? "Free tier" : "Paid tier"}
          {data.rateLimit &&
            ` · ${data.rateLimit.requests}/${data.rateLimit.interval}`}
        </span>
      </div>
    </div>
  );
}

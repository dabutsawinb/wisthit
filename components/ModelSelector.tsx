"use client";

import { useEffect, useState } from "react";
import type { ModelOption } from "@/lib/types";

type Props = {
  value: string;
  onChange: (id: string) => void;
  className?: string;
  compact?: boolean;
};

export function ModelSelector({ value, onChange, className, compact }: Props) {
  const [models, setModels] = useState<ModelOption[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/models");
        const json = (await res.json()) as { ok: boolean; data: ModelOption[] };
        if (!cancelled && json.ok) {
          setModels(json.data);
          // Auto-select the recommended (first) model if current value isn't
          // in the list — guarantees the dropdown always shows a valid pick.
          if (json.data.length > 0 && !json.data.some((m) => m.id === value)) {
            onChange(json.data[0].id);
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={className}>
      {!compact && (
        <label className="block text-[11px] font-medium text-ink-500 mb-1 uppercase tracking-wider">
          AI Model
        </label>
      )}
      <div className="relative">
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full appearance-none rounded-full border border-paper-200 bg-white px-3 py-1.5 pr-8 text-sm text-ink-700 focus:outline-none focus:border-brand-400 focus:shadow-ring transition"
          disabled={loading}
        >
          {loading ? (
            <option>Loading models…</option>
          ) : models.length === 0 ? (
            <option value="">(no models found)</option>
          ) : (
            models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))
          )}
        </select>
        <svg
          viewBox="0 0 20 20"
          className="w-4 h-4 text-ink-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
          fill="currentColor"
        >
          <path d="M5 8l5 5 5-5H5z" />
        </svg>
      </div>
    </div>
  );
}

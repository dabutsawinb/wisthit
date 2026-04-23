"use client";

import type { JournalItem } from "@/lib/types";

type Props = {
  item: JournalItem;
  onSaveToWorkspace?: (item: JournalItem) => void;
};

function renderBold(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) => {
    if (p.startsWith("**") && p.endsWith("**")) {
      return (
        <strong key={i} className="text-red-700">
          {p.slice(2, -2)}
        </strong>
      );
    }
    return <span key={i}>{p}</span>;
  });
}

export function JournalCard({ item, onSaveToWorkspace }: Props) {
  const date = item.publishedAt
    ? new Date(item.publishedAt).toLocaleDateString()
    : "";
  return (
    <article className="bg-white rounded-2xl border border-paper-200 shadow-soft p-5 flex flex-col gap-3 hover:border-brand-300 transition">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider rounded-full px-2 py-0.5 bg-brand-50 text-brand-700">
              {item.source}
            </span>
            {item.tags.map((t) => (
              <span
                key={t}
                className="text-[10px] rounded-full px-2 py-0.5 bg-paper-100 text-ink-500"
              >
                {t}
              </span>
            ))}
            {date && <span className="text-[10px] text-ink-400">· {date}</span>}
          </div>
          <h3 className="text-base font-semibold text-ink-900 leading-snug">
            {item.title}
          </h3>
        </div>
      </header>

      {item.aiSummary && (
        <div className="rounded-xl bg-brand-50/70 border border-brand-100 px-4 py-3 text-sm text-ink-900 leading-relaxed">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-brand-700 mb-1">
            <svg viewBox="0 0 20 20" className="w-3.5 h-3.5" fill="currentColor">
              <path d="M10 2l2.39 4.84 5.34.78-3.87 3.77.92 5.32L10 14.2 5.22 16.7l.92-5.32L2.27 7.62l5.34-.78L10 2z" />
            </svg>
            AI Summary · Clinical Takeaways
          </div>
          <div className="whitespace-pre-wrap">{renderBold(item.aiSummary)}</div>
        </div>
      )}

      {item.abstract && (
        <details className="text-xs text-ink-500">
          <summary className="cursor-pointer hover:text-ink-900">
            บทคัดย่อต้นฉบับ (Abstract)
          </summary>
          <p className="mt-2 whitespace-pre-wrap leading-relaxed">
            {item.abstract}
          </p>
        </details>
      )}

      <footer className="flex items-center justify-between pt-1 border-t border-paper-200">
        {item.link ? (
          <a
            href={item.link}
            target="_blank"
            rel="noreferrer"
            className="text-xs text-brand-600 hover:text-brand-700 inline-flex items-center gap-1"
          >
            อ่านฉบับเต็ม
            <svg viewBox="0 0 20 20" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 14l8-8M8 6h6v6" />
            </svg>
          </a>
        ) : (
          <span />
        )}
        {onSaveToWorkspace && (
          <button
            onClick={() => onSaveToWorkspace(item)}
            className="text-xs rounded-full border border-paper-200 bg-white px-3 py-1 hover:bg-paper-100 text-ink-700 transition"
            title="บันทึกเป็นโน้ตใน Workspace"
          >
            💾 Save to Workspace
          </button>
        )}
      </footer>
    </article>
  );
}

// Shared TypeScript interfaces for frontend + backend.
// Keep these strict — UI & API agree on the same shapes.

export type FileNode = {
  name: string;
  path: string; // always relative to WORKSPACE_ROOT, POSIX-style (uses "/")
  type: "file" | "dir";
  size?: number;
  modifiedAt?: string; // ISO date
  children?: FileNode[];
};

export type ChatRole = "user" | "assistant" | "system";

export type ChatMessage = {
  id: string;
  role: ChatRole;
  content: string;
  createdAt?: string;
};

export type ModelOption = {
  id: string;        // e.g. "meta-llama/llama-3.1-8b-instruct:free"
  label: string;     // UI label
  free?: boolean;
};

// --- Journal digest ---
export type JournalItem = {
  id: string;           // deterministic hash of feed+guid
  source: string;       // "PubMed", "NEJM", "The Lancet", etc.
  title: string;
  link: string;
  publishedAt?: string;
  abstract?: string;
  tags: string[];
  aiSummary?: string;   // Thai clinical takeaway. May contain **bold**.
};

export type JournalFeedResponse = {
  fetchedAt: string;
  items: JournalItem[];
  /** ISO week identifier like "2026-W17". Same key = same digest. */
  weekKey?: string;
  /** ISO timestamp for the next Monday 00:00 UTC (auto-reset boundary). */
  nextResetAt?: string;
  /** True if this response came from the weekly cache (no fresh fetch). */
  cached?: boolean;
};

// Generic API envelopes
export type ApiOk<T> = { ok: true; data: T };
export type ApiErr = { ok: false; error: string };
export type ApiResult<T> = ApiOk<T> | ApiErr;

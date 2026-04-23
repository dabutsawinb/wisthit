"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import clsx from "clsx";
import type { FileNode } from "@/lib/types";

type Props = {
  selectedPath?: string | null;
  onSelect: (path: string) => void;
  /** Called after the workspace was cleared so the parent can reset UI state. */
  onCleared?: () => void;
  /** Bump this number to force an external reload (e.g. after AI creates a file). */
  refreshKey?: number;
};

export function FileTree({
  selectedPath,
  onSelect,
  onCleared,
  refreshKey = 0,
}: Props) {
  const [tree, setTree] = useState<FileNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/files/tree");
      const json = (await res.json()) as
        | { ok: true; data: FileNode[] }
        | { ok: false; error: string };
      if (!json.ok) throw new Error(json.error);
      setTree(json.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "unknown error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload, refreshKey]);

  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);

  const handleClearAll = useCallback(async () => {
    if (tree.length === 0) return;
    const ok = window.confirm(
      "ลบไฟล์ทั้งหมดในเวิร์กสเปซ?\nการดำเนินการนี้ย้อนกลับไม่ได้"
    );
    if (!ok) return;
    setClearing(true);
    setUploadMsg(null);
    try {
      const res = await fetch("/api/files/clear", { method: "POST" });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { removed: number };
        error?: string;
      };
      if (!json.ok) throw new Error(json.error || "clear failed");
      setUploadMsg(`✓ ลบไฟล์แล้ว ${json.data?.removed ?? 0} รายการ`);
      onCleared?.();
    } catch (e) {
      setUploadMsg(`⚠ ${e instanceof Error ? e.message : "clear failed"}`);
    } finally {
      setClearing(false);
      setTimeout(() => setUploadMsg(null), 3000);
      reload();
    }
  }, [tree.length, onCleared, reload]);

  const handleUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setUploadMsg(null);
    try {
      const form = new FormData();
      for (const f of Array.from(files)) form.append("file", f, f.name);
      const res = await fetch("/api/files/upload", {
        method: "POST",
        body: form,
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: {
          uploaded: Array<{ path: string }>;
          failed: Array<{ name: string; error: string }>;
        };
        error?: string;
      };
      if (!json.ok) {
        const failMsg =
          json.data?.failed
            ?.map((f) => `${f.name}: ${f.error}`)
            .join(", ") || json.error || "upload failed";
        setUploadMsg(`⚠ ${failMsg}`);
      } else {
        setUploadMsg(`✓ อัปโหลด ${json.data?.uploaded.length ?? 0} ไฟล์`);
      }
    } catch (e) {
      setUploadMsg(`⚠ ${e instanceof Error ? e.message : "upload failed"}`);
    } finally {
      setUploading(false);
      setTimeout(() => setUploadMsg(null), 3000);
      if (fileInputRef.current) fileInputRef.current.value = "";
      reload();
    }
  };

  const flatten = (nodes: FileNode[]): FileNode[] =>
    nodes.flatMap((n) =>
      n.type === "dir" ? flatten(n.children || []) : [n]
    );

  const filtered = query.trim()
    ? flatten(tree).filter((n) =>
        n.path.toLowerCase().includes(query.toLowerCase())
      )
    : null;

  return (
    <div className="h-full flex flex-col bg-white">
      <div className="px-4 pt-4 pb-3 border-b border-paper-200">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-ink-900">ไฟล์ของฉัน</h3>
          <div className="flex items-center gap-1">
            <button
              className="p-1 rounded-md text-ink-500 hover:text-red-600 hover:bg-red-50 disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-ink-500 transition"
              onClick={handleClearAll}
              disabled={clearing || tree.length === 0}
              title={
                tree.length === 0
                  ? "ยังไม่มีไฟล์"
                  : clearing
                    ? "กำลังลบ…"
                    : "ลบไฟล์ทั้งหมด"
              }
              aria-label="ลบไฟล์ทั้งหมด"
            >
              <svg
                viewBox="0 0 20 20"
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M4 6h12" />
                <path d="M8 6V4.5A1.5 1.5 0 0 1 9.5 3h1A1.5 1.5 0 0 1 12 4.5V6" />
                <path d="M6 6v9a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2V6" />
                <path d="M9 10v4M11 10v4" />
              </svg>
            </button>
            <button
              className="p-1 rounded-md text-ink-500 hover:text-ink-900 hover:bg-paper-100 transition"
              onClick={reload}
              title="รีโหลด"
              aria-label="รีโหลดรายการไฟล์"
            >
              <svg
                viewBox="0 0 20 20"
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M15 7A6 6 0 0 0 4 10" />
                <path d="M5 13a6 6 0 0 0 11-3" />
                <path d="M15 4v3h-3M5 16v-3h3" />
              </svg>
            </button>
          </div>
        </div>

        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-brand-500 hover:bg-brand-600 disabled:opacity-60 text-white text-sm px-3 py-2 shadow-soft transition"
        >
          <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="M10 4v12M4 10h12" />
          </svg>
          {uploading ? "กำลังอัปโหลด…" : "เพิ่มไฟล์"}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".txt,.md,.markdown,.json,.yml,.yaml,.toml,.ini,.csv,.tsv,.log,.js,.jsx,.ts,.tsx,.mjs,.cjs,.css,.scss,.sass,.less,.html,.htm,.xml,.svg,.py,.rb,.php,.go,.rs,.java,.c,.h,.cpp,.hpp,.cs,.sh,.bash,.zsh,.ps1,.sql,.env,.conf,.pdf,.doc,.docx,.odt,.rtf,.xls,.xlsx,.ods,.ppt,.pptx,.odp,.png,.jpg,.jpeg,.gif,.webp,.bmp,.ico,.tif,.tiff,.heic,.mp3,.wav,.ogg,.m4a,.flac,.mp4,.webm,.mov,.mkv"
          className="hidden"
          onChange={(e) => handleUpload(e.target.files)}
        />
        {uploadMsg && (
          <p
            className={clsx(
              "mt-2 text-[11px]",
              uploadMsg.startsWith("✓") ? "text-brand-700" : "text-red-600"
            )}
          >
            {uploadMsg}
          </p>
        )}

        <div className="mt-3 relative">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ค้นหาไฟล์..."
            className="w-full rounded-full bg-paper-100 border border-paper-200 text-sm pl-9 pr-3 py-1.5 focus:outline-none focus:border-brand-400 focus:bg-white"
          />
          <svg
            viewBox="0 0 20 20"
            className="w-4 h-4 text-ink-400 absolute left-3 top-1/2 -translate-y-1/2"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <circle cx="9" cy="9" r="5" />
            <path d="m14 14 3 3" strokeLinecap="round" />
          </svg>
        </div>
      </div>

      <div className="flex-1 overflow-auto py-2 text-sm">
        {loading && <div className="px-4 py-6 text-ink-400 text-sm">Loading…</div>}
        {error && <div className="px-4 text-red-600 text-xs">⚠ {error}</div>}
        {!loading && !error && tree.length === 0 && (
          <div className="px-4 py-8 text-center">
            <div className="mx-auto w-12 h-12 rounded-full bg-paper-100 flex items-center justify-center mb-3">
              <svg viewBox="0 0 20 20" className="w-6 h-6 text-ink-400" fill="none" stroke="currentColor" strokeWidth="1.6">
                <path d="M4 6a2 2 0 0 1 2-2h3l2 2h3a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6Z" />
              </svg>
            </div>
            <p className="text-xs text-ink-500">
              ยังไม่มีไฟล์ กด "เพิ่มไฟล์" เพื่อเริ่ม
            </p>
            <p className="text-[11px] text-ink-400 mt-1">
              รองรับ .md/.txt, โค้ด, PDF, Word, Excel, PowerPoint, รูปภาพ
            </p>
          </div>
        )}

        {filtered ? (
          <ul>
            {filtered.map((n) => (
              <FileRow
                key={n.path}
                node={n}
                depth={0}
                selected={selectedPath === n.path}
                onSelect={onSelect}
              />
            ))}
            {filtered.length === 0 && (
              <li className="px-4 py-3 text-xs text-ink-400">(ไม่พบไฟล์)</li>
            )}
          </ul>
        ) : (
          <ul>
            {tree.map((n) => (
              <TreeNode
                key={n.path}
                node={n}
                selectedPath={selectedPath}
                onSelect={onSelect}
                depth={0}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function FileRow({
  node,
  depth,
  selected,
  onSelect,
}: {
  node: FileNode;
  depth: number;
  selected: boolean;
  onSelect: (p: string) => void;
}) {
  return (
    <li>
      <button
        onClick={() => onSelect(node.path)}
        className={clsx(
          "w-full text-left flex items-center gap-2 rounded-lg mx-2 px-2 py-1.5 transition",
          selected
            ? "bg-brand-50 text-brand-700"
            : "hover:bg-paper-100 text-ink-700"
        )}
        style={{ paddingLeft: 8 + depth * 12 }}
        title={node.path}
      >
        <FileIcon selected={selected} />
        <span className="truncate text-sm">{node.name}</span>
      </button>
    </li>
  );
}

function TreeNode({
  node,
  selectedPath,
  onSelect,
  depth,
}: {
  node: FileNode;
  selectedPath?: string | null;
  onSelect: (p: string) => void;
  depth: number;
}) {
  const [open, setOpen] = useState(depth < 1);
  const isSelected = selectedPath === node.path;

  if (node.type === "dir") {
    return (
      <li>
        <button
          onClick={() => setOpen((v) => !v)}
          className="w-full text-left flex items-center gap-1 mx-2 rounded-lg px-2 py-1.5 hover:bg-paper-100 text-ink-700 transition"
          style={{ paddingLeft: 8 + depth * 12 }}
        >
          <svg
            viewBox="0 0 20 20"
            className={clsx(
              "w-3 h-3 transition-transform text-ink-400",
              open && "rotate-90"
            )}
            fill="currentColor"
          >
            <path d="M7 5l6 5-6 5V5z" />
          </svg>
          <FolderIcon />
          <span className="font-medium text-sm">{node.name}</span>
        </button>
        {open && node.children && (
          <ul>
            {node.children.map((c) => (
              <TreeNode
                key={c.path}
                node={c}
                selectedPath={selectedPath}
                onSelect={onSelect}
                depth={depth + 1}
              />
            ))}
          </ul>
        )}
      </li>
    );
  }

  return (
    <FileRow
      node={node}
      depth={depth}
      selected={isSelected}
      onSelect={onSelect}
    />
  );
}

function FileIcon({ selected }: { selected: boolean }) {
  return (
    <svg
      viewBox="0 0 20 20"
      className={clsx(
        "w-4 h-4 shrink-0",
        selected ? "text-brand-600" : "text-ink-400"
      )}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <path d="M6 3h6l4 4v10a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
      <path d="M12 3v4h4" />
    </svg>
  );
}

function FolderIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      className="w-4 h-4 shrink-0 text-brand-500"
      fill="currentColor"
    >
      <path d="M3 6a2 2 0 0 1 2-2h3l2 2h5a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6Z" />
    </svg>
  );
}

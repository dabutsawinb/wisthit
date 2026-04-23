import { promises as fs, Dirent } from "node:fs";
import path from "node:path";
import type { FileNode } from "./types";

/**
 * Resolve the WORKSPACE_ROOT once per process.
 * All file operations in API routes MUST go through safeResolve() so that
 * the user can never escape this directory (path-traversal).
 */
export function getWorkspaceRoot(): string {
  const raw = process.env.WORKSPACE_ROOT || "./workspace";
  return path.resolve(process.cwd(), raw);
}

export async function ensureWorkspaceRoot() {
  const root = getWorkspaceRoot();
  await fs.mkdir(root, { recursive: true });
  return root;
}

/**
 * Resolve a caller-supplied relative path to an absolute path while
 * guaranteeing it stays inside the workspace root.
 */
export function safeResolve(userPath: string): {
  absolute: string;
  relative: string;
} {
  if (typeof userPath !== "string") throw new Error("Invalid path");
  if (userPath.includes("\0")) throw new Error("Invalid path");

  const root = getWorkspaceRoot();
  const cleaned = userPath.replace(/^[/\\]+/, "").trim();
  const absolute = path.resolve(root, cleaned);
  const rel = path.relative(root, absolute);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error("Path escapes workspace root");
  }
  return { absolute, relative: rel.split(path.sep).join("/") };
}

/** Recursive tree listing, capped to avoid runaway on huge dirs. */
export async function listTree(
  relDir = "",
  opts: { maxEntries?: number } = {}
): Promise<FileNode[]> {
  const MAX = opts.maxEntries ?? 2000;
  const root = getWorkspaceRoot();
  const { absolute: startAbs } = safeResolve(relDir);
  let count = 0;

  async function walk(abs: string): Promise<FileNode[]> {
    let entries: Dirent[];
    try {
      entries = (await fs.readdir(abs, { withFileTypes: true })) as Dirent[];
    } catch {
      return [];
    }
    const out: FileNode[] = [];
    for (const e of entries) {
      if (count++ > MAX) break;
      if (e.name.startsWith(".")) continue;
      const childAbs = path.join(abs, e.name);
      const rel = path.relative(root, childAbs).split(path.sep).join("/");
      if (e.isDirectory()) {
        out.push({
          name: e.name,
          path: rel,
          type: "dir",
          children: await walk(childAbs),
        });
      } else if (e.isFile()) {
        const stat = await fs.stat(childAbs);
        out.push({
          name: e.name,
          path: rel,
          type: "file",
          size: stat.size,
          modifiedAt: stat.mtime.toISOString(),
        });
      }
    }
    out.sort((a, b) => {
      if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    return out;
  }
  return walk(startAbs);
}

/* ────────────────────────────────────────────────────────────
   File-type classification
   ──────────────────────────────────────────────────────────── */

const TEXT_EXT = new Set([
  "txt", "md", "markdown", "json", "yml", "yaml", "toml", "ini",
  "csv", "tsv", "log",
  "js", "jsx", "ts", "tsx", "mjs", "cjs",
  "css", "scss", "sass", "less",
  "html", "htm", "xml", "svg",
  "py", "rb", "php", "go", "rs", "java", "c", "h", "cpp", "hpp", "cs",
  "sh", "bash", "zsh", "ps1",
  "sql", "env", "conf", "dockerfile",
]);

const DOC_EXT = new Set([
  "pdf", "doc", "docx", "odt", "rtf",
  "xls", "xlsx", "ods",
  "ppt", "pptx", "odp",
]);

const IMAGE_EXT = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "tif", "tiff", "heic",
]);

const AUDIO_EXT = new Set(["mp3", "wav", "ogg", "m4a", "flac"]);
const VIDEO_EXT = new Set(["mp4", "webm", "mov", "mkv"]);

export type FileKind = "text" | "image" | "document" | "audio" | "video" | "binary";

export function classifyFile(p: string): FileKind {
  const ext = path.extname(p).replace(/^\./, "").toLowerCase();
  if (!ext) return "text";
  if (TEXT_EXT.has(ext)) return "text";
  if (IMAGE_EXT.has(ext)) return "image";
  if (DOC_EXT.has(ext)) return "document";
  if (AUDIO_EXT.has(ext)) return "audio";
  if (VIDEO_EXT.has(ext)) return "video";
  return "binary";
}

export function isLikelyText(p: string): boolean {
  return classifyFile(p) === "text";
}

/** Uploads: allow everything classified (reject only unknown binary). */
export function isAllowedUpload(p: string): boolean {
  return classifyFile(p) !== "binary";
}

const MIME_MAP: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  bmp: "image/bmp",
  ico: "image/x-icon",
  tif: "image/tiff",
  tiff: "image/tiff",
  heic: "image/heic",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  odt: "application/vnd.oasis.opendocument.text",
  rtf: "application/rtf",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odp: "application/vnd.oasis.opendocument.presentation",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  flac: "audio/flac",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  mkv: "video/x-matroska",
  txt: "text/plain; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  json: "application/json; charset=utf-8",
};

export function mimeOf(p: string): string {
  const ext = path.extname(p).replace(/^\./, "").toLowerCase();
  return MIME_MAP[ext] || "application/octet-stream";
}

/* ────────────────────────────────────────────────────────────
   Read / Write
   ──────────────────────────────────────────────────────────── */

const MAX_TEXT_BYTES = 2 * 1024 * 1024;      // 2MB — Monaco limit
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;   // 50MB — sanity cap for docs

export async function readTextFile(relPath: string): Promise<{
  content: string;
  size: number;
  modifiedAt: string;
  language: string;
}> {
  const { absolute } = safeResolve(relPath);
  const stat = await fs.stat(absolute);
  if (!stat.isFile()) throw new Error("Not a file");
  if (stat.size > MAX_TEXT_BYTES) throw new Error("File too large (>2MB)");
  if (!isLikelyText(relPath)) throw new Error("Not a text file");
  const content = await fs.readFile(absolute, "utf8");
  return {
    content,
    size: stat.size,
    modifiedAt: stat.mtime.toISOString(),
    language: inferLanguage(relPath),
  };
}

/** Read any file and return either text content OR binary metadata. */
export async function readFileAny(relPath: string) {
  const { absolute } = safeResolve(relPath);
  const stat = await fs.stat(absolute);
  if (!stat.isFile()) throw new Error("Not a file");

  const kind = classifyFile(relPath);
  const base = {
    path: relPath,
    kind,
    size: stat.size,
    modifiedAt: stat.mtime.toISOString(),
    mimeType: mimeOf(relPath),
  };
  if (kind === "text") {
    if (stat.size > MAX_TEXT_BYTES) {
      return { ...base, kind, tooLarge: true as const };
    }
    const content = await fs.readFile(absolute, "utf8");
    return {
      ...base,
      kind,
      content,
      language: inferLanguage(relPath),
    };
  }
  return base;
}

export async function writeTextFile(relPath: string, content: string) {
  const { absolute } = safeResolve(relPath);
  if (!isLikelyText(relPath)) throw new Error("Not a text file");
  await fs.mkdir(path.dirname(absolute), { recursive: true });
  await fs.writeFile(absolute, content, "utf8");
  const stat = await fs.stat(absolute);
  return { size: stat.size, modifiedAt: stat.mtime.toISOString() };
}

export async function writeBinaryFile(relPath: string, bytes: Uint8Array) {
  const { absolute } = safeResolve(relPath);
  if (!isAllowedUpload(relPath)) throw new Error("File type not allowed");
  if (bytes.byteLength > MAX_UPLOAD_BYTES) throw new Error("File too large (>50MB)");
  await fs.mkdir(path.dirname(absolute), { recursive: true });
  await fs.writeFile(absolute, bytes);
  const stat = await fs.stat(absolute);
  return { size: stat.size, modifiedAt: stat.mtime.toISOString() };
}

export async function readRawBytes(relPath: string) {
  const { absolute } = safeResolve(relPath);
  const stat = await fs.stat(absolute);
  if (!stat.isFile()) throw new Error("Not a file");
  const bytes = await fs.readFile(absolute);
  return { bytes, size: stat.size, mimeType: mimeOf(relPath) };
}

/**
 * Delete a single file or directory inside the workspace.
 * Refuses to delete the workspace root itself.
 */
export async function deletePath(relPath: string): Promise<void> {
  const { absolute, relative } = safeResolve(relPath);
  if (!relative) throw new Error("Refusing to delete workspace root");
  await fs.rm(absolute, { recursive: true, force: true });
}

/**
 * Remove every file & folder inside the workspace root (but keep the
 * root directory itself). Returns the count of top-level entries deleted.
 */
export async function clearWorkspace(): Promise<{ removed: number }> {
  const root = await ensureWorkspaceRoot();
  let removed = 0;
  let entries: Dirent[] = [];
  try {
    entries = (await fs.readdir(root, { withFileTypes: true })) as Dirent[];
  } catch {
    return { removed: 0 };
  }
  for (const e of entries) {
    // Skip hidden/dotfiles as a safety net (e.g. `.gitkeep`).
    if (e.name.startsWith(".")) continue;
    const abs = path.join(root, e.name);
    await fs.rm(abs, { recursive: true, force: true });
    removed += 1;
  }
  return { removed };
}

export function inferLanguage(p: string): string {
  const ext = path.extname(p).replace(/^\./, "").toLowerCase();
  const map: Record<string, string> = {
    ts: "typescript", tsx: "typescript",
    js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
    md: "markdown", markdown: "markdown",
    py: "python", rb: "ruby", go: "go", rs: "rust", java: "java",
    c: "c", h: "c", cpp: "cpp", hpp: "cpp", cs: "csharp",
    sh: "shell", bash: "shell", zsh: "shell",
    html: "html", htm: "html", xml: "xml", svg: "xml",
    css: "css", scss: "scss", less: "less",
    json: "json", yml: "yaml", yaml: "yaml",
    sql: "sql", toml: "toml", ini: "ini", env: "ini",
  };
  return map[ext] || "plaintext";
}

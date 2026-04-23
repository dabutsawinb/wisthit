/**
 * Client-side PDF text extraction via pdf.js loaded from cdnjs.
 * Kept in a separate module so it only loads when the user actually
 * opens a PDF — no cost on other pages.
 */

declare global {
  interface Window {
    pdfjsLib?: any;
  }
}

const PDFJS_VERSION = "3.11.174";
const PDFJS_URL = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.min.js`;
const PDFJS_WORKER = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.worker.min.js`;

let loadingPromise: Promise<void> | null = null;

function loadPdfJs(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("pdf.js only runs in the browser"));
  }
  if (window.pdfjsLib) return Promise.resolve();
  if (loadingPromise) return loadingPromise;
  loadingPromise = new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = PDFJS_URL;
    s.async = true;
    s.onload = () => {
      try {
        if (window.pdfjsLib?.GlobalWorkerOptions) {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
        }
        resolve();
      } catch (e) {
        reject(e);
      }
    };
    s.onerror = () => {
      loadingPromise = null;
      reject(new Error("Failed to load pdf.js from CDN"));
    };
    document.head.appendChild(s);
  });
  return loadingPromise;
}

/**
 * Download `fileUrl` (typically `/api/files/raw?path=...`), run it
 * through pdf.js and return the concatenated text with a `[Page N]`
 * header for each page. Truncates at `maxChars`.
 */
export async function extractPdfText(
  fileUrl: string,
  maxChars = 32_000
): Promise<string> {
  await loadPdfJs();
  if (!window.pdfjsLib) throw new Error("pdf.js not available");
  const pdf = await window.pdfjsLib.getDocument({
    url: fileUrl,
    disableWorker: false,
  }).promise;

  const parts: string[] = [];
  let total = 0;
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const pageText = (content.items as any[])
      .map((it) => (typeof it.str === "string" ? it.str : ""))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (pageText) {
      parts.push(`--- Page ${i} ---\n${pageText}`);
      total += pageText.length + 20;
      if (total > maxChars) {
        parts.push("[...truncated]");
        break;
      }
    }
  }
  return parts.join("\n\n").slice(0, maxChars + 64);
}

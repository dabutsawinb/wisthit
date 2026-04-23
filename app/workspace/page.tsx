"use client";

import { useCallback, useState } from "react";
import { FileTree } from "@/components/FileTree";
import { Editor } from "@/components/Editor";
import { ChatPanel } from "@/components/ChatPanel";
import { ModelSelector } from "@/components/ModelSelector";

const ACTION_PROMPTS: Record<string, string> = {
  explain: "ช่วยอธิบายโค้ด/ข้อความนี้ทีละส่วนให้เข้าใจง่าย:",
  refactor: "ช่วย refactor โค้ดนี้ให้อ่านง่ายและปลอดภัยขึ้น พร้อมอธิบายเหตุผลสั้น ๆ:",
  test: "ช่วยเขียน unit tests ที่ครอบคลุม edge cases สำหรับโค้ดนี้:",
};

export default function WorkspacePage() {
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [model, setModel] = useState<string>(
    "meta-llama/llama-3.3-70b-instruct:free"
  );
  const [inject, setInject] = useState<{ key: string; content: string } | null>(
    null
  );
  const [treeCollapsed, setTreeCollapsed] = useState(false);
  // Bumped every time the AI creates a file via tool call, which causes the
  // FileTree to re-fetch and show the new entry.
  const [treeVersion, setTreeVersion] = useState(0);

  const handleFilesChanged = useCallback((createdPath?: string) => {
    setTreeVersion((v) => v + 1);
    if (createdPath) setSelectedPath(createdPath);
  }, []);

  const handleAskAI = useCallback(
    (text: string, action: "explain" | "refactor" | "test") => {
      const prefix = ACTION_PROMPTS[action];
      const content = `${prefix}\n\n\`\`\`\n${text}\n\`\`\``;
      setInject({ key: `${action}-${Date.now()}`, content });
    },
    []
  );

  return (
    <div className="h-[calc(100vh-3.5rem)] px-4 py-4 bg-paper-100">
      {/* 2 main channels: left (files + editor) | right (chat) */}
      <div className="h-full grid gap-4 grid-cols-[minmax(0,1fr)_400px]">
        {/* ───── LEFT: file & folder panel ───── */}
        <section className="h-full rounded-2xl bg-white shadow-soft border border-paper-200 overflow-hidden flex">
          {/* inner file tree */}
          <div
            className={`${
              treeCollapsed ? "w-0" : "w-[240px]"
            } shrink-0 border-r border-paper-200 overflow-hidden transition-[width] duration-200`}
          >
            <FileTree
              selectedPath={selectedPath}
              onSelect={setSelectedPath}
              onCleared={() => setSelectedPath(null)}
              refreshKey={treeVersion}
            />
          </div>

          {/* collapse handle */}
          <button
            onClick={() => setTreeCollapsed((v) => !v)}
            className="w-5 shrink-0 hover:bg-paper-100 text-ink-400 hover:text-ink-700 border-r border-paper-200 flex items-center justify-center"
            title={treeCollapsed ? "แสดงรายการไฟล์" : "ซ่อนรายการไฟล์"}
          >
            <svg
              viewBox="0 0 20 20"
              className={`w-3 h-3 transition-transform ${
                treeCollapsed ? "rotate-180" : ""
              }`}
              fill="currentColor"
            >
              <path d="M12 4l-6 6 6 6V4z" />
            </svg>
          </button>

          {/* editor */}
          <div className="flex-1 min-w-0 flex flex-col">
            <Editor path={selectedPath} onAskAI={handleAskAI} />
          </div>
        </section>

        {/* ───── RIGHT: chat panel ───── */}
        <aside className="h-full rounded-2xl bg-white shadow-soft border border-paper-200 overflow-hidden flex flex-col">
          <div className="px-4 pt-3 pb-2 border-b border-paper-200">
            <ModelSelector value={model} onChange={setModel} />
          </div>
          <div className="flex-1 min-h-0">
            <ChatPanel
              model={model}
              system="คุณเป็นผู้ช่วย AI สำหรับแพทย์/นักพัฒนา ตอบเป็นภาษาเดียวกับที่ผู้ใช้ใช้ ตอบกระชับ ชัดเจน ใช้ code block ให้ถูกต้องเมื่อมีโค้ด"
              inject={inject}
              contextPath={selectedPath}
              onFilesChanged={handleFilesChanged}
            />
          </div>
        </aside>
      </div>
    </div>
  );
}

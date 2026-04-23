# Wishit!

**AI Workspace + Weekly Medical Journal Digest** — Next.js 14 App Router, TypeScript, Tailwind, Vercel AI SDK v4 ต่อตรงกับ OpenRouter

แอปเดียวแบ่งเป็น 2 โหมดการใช้งาน:

1. **`/workspace`** — AI pair-programmer / writer ที่ทำงานกับไฟล์จริงในโฟลเดอร์ sandbox พร้อม Monaco Editor, preview เอกสาร Office, และ chat panel ที่สั่งสร้าง/แก้ไฟล์ได้ผ่าน tool calling
2. **`/journal`** — สรุปงานวิจัยการแพทย์รายสัปดาห์จาก PubMed / NEJM / Lancet / BMJ / ScienceDaily พร้อม AI สรุป *Clinical Takeaways* ภาษาไทย บันทึกบทความฉบับเต็มลง workspace ได้

---

## Tech stack

| Layer | ใช้อะไร |
| --- | --- |
| Framework | Next.js 14 (App Router, Route Handlers, `runtime: "nodejs"`) |
| Language | TypeScript (strict) |
| Styling | Tailwind CSS — custom `brand` (เขียว) / `ink` / `paper` palette |
| Editor | `@monaco-editor/react` (lazy, client-only) |
| AI | Vercel AI SDK v4.3 (`ai`, `@ai-sdk/openai`) → OpenRouter |
| RSS | `rss-parser` |
| Office files | custom OOXML writer (docx) + extractor ไม่พึ่ง npm package หนักๆ |
| Cache | in-memory TTL (swap เป็น Redis/Mongo ได้ในไฟล์เดียว) |

ไม่มี database — ทั้งแอปอ่าน/เขียนผ่าน `./workspace` บน disk

---

## Quick start

```bash
npm install
cp .env.example .env.local      # ใส่ OPENROUTER_API_KEY
npm run dev                      # http://localhost:3000
```

กดจากหน้าแรกเข้า Workspace หรือ Journal

---

## ฟีเจอร์ระบบโดยละเอียด

### 1. Workspace (`/workspace`)

**File Tree**
- เห็นไฟล์ทั้งหมดใน `./workspace` แบบ tree
- สร้าง / rename / ลบ ไฟล์ได้
- ปุ่ม **Clear all** ลบไฟล์ทั้งโฟลเดอร์ (ยืนยันก่อน)
- **Upload** รองรับทั้ง text และ binary (PDF, DOCX, XLSX, PPTX, รูปภาพ) — binary เก็บเป็นไฟล์จริง แล้วให้ตัว extractor ดึงข้อความตอนเปิด

**Monaco Editor**
- auto-save แบบ debounced (พิมพ์เสร็จเงียบสักพักก็เซฟ)
- syntax highlight ตามนามสกุลไฟล์
- ปุ่มตรงบน toolbar: **Explain** / **Refactor** / **Write tests** — ส่งโค้ดที่ selected (หรือทั้งไฟล์) ให้ AI ผ่าน `/api/ai-edit`

**Document Preview**
- `.md` → render เป็น formatted markdown preview (headings, tables, code, links)
- `.docx` / `.pptx` / `.xlsx` → server-side extract แล้วโชว์เป็น "Word Preview" ในหน้า editor:
  - เอกสารที่ AI สร้างจะใช้ **sentinel prefix** (`@@title@@`, `@@h1@@` … `@@table@@…`, `@@chart@@…`) ให้ preview render ใกล้ Word จริง
  - ตารางกลายเป็น HTML `<table>` zebra-row
  - กราฟแท่งกลายเป็น HTML bar chart

**AI Chat Panel (ขวา)**
- streaming chat (SSE) ผ่าน `/api/chat`
- **Model selector** เลือกได้ทุกรุ่นที่ OpenRouter มี
- **Usage bar** โชว์โควต้าคงเหลือรายวัน + auto-fallback ถ้ารุ่นแรกเต็ม
- อ่านไฟล์ในเวิร์คสเปซได้ทุกประเภท (text / PDF / DOCX / XLSX / PPTX) — server extract ก่อนฉีดเข้า prompt
- **Tool calling** — AI สั่งให้ backend สร้างไฟล์ได้เอง:
  - `create_file` — ไฟล์ข้อความทั่วไป (md, ts, tsx, py, json, …)
  - `create_docx_file` — Word document จริง พร้อม markdown-like syntax:
    - หัวเรื่องหลัก/ย่อย, bullet/number lists, bold/italic, code block
    - **Pipe tables** → render เป็น `<w:tbl>` จริง (ไม่ใช่ text พิมพ์ pipe)
    - **```chart ... ```** fenced block → bar chart ของจริง (Word nested-table + แถบสีเขียวยาวตามค่า)

### 2. Journal Digest (`/journal`)

**ดึง feed**
- รายชื่อ feed อยู่ใน `lib/feeds.ts` (PubMed, NEJM, Lancet, BMJ, ScienceDaily-Medicine, …)
- parse ด้วย `rss-parser`, cache แบบ **weekly key** — รีเซ็ตอัตโนมัติทุกเช้าวันจันทร์ (UTC)
- มีปุ่ม **↻ รีเฟรชตอนนี้** (confirm dialog เตือนว่าจะกิน quota ~25 req)

**AI สรุป**
- สำหรับแต่ละบทความ AI สรุป *Clinical Takeaways* ภาษาไทยสั้นๆ 3–5 bullet (cache ต่อบทความ)

**Save to Workspace** (จุดสำคัญ)
- กดปุ่ม 💾 บนการ์ด → ระบบจะ:
  1. เรียก `GET /api/journal/article?url=<ลิงก์บทความ>`
  2. Server fetch หน้าบทความจริง (real browser UA, 12s timeout, block localhost)
  3. ผ่าน **Readability extractor** (`lib/readability.ts`) — เลือก `<article>` → `<main>` → `div.article-body/entry-content/…` → densest-div fallback
  4. แปลงเป็น Markdown: หัวข้อ, bold/italic, **bullet list**, blockquote, ลิงก์ inline
  5. เซฟไฟล์ `.md` ลง `journal/` ในลำดับ: **Full Article** → Abstract (RSS snippet) → AI Summary
- ถ้าเว็บมี paywall / timeout → ยังเซฟได้ แต่มี note ชี้ลิงก์ต้นทางให้

**Usage meter**
- โชว์ quota รายวันทั้งสองรุ่น (model หลัก + fallback) — sync กับ `/api/usage`

---

## โครงสร้างโฟลเดอร์

```
app/
  api/
    chat/route.ts             # streaming chat + tool calls
    ai-edit/route.ts          # Explain / Refactor / Write tests
    files/
      tree/                   # list workspace tree
      list/                   # flat listing
      read/                   # อ่าน text (jailed)
      write/                  # เขียน text (auto-save target)
      upload/                 # รับ binary → เก็บลง workspace
      raw/                    # ดาวน์โหลด binary กลับไป
      extract/                # server-side extract docx/pdf/xlsx/pptx
      clear/                  # ล้างทั้งโฟลเดอร์
    journal/
      feed/route.ts           # RSS + AI summaries, weekly cache
      article/route.ts        # fetch+extract บทความฉบับเต็ม (readability)
    models/route.ts           # OpenRouter catalog
    usage/route.ts            # AI quota ที่เหลือ

  workspace/page.tsx          # หน้า 1: Files + Editor + Chat
  journal/page.tsx            # หน้า 2: Weekly Journal Digest
  layout.tsx, globals.css, page.tsx

components/
  FileTree.tsx                # tree + CRUD + clear all
  Editor.tsx                  # Monaco + autosave + AI buttons + Word preview
  ChatPanel.tsx               # useChat() streaming + tool-result render
  JournalCard.tsx             # การ์ดบทความ + Save to Workspace
  ModelSelector.tsx           # ค้นหา/เลือก model
  UsageBar.tsx                # quota meter
  TopNav.tsx                  # Wishit! brand + nav

lib/
  fs-utils.ts                 # path-traversal guard (สำคัญ!)
  openrouter.ts               # OpenAI SDK ชี้ไป OpenRouter
  cache.ts                    # in-memory TTL
  feeds.ts                    # รายชื่อ RSS feeds
  types.ts                    # shared TypeScript types
  usage.ts                    # daily quota tracking
  readability.ts              # HTML → Markdown (ไม่มี dom/npm)
  extract-server.ts           # server-side docx/pptx/xlsx/pdf text extract
  docx-writer.ts              # custom OOXML writer (tables + charts)
  zip-writer.ts / zip.ts      # PKZIP ด้วย zlib.deflateRawSync
  pdf-client.ts               # PDF preview utilities

workspace/                     # sandbox — ทุก file API jail ไว้ที่นี่
  welcome.md
  src/hello.ts
  journal/                     # "Save to Workspace" ลงที่นี่
```

---

## ความปลอดภัย

**File sandbox**
- ทุก route ที่แตะ disk ผ่าน `lib/fs-utils.ts::safeResolve()`:
  - ผูกกับ `WORKSPACE_ROOT` (default `./workspace`)
  - ปฏิเสธ absolute path, `..`, null byte
  - ตรวจด้วย `path.relative(root, resolved)` — หลุด root → throw
- `/api/files/read` จำกัด ≤ 2MB, extension whitelist
- `/api/files/write` บันทึกเฉพาะใน sandbox

**Article fetch (`/api/journal/article`)**
- รับเฉพาะ `http(s)`
- block `localhost`, `127.0.0.1`, `.local`, `.internal`
- timeout 12 วินาที ด้วย `AbortSignal.timeout`
- ตรวจ `content-type` ว่าเป็น HTML/XML ก่อน parse

**AI quota**
- `lib/usage.ts` นับ request ต่อวันต่อ model — เต็มจะ auto-fallback หรือแจ้ง user
- Journal รีเซ็ต **สัปดาห์ละครั้ง** เพื่อประหยัด quota

---

## วิธี customize ที่ใช้บ่อย

**เพิ่ม RSS feed:** แก้ `lib/feeds.ts` เพิ่ม object `{ source, url, tags }` — ไม่ต้องแตะ frontend

**เปลี่ยน default model:** แก้ค่า initial ของ `useState` ใน `app/workspace/page.tsx` / `app/journal/page.tsx`

**เพิ่ม tool ให้ AI:** แก้ `app/api/chat/route.ts` ส่วน `tools: { … }` — tool result จะ stream กลับไปหา UI ให้ `ChatPanel.tsx` render

**ย้าย cache ไป Redis/Mongo:** implement ใน `lib/cache.ts` ตาม interface เดิม (`get(key)`, `set(key, val, ttl)`) — frontend ไม่ต้องแก้

---

## Roadmap

- history ของการแก้ไขไฟล์ (diff + undo cross-session)
- multi-user + auth (NextAuth) + per-user workspace
- export journal digest เป็น PDF / ส่งอีเมลอัตโนมัติ
- รองรับ image generation ใน `.docx` (ตอนนี้รองรับแค่ text + table + chart)
- ปักหมุด / แท็กบทความใน journal

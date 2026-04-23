import Link from "next/link";

export default function HomePage() {
  return (
    <div className="max-w-5xl mx-auto px-6 py-14">
      <div className="flex flex-col items-center text-center">
        <span className="inline-flex items-center gap-2 rounded-full bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700">
          <span className="w-1.5 h-1.5 rounded-full bg-brand-500" /> พร้อมใช้งาน
        </span>
        <h1 className="mt-4 text-4xl md:text-5xl font-bold tracking-tight text-ink-900">
          Wishit<span className="text-brand-600">!</span>
        </h1>
        <p className="mt-3 max-w-xl text-ink-500">
          เวิร์กสเปซ AI — จัดการไฟล์โน้ต คุยกับผู้ช่วย AI และติดตามงานวิจัยใหม่ในที่เดียว
        </p>
      </div>

      <div className="mt-10 grid md:grid-cols-2 gap-5">
        <FeatureCard
          href="/workspace"
          index="01"
          title="File Workspace"
          desc="เปิดไฟล์หรือโน้ตเพื่ออ่าน/แก้ไข พร้อมผู้ช่วย AI ช่วยสรุป อธิบาย และปรับปรุงเนื้อหา"
          cta="เปิด Workspace"
        />
        <FeatureCard
          href="/journal"
          index="02"
          title="Daily Journal Digest"
          desc="อัปเดตงานวิจัยใหม่จาก PubMed / NEJM / Lancet / BMJ พร้อมสรุป Clinical Takeaways"
          cta="เปิด Journal Digest"
        />
      </div>

      <section className="mt-10 rounded-2xl bg-white border border-paper-200 shadow-soft px-6 py-5 text-sm text-ink-500">
        <div className="flex items-center gap-2 mb-3">
          <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-brand-50 text-brand-600">
            <svg viewBox="0 0 20 20" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="10" cy="10" r="7.5" />
              <path d="M10 6v4l2.5 2.5" />
            </svg>
          </span>
          <h3 className="text-base font-semibold text-ink-900">วิธีใช้ระบบ</h3>
        </div>

        <ol className="space-y-3">
          <Step
            n={1}
            title="เปิด Workspace เพื่อเริ่มทำงานกับไฟล์"
            desc={
              <>
                ไปที่เมนู <b className="text-ink-900">Workspace</b> แล้วกดปุ่ม{" "}
                <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 text-brand-700 px-2 py-0.5 text-xs font-medium">
                  + เพิ่มไฟล์
                </span>{" "}
                เพื่ออัปโหลดไฟล์หรือเปิดโฟลเดอร์ที่ต้องการอ่าน/แก้ไข
              </>
            }
          />
          <Step
            n={2}
            title="อ่านและแก้ไขในโปรแกรมแก้ไข"
            desc={
              <>
                คลิกชื่อไฟล์ในแผงด้านซ้าย — เนื้อหาจะเปิดใน Monaco editor ทันที
                และบันทึกอัตโนมัติ (auto-save) หลังหยุดพิมพ์ประมาณครึ่งวินาที
              </>
            }
          />
          <Step
            n={3}
            title="ให้ AI ช่วยกับเนื้อหาที่เลือก"
            desc={
              <>
                ไฮไลต์ข้อความหรือโค้ด แล้วกดปุ่ม{" "}
                <span className="font-medium text-ink-900">🧠 Explain</span> ·{" "}
                <span className="font-medium text-ink-900">✨ Refactor</span> ·{" "}
                <span className="font-medium text-ink-900">🧪 Tests</span> มุมขวาบนของ editor
                AI จะส่งคำตอบไปที่ช่องแชทด้านขวาให้โดยอัตโนมัติ
              </>
            }
          />
          <Step
            n={4}
            title="พูดคุยกับผู้ช่วย AI"
            desc={
              <>
                พิมพ์คำถามในช่องแชทด้านขวาเพื่อคุยกับ AI เปลี่ยนโมเดลได้จากช่อง{" "}
                <span className="font-medium text-ink-900">AI Model</span> ด้านบนของช่องแชท
                (รองรับโมเดลกลุ่ม <code className="bg-paper-100 px-1.5 py-0.5 rounded">:free</code> ที่ใช้งานได้ฟรี)
              </>
            }
          />
          <Step
            n={5}
            title="ติดตามงานวิจัยใหม่ที่ Journal"
            desc={
              <>
                ไปที่เมนู <b className="text-ink-900">Journal</b> เพื่อดูงานวิจัยล่าสุดจาก PubMed / NEJM /
                Lancet / BMJ พร้อมสรุป Clinical Takeaways และกด{" "}
                <span className="font-medium text-ink-900">💾 Save to Workspace</span> เพื่อเก็บเป็นโน้ตต่อได้
              </>
            }
          />
        </ol>
      </section>
    </div>
  );
}

function Step({
  n,
  title,
  desc,
}: {
  n: number;
  title: string;
  desc: React.ReactNode;
}) {
  return (
    <li className="flex gap-3">
      <span className="shrink-0 inline-flex items-center justify-center w-7 h-7 rounded-full bg-brand-500 text-white text-xs font-semibold">
        {n}
      </span>
      <div>
        <div className="font-medium text-ink-900">{title}</div>
        <p className="text-ink-500 mt-0.5 leading-relaxed">{desc}</p>
      </div>
    </li>
  );
}

function FeatureCard({
  href,
  index,
  title,
  desc,
  cta,
}: {
  href: string;
  index: string;
  title: string;
  desc: string;
  cta: string;
}) {
  return (
    <Link
      href={href}
      className="group rounded-2xl border border-paper-200 bg-white p-6 shadow-soft hover:border-brand-400 hover:shadow-[0_4px_24px_rgba(63,161,107,0.12)] transition"
    >
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-mono tracking-widest text-brand-600">
          {index}
        </span>
        <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-paper-100 text-ink-500 group-hover:bg-brand-500 group-hover:text-white transition">
          <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M5 10h10M11 5l5 5-5 5" />
          </svg>
        </span>
      </div>
      <h2 className="mt-3 text-xl font-semibold text-ink-900">{title}</h2>
      <p className="mt-2 text-sm text-ink-500 leading-relaxed">{desc}</p>
      <div className="mt-6 text-sm font-medium text-brand-600 group-hover:text-brand-700">
        {cta} →
      </div>
    </Link>
  );
}

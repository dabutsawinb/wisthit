import "./globals.css";
import type { Metadata } from "next";
import { TopNav } from "@/components/TopNav";

export const metadata: Metadata = {
  title: "Wishit!",
  description:
    "Wishit! – เวิร์กสเปซ AI สำหรับแพทย์: จัดการไฟล์โน้ต พูดคุยกับ AI และติดตามงานวิจัยใหม่ๆ ในที่เดียว",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="th">
      <body className="min-h-screen flex flex-col bg-paper-100">
        <TopNav />
        <main className="flex-1 min-h-0">{children}</main>
      </body>
    </html>
  );
}

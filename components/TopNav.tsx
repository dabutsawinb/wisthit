"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";

const links = [
  { href: "/workspace", label: "Workspace" },
  { href: "/journal", label: "Journal" },
];

function WishitLogo() {
  return (
    <div className="flex items-center gap-2">
      <span
        aria-hidden
        className="relative inline-flex items-center justify-center w-7 h-7 rounded-lg bg-brand-500 text-white shadow-soft"
      >
        {/* simple plus / wellness mark */}
        <svg
          viewBox="0 0 20 20"
          className="w-4 h-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
        >
          <path d="M10 3v14M3 10h14" />
        </svg>
      </span>
      <span className="text-[17px] font-semibold tracking-tight text-ink-900">
        Wishit<span className="text-brand-600">!</span>
      </span>
    </div>
  );
}

export function TopNav() {
  const pathname = usePathname();
  return (
    <header className="h-14 shrink-0 flex items-center justify-between px-5 bg-white/80 backdrop-blur border-b border-paper-200">
      <div className="flex items-center gap-8">
        <Link href="/" className="outline-none focus-visible:ring-2 focus-visible:ring-brand-400 rounded-md">
          <WishitLogo />
        </Link>
        <nav className="flex items-center gap-1">
          {links.map((l) => {
            const active = pathname.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                className={clsx(
                  "px-3 py-1.5 rounded-full text-sm transition",
                  active
                    ? "bg-brand-50 text-brand-700"
                    : "text-ink-500 hover:text-ink-900 hover:bg-paper-100"
                )}
              >
                {l.label}
              </Link>
            );
          })}
        </nav>
      </div>
      <div className="hidden md:flex items-center gap-2 text-xs text-ink-400">
        <span className="inline-block w-1.5 h-1.5 rounded-full bg-brand-500"></span>
        Ready
      </div>
    </header>
  );
}

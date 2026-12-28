"use client";

import { MoonStar } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { formatNightRange } from "@/lib/format";
import { NAV_LINKS } from "@/lib/nav";
import { useNightStore } from "@/lib/store";
import { cn } from "@/lib/utils";

export function TopBar() {
  const pathname = usePathname();
  const night = useNightStore((state) => state.night);

  return (
    <header className="border-b bg-card">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <Link href="/" className="flex items-center gap-2 font-semibold">
          <MoonStar className="size-5" aria-hidden />
          Night Watch Console
        </Link>
        <nav aria-label="Main" className="flex flex-wrap gap-1">
          {NAV_LINKS.map(({ href, label }) => {
            const active =
              pathname === href || (href === "/queue" && pathname.startsWith("/case/"));
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground",
                  active && "bg-muted font-medium text-foreground",
                )}
              >
                {label}
              </Link>
            );
          })}
        </nav>
        {night && (
          <p className="ml-auto text-sm text-muted-foreground">
            {night.night} · {formatNightRange(night)}
          </p>
        )}
      </div>
    </header>
  );
}

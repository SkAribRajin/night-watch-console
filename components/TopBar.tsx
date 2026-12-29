"use client";

import { MoonStar } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { latestDecisions, useDecisionStore } from "@/lib/decisions";
import { useEvaluationStore } from "@/lib/evaluation";
import { formatNightRange } from "@/lib/format";
import { NAV_LINKS, SCORECARD_LINK } from "@/lib/nav";
import { useNightStore, type AiHealth } from "@/lib/store";
import { cn } from "@/lib/utils";

const HEALTH: Record<AiHealth, { style: string; label: string }> = {
  unknown: { style: "bg-neutral-300", label: "AI idle" },
  working: { style: "bg-green-500", label: "AI working" },
  slow: { style: "bg-amber-500", label: "AI slow" },
  unavailable: { style: "bg-red-500", label: "AI unavailable" },
};

export function TopBar() {
  const pathname = usePathname();
  const night = useNightStore((state) => state.night);
  const decisions = useDecisionStore((state) => state.decisions);
  const { isShown, setShown } = useEvaluationStore();
  const links = isShown ? [...NAV_LINKS, SCORECARD_LINK] : NAV_LINKS;
  const health = HEALTH[useNightStore((state) => state.aiHealth)];

  return (
    <header className="border-b bg-card">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <Link href="/" className="flex items-center gap-2 font-semibold">
          <MoonStar className="size-5" aria-hidden />
          Night Watch Console
        </Link>
        <nav aria-label="Main" className="flex flex-wrap gap-1">
          {links.map(({ href, label }) => {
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
          <p className="ml-auto flex flex-wrap items-center gap-x-4 text-sm text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span className={cn("size-2 rounded-full", health.style)} aria-hidden />
              {health.label}
            </span>
            <span>
              {latestDecisions(night, decisions).size} of {night.held.length} decided
            </span>
            <span>
              {night.night} · {formatNightRange(night)}
            </span>
          </p>
        )}
        <button
          type="button"
          role="switch"
          aria-checked={isShown}
          onClick={() => setShown(!isShown)}
          className={cn("flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground", !night && "ml-auto")}
        >
          <span className={cn("flex h-4 w-7 items-center rounded-full bg-neutral-400 p-0.5", isShown && "justify-end bg-blue-700")} aria-hidden>
            <span className="size-3 rounded-full bg-white" />
          </span>
          Show evaluation
        </button>
      </div>
    </header>
  );
}

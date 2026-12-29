"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { useDecisionStore } from "@/lib/decisions";

const SHOWN_MS = 6000;

/** Confirms the last decision for a few seconds, with a way back to it. */
export function DecisionNotice() {
  const notice = useDecisionStore((state) => state.notice);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => useDecisionStore.setState({ notice: null }), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 top-16 z-50 flex justify-center px-4">
      {notice && (
        <p className="pointer-events-auto flex items-center gap-2 rounded-lg bg-foreground px-4 py-2 text-sm text-background shadow-lg">
          <Check className="size-4" aria-hidden />
          {notice.caseId} {notice.text}
          <Link
            href={`/case/${encodeURIComponent(notice.caseId)}`}
            className="ml-2 underline underline-offset-4"
          >
            Go back to it
          </Link>
        </p>
      )}
    </div>
  );
}

import type { CaseStatus } from "@/lib/cases";
import type { Severity } from "@/lib/types";
import { cn } from "@/lib/utils";

const RED = "bg-red-100 text-red-800";
const AMBER = "bg-amber-100 text-amber-900";
const GREY = "bg-neutral-100 text-neutral-700";
const GREEN = "bg-green-100 text-green-800";

const SEVERITY_STYLE: Record<Severity, string> = { high: RED, medium: AMBER, low: GREY, good: GREEN };
const STATUS_STYLE: Record<CaseStatus, string> = {
  OPEN: GREY,
  FRAUD: RED,
  LEGIT: GREEN,
  NEED_MORE_INFO: AMBER,
};

const BADGE = "inline-block rounded px-1.5 py-0.5 text-xs font-medium whitespace-nowrap";

export function SeverityBadge({ severity }: { severity: Severity }) {
  return <span className={cn(BADGE, SEVERITY_STYLE[severity])}>{severity}</span>;
}

export function StatusBadge({ status }: { status: CaseStatus }) {
  return <span className={cn(BADGE, STATUS_STYLE[status])}>{status.replaceAll("_", " ")}</span>;
}

/** Marks an elderly customer whose memo looks like a scam in progress. */
export function CallFirstBadge() {
  return <span className={cn(BADGE, RED, "ml-2")}>Call first</span>;
}

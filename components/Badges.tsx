import type { CaseStatus } from "@/lib/cases";
import { formatCount } from "@/lib/format";
import type { MemoRisk, Severity, Verdict } from "@/lib/types";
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

const RISK_STYLE: Record<MemoRisk, string> = { high: RED, medium: AMBER, low: GREY, none: GREEN };

export function RiskBadge({ risk }: { risk: MemoRisk }) {
  return <span className={cn(BADGE, RISK_STYLE[risk])}>{risk === "none" ? "no" : risk} scam risk</span>;
}

export function VerdictBadge({ verdict, large }: { verdict: Verdict; large?: boolean }) {
  return (
    <span className={cn(BADGE, STATUS_STYLE[verdict], large && "px-2.5 py-1 text-base font-semibold")}>
      {verdict.replaceAll("_", " ")}
    </span>
  );
}

/** What the claim checker found in a brief. */
export function VerifiedBadge({ issues, long }: { issues: number; long?: boolean }) {
  if (issues > 0) {
    return <span className={cn(BADGE, AMBER)}>{formatCount(issues, "unsupported claim")}</span>;
  }
  return (
    <span className={cn(BADGE, GREEN)}>
      {long ? "Verified: every claim traced to the data" : "Verified"}
    </span>
  );
}

/** Marks an event that a live rule describes, but that was never stopped. */
export function NotHeldBadge() {
  return <span className={cn(BADGE, RED)}>not held</span>;
}

/** Marks an elderly customer whose memo looks like a scam in progress. */
export function CallFirstBadge() {
  return <span className={cn(BADGE, RED, "ml-2")}>Call first</span>;
}

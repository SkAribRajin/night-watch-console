import { NotHeldBadge, SeverityBadge } from "@/components/Badges";
import { Memo } from "@/components/Memo";
import { CaseLink } from "@/components/References";
import { eventRowId } from "@/components/SeqChip";
import type { Step } from "@/lib/cases";
import { describeEvent, memoOf } from "@/lib/describe";
import { formatCount, formatGap, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { eventName, readable } from "@/lib/words";

type Props = {
  steps: Step[];
  /** The customer the story is about. Events of others carry their customer's id. */
  customerId?: string;
  accountId?: string;
  missed: Set<number>;
  /** Cases by the seq they hold. */
  caseBySeq: Map<number, string>;
  /** Where a case number leads. */
  caseHref: (caseId: string) => string;
};

/** What happened, one box per event, joined by arrows that say how much time passed. */
export function StepGraph({ steps, customerId, accountId, missed, caseBySeq, caseHref }: Props) {
  return (
    <ol className="grid grid-cols-1 gap-y-12 sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] sm:gap-x-16 sm:gap-y-6 sm:pr-16">
      {steps.map((step, i) => (
        <li key={step.event.seq} className="relative">
          <StepBox
            step={step}
            isOther={customerId !== undefined && step.event.customer.id !== customerId}
            accountId={accountId}
            isMissed={missed.has(step.event.seq)}
            caseHref={caseHref}
            caseId={step.isHeld ? undefined : caseBySeq.get(step.event.seq)}
          />
          {i < steps.length - 1 && <Arrow gap={steps[i + 1].gap!} />}
        </li>
      ))}
    </ol>
  );
}

type BoxProps = {
  step: Step;
  isOther: boolean;
  accountId?: string;
  isMissed: boolean;
  caseId?: string;
  caseHref: (caseId: string) => string;
};

function StepBox({ step, isOther, accountId, isMissed, caseId, caseHref }: BoxProps) {
  const { event, isHeld, reasons } = step;
  const memo = memoOf(event);
  const warnings = reasons.filter(({ severity }) => severity === "high" || severity === "medium");
  const isHigh = warnings.some(({ severity }) => severity === "high");
  return (
    <div
      id={eventRowId(event.seq)}
      tabIndex={-1}
      className={cn(
        "h-full rounded-lg border bg-card p-3 text-sm outline-none",
        warnings.length > 0 && (isHigh ? "border-red-300 bg-red-50" : "border-amber-300 bg-amber-50"),
        isHeld && "border-2 border-red-600 bg-red-50",
      )}
    >
      <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        <span className="font-mono font-semibold text-foreground">#{event.seq}</span>
        <time dateTime={event.ts}>{formatTime(event.ts)}</time>
        {isHeld && <strong className="text-red-700">HELD</strong>}
      </p>
      <p className="mt-1 font-medium">{eventName(event.type)}</p>
      <p className="break-words">{describeEvent(event, accountId)}</p>
      {memo && <Memo text={memo} className="break-words text-muted-foreground" />}
      {isOther && <p className="mt-1 text-xs text-muted-foreground">By {event.customer.id}</p>}
      {(isMissed || caseId) && (
        <p className="mt-1 flex flex-wrap gap-2">
          {isMissed && <NotHeldBadge />}
          {caseId && <CaseLink caseId={caseId} href={caseHref(caseId)} />}
        </p>
      )}
      {isHeld
        ? warnings.length > 0 && (
            <p className="mt-2 text-xs font-medium text-red-800">
              {formatCount(warnings.length, "warning sign")}, listed under “Why it was flagged”
            </p>
          )
        : warnings.map(({ id, label, severity }) => (
            <p key={id} className="mt-2 text-xs">
              <SeverityBadge severity={severity} /> {readable(label)}
            </p>
          ))}
    </div>
  );
}

/** To the right on a wide screen, where a full row continues on the next; down on a phone. */
function Arrow({ gap }: { gap: number }) {
  return (
    <div className="absolute top-full left-1/2 flex h-12 -translate-x-1/2 items-center gap-2 text-neutral-600 sm:top-1/2 sm:left-full sm:h-auto sm:w-16 sm:translate-x-0 sm:-translate-y-1/2 sm:flex-col sm:gap-0">
      <span className="order-2 text-[0.7rem] whitespace-nowrap sm:order-none">
        <span className="sr-only">then, after </span>
        {formatGap(gap)}
      </span>
      <svg viewBox="0 0 48 10" className="w-10 rotate-90 sm:w-12 sm:rotate-0" aria-hidden>
        <path d="M0 5h40" stroke="currentColor" strokeWidth="1.5" />
        <path d="M39 0.5 48 5l-9 4.5z" fill="currentColor" />
      </svg>
    </div>
  );
}

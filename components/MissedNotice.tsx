import { LoaderCircle, TriangleAlert } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { SeqChip } from "@/components/SeqChip";
import type { MissedCheck } from "@/components/use-missed";
import { formatCount } from "@/lib/format";
import { MISSED_HREF } from "@/lib/nav";
import { ruleName } from "@/lib/words";

const LINK = "font-medium whitespace-nowrap underline underline-offset-4";

function Warning({ children }: { children: ReactNode }) {
  return (
    <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p>{children}</p>
    </div>
  );
}

/** Says when the list may still grow. Without it, silence would look like "nothing was missed". */
function CheckState({ check: { state, usable, rules } }: { check: MissedCheck }) {
  if (state === "complete") return null;
  return (
    <p role="status" className="mb-4 flex items-center gap-2 text-xs text-muted-foreground">
      {state === "working" && <LoaderCircle className="size-3.5 shrink-0 animate-spin" aria-hidden />}
      <span>
        {state === "working"
          ? "Still checking for payments that the live rules missed"
          : "The check for missed payments is incomplete"}
        : {usable} of {formatCount(rules.length, "rule")} checked.{" "}
        {state === "incomplete" && (
          <Link href={MISSED_HREF} className={LINK}>
            See why
          </Link>
        )}
      </span>
    </p>
  );
}

/** For the queue: payments that never became a case, so no row shows them. */
export function MissedInNight({ check }: { check: MissedCheck }) {
  const { missed } = check;
  return (
    <>
      {missed.length > 0 && (
        <Warning>
          <strong>{formatCount(missed.length, "payment")}</strong> matched a live rule but{" "}
          {missed.length === 1 ? "was" : "were"} not held, so {missed.length === 1 ? "it is" : "they are"}{" "}
          not in this queue.{" "}
          <Link href={MISSED_HREF} className={LINK}>
            See the missed {missed.length === 1 ? "payment" : "payments"}
          </Link>
        </Warning>
      )}
      <CheckState check={check} />
    </>
  );
}

/** For one case: the missed payments among its steps. */
export function MissedInCase({ check, seqs }: { check: MissedCheck; seqs: Set<number> }) {
  const here = check.missed.filter(({ event }) => seqs.has(event.seq));
  const texts = new Map(check.rules.map(({ id, text }) => [id, text]));
  const names = new Set(
    here.flatMap(({ ruleIds }) => ruleIds.map((id) => ruleName(texts.get(id) ?? null) ?? id)),
  );
  return (
    <>
      {here.length > 0 && (
        <Warning>
          <strong>{formatCount(here.length, "payment")}</strong> in this story matched a live rule but{" "}
          {here.length === 1 ? "was" : "were"} not held:{" "}
          {here.map(({ event }) => (
            <span key={event.seq}>
              <SeqChip seq={event.seq} />{" "}
            </span>
          ))}
          ({[...names].join("; ")}).{" "}
          <Link href={MISSED_HREF} className={LINK}>
            What this means
          </Link>
        </Warning>
      )}
      <CheckState check={check} />
    </>
  );
}

import { Memo } from "@/components/Memo";
import { eventRowId } from "@/components/SeqChip";
import { describeEvent, memoOf } from "@/lib/describe";
import { formatTime } from "@/lib/format";
import type { NightEvent } from "@/lib/types";
import { cn } from "@/lib/utils";

type Props = {
  events: NightEvent[];
  /** The account the case is about. */
  accountId?: string;
  heldSeq?: number;
  /** Name whose event each one is, for events of other customers. */
  showCustomer?: boolean;
};

export function Timeline({ events, accountId, heldSeq, showCustomer }: Props) {
  return (
    <ol className="space-y-1">
      {events.map((event) => {
        const memo = memoOf(event);
        const held = event.seq === heldSeq;
        return (
          <li
            key={event.seq}
            id={eventRowId(event.seq)}
            tabIndex={-1}
            aria-current={held || undefined}
            className={cn(
              "flex gap-3 rounded-md border border-transparent px-2 py-1.5 text-sm outline-none",
              held && "border-amber-400 bg-amber-50",
            )}
          >
            <span className="w-8 shrink-0 text-right font-mono text-muted-foreground">
              #{event.seq}
            </span>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">
                <time dateTime={event.ts}>{formatTime(event.ts)}</time> · {event.type}
                {showCustomer && ` · ${event.customer.id}`}
                {held && <strong className="ml-2 font-semibold text-amber-900">HELD</strong>}
              </p>
              <p className="break-words">{describeEvent(event, accountId)}</p>
              {memo && <Memo text={memo} className="break-words text-muted-foreground" />}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

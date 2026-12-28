import { splitByPhrases } from "@/lib/highlight";
import { cn } from "@/lib/utils";

type Props = { text: string; highlight?: string[]; className?: string };

/** Text exactly as the customer wrote it, in Bangla, Banglish or English. */
export function Memo({ text, highlight = [], className }: Props) {
  return (
    <span
      lang={/[\u0980-\u09FF]/.test(text) ? "bn" : undefined}
      className={cn("font-bengali", className)}
    >
      “
      {splitByPhrases(text, highlight).map(({ part, marked }, i) =>
        marked ? (
          <mark key={i} className="rounded bg-amber-200 px-0.5">
            {part}
          </mark>
        ) : (
          part
        ),
      )}
      ”
    </span>
  );
}

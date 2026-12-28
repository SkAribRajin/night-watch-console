import { cn } from "@/lib/utils";

/** Text exactly as the customer wrote it, in Bangla, Banglish or English. */
export function Memo({ text, className }: { text: string; className?: string }) {
  return (
    <span lang={/[\u0980-\u09FF]/.test(text) ? "bn" : undefined} className={cn("font-bengali", className)}>
      “{text}”
    </span>
  );
}

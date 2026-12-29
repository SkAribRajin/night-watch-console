import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

type Props = { title: string; open?: boolean; children: ReactNode };

/** Details that are one click away. Give it a new key to apply a changed `open`. */
export function Fold({ title, open = false, children }: Props) {
  return (
    <details open={open} className="group/fold text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-1 font-medium text-blue-800 hover:underline [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 shrink-0 transition-transform group-open/fold:rotate-90" aria-hidden />
        {title}
      </summary>
      <div className="mt-3 space-y-4">{children}</div>
    </details>
  );
}

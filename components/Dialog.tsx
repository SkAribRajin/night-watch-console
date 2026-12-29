"use client";

import { X } from "lucide-react";
import { useId, type ReactNode, type RefObject } from "react";
import { Button } from "@/components/ui/button";

type Props = {
  /** Open it with ref.current.showModal(). Escape, the cross and the backdrop close it. */
  ref: RefObject<HTMLDialogElement | null>;
  title: string;
  note?: string;
  children: ReactNode;
};

export function Dialog({ ref, title, note, children }: Props) {
  const titleId = useId();
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      // A click on the dialog element itself is a click on the backdrop around its content.
      onClick={(event) => event.target === event.currentTarget && event.currentTarget.close()}
      className="m-auto w-[min(56rem,92vw)] rounded-lg border bg-background p-0 text-foreground backdrop:bg-black/40"
    >
      <div className="flex max-h-[85vh] flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id={titleId} className="text-base font-semibold">
              {title}
            </h2>
            {note && <p className="text-sm text-muted-foreground">{note}</p>}
          </div>
          <Button variant="ghost" size="icon" aria-label="Close" onClick={() => ref.current?.close()}>
            <X aria-hidden />
          </Button>
        </div>
        <div className="space-y-3 overflow-auto">{children}</div>
      </div>
    </dialog>
  );
}

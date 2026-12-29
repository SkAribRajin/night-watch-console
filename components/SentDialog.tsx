"use client";

import { Lock, X } from "lucide-react";
import { useRef } from "react";
import { Button } from "@/components/ui/button";

type Props = { memo: string | null; input: unknown; review?: unknown };

/** The lock on a brief, with a button that opens exactly what the AI was given. */
export function SentDialog({ memo, input, review }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1">
        <Lock className="size-3.5" aria-hidden /> Masked before AI
      </span>
      <Button variant="outline" size="sm" onClick={() => dialog.current?.showModal()}>
        See what was sent
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby="sent-title"
        // A click on the dialog element itself is a click on the backdrop around its content.
        onClick={(event) => event.target === dialog.current && dialog.current.close()}
        className="m-auto w-[min(56rem,92vw)] rounded-lg border bg-background p-0 text-foreground backdrop:bg-black/40"
      >
        <div className="flex max-h-[85vh] flex-col gap-3 p-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 id="sent-title" className="text-base font-semibold">
                What was sent to the AI
              </h2>
              <p className="text-sm text-muted-foreground">
                Customer names, account numbers, cards and devices are replaced by tokens. Outside payee
                names are kept, because the name itself can be evidence.
              </p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close"
              onClick={() => dialog.current?.close()}
            >
              <X aria-hidden />
            </Button>
          </div>
          <div className="space-y-3 overflow-auto">
            {memo && <Sent title="To read the memo" data={{ memo }} />}
            <Sent title="To write the brief" data={input} />
            {review !== undefined && <Sent title="To correct the brief" data={{ review }} />}
          </div>
        </div>
      </dialog>
    </div>
  );
}

function Sent({ title, data }: { title: string; data: unknown }) {
  return (
    <section>
      <h3 className="mb-1 text-sm font-medium">{title}</h3>
      <pre className="rounded bg-muted p-3 font-mono text-xs break-words whitespace-pre-wrap">
        {JSON.stringify(data, null, 2)}
      </pre>
    </section>
  );
}

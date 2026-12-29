"use client";

import { Lock } from "lucide-react";
import { useRef } from "react";
import { Dialog } from "@/components/Dialog";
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
      <Dialog
        ref={dialog}
        title="What was sent to the AI"
        note="Customer names, account numbers, cards and devices are replaced by tokens. Outside payee names are kept, because the name itself can be evidence."
      >
        {memo && <Sent title="To read the memo" data={{ memo }} />}
        <Sent title="To write the brief" data={input} />
        {review !== undefined && <Sent title="To correct the brief" data={{ review }} />}
      </Dialog>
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

import type { ReactNode } from "react";

export function Card({
  id,
  title,
  note,
  children,
}: {
  /** For links to this card. */
  id?: string;
  title: ReactNode;
  note?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-4 rounded-lg border bg-card p-4">
      <h2 className="font-semibold">{title}</h2>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

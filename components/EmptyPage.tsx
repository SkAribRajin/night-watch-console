import type { ReactNode } from "react";

/** Placeholder for a page whose features arrive in a later phase. */
export function EmptyPage({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section>
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-2 text-muted-foreground">{children}</p>
    </section>
  );
}

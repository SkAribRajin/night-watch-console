import Link from "next/link";
import { networkHref } from "@/lib/nav";

/** An event number in a list. */
export function Seq({ children }: { children: number }) {
  return <span className="font-mono text-xs text-muted-foreground">#{children}</span>;
}

/** Opens a case, on the network page unless told otherwise. */
export function CaseLink({ caseId, href }: { caseId: string; href?: string }) {
  return (
    <Link
      href={href ?? networkHref({ caseId })}
      className="font-medium text-blue-700 underline-offset-4 hover:underline"
    >
      {caseId}
    </Link>
  );
}

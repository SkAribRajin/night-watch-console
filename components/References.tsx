import Link from "next/link";
import { networkHref } from "@/lib/nav";

/** An event number in a list. */
export function Seq({ children }: { children: number }) {
  return <span className="font-mono text-xs text-muted-foreground">#{children}</span>;
}

/** Opens a case on the network page. */
export function CaseLink({ caseId }: { caseId: string }) {
  return (
    <Link
      href={networkHref({ caseId })}
      className="font-medium text-blue-700 underline-offset-4 hover:underline"
    >
      {caseId}
    </Link>
  );
}

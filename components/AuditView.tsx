"use client";

import { Download, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef } from "react";
import { VerdictBadge } from "@/components/Badges";
import { Dialog } from "@/components/Dialog";
import { RequireNight } from "@/components/RequireNight";
import { Button } from "@/components/ui/button";
import { decisionsOf, outcomeOf, toCsv, useDecisionStore, type Outcome } from "@/lib/decisions";
import { formatCount, formatDateTime } from "@/lib/format";
import type { Night } from "@/lib/types";

const COLUMNS = ["Time", "Case", "Analyst", "AI verdict", "Human verdict", "Result", "Seconds", "Note"];
const OUTCOME: Record<Outcome, string> = {
  agreed: "Agreed",
  overridden: "Overridden",
  resolved: "Settled after more info",
  "no-ai": "No AI brief",
};

export function AuditView() {
  return <RequireNight>{(night) => <Audit night={night} />}</RequireNight>;
}

function Audit({ night }: { night: Night }) {
  const decisions = useDecisionStore((state) => state.decisions);
  const reset = useDecisionStore((state) => state.reset);
  const log = useMemo(() => decisionsOf(night, decisions), [night, decisions]);
  const dialog = useRef<HTMLDialogElement>(null);

  if (log.length === 0) {
    return <p className="text-muted-foreground">No decisions yet for night {night.night}.</p>;
  }
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm">
          <strong>{formatCount(log.length, "decision")}</strong>, newest first
        </p>
        <Button variant="outline" onClick={() => download(`decisions-${night.night}.csv`, toCsv(log))}>
          <Download aria-hidden /> Export CSV
        </Button>
        <Button variant="destructive" onClick={() => dialog.current?.showModal()}>
          <RotateCcw aria-hidden /> Reset decisions
        </Button>
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted text-muted-foreground">
            <tr>
              {COLUMNS.map((column) => (
                <th key={column} scope="col" className="px-3 py-2 font-medium whitespace-nowrap">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {log.toReversed().map((decision, i) => (
              <tr key={log.length - i} className="border-t align-top">
                <td className="px-3 py-2.5 whitespace-nowrap">
                  <time dateTime={decision.decidedAt}>{formatDateTime(decision.decidedAt)}</time>
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap">
                  <Link
                    href={`/case/${encodeURIComponent(decision.caseId)}`}
                    className="font-medium text-blue-700 underline-offset-4 hover:underline"
                  >
                    {decision.caseId}
                  </Link>
                </td>
                <td className="px-3 py-2.5">{decision.analyst}</td>
                <td className="px-3 py-2.5">
                  {decision.aiVerdict ? <VerdictBadge verdict={decision.aiVerdict} /> : "—"}
                </td>
                <td className="px-3 py-2.5">
                  <VerdictBadge verdict={decision.verdict} />
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap">{OUTCOME[outcomeOf(decision, log)]}</td>
                <td className="px-3 py-2.5 tabular-nums">{decision.secondsToDecide}</td>
                <td className="max-w-80 px-3 py-2.5 break-words">{decision.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Dialog
        ref={dialog}
        title={`Reset the decisions of night ${night.night}?`}
        note="Every case opens again and the log is emptied. This cannot be undone: export it first if you need it."
      >
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => dialog.current?.close()}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              dialog.current?.close();
              reset(night);
            }}
          >
            Reset {formatCount(log.length, "decision")}
          </Button>
        </div>
      </Dialog>
    </>
  );
}

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

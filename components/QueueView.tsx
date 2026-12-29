"use client";

import { LoaderCircle, RotateCw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, type MouseEvent } from "react";
import {
  CallFirstBadge,
  SeverityBadge,
  StatusBadge,
  VerdictBadge,
  VerifiedBadge,
} from "@/components/Badges";
import { RequireNight } from "@/components/RequireNight";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { currentAnswers } from "@/lib/ai/input";
import { rerunCases } from "@/lib/ai/prefetch";
import { buildQueue, type HoldingRule, type QueueRow } from "@/lib/cases";
import { correctionsFor, decisionStats, useDecisionStore, verdictsOf } from "@/lib/decisions";
import { formatCount, formatNumber, maskName } from "@/lib/format";
import {
  caseKey,
  hasFeedback,
  isOutdated,
  memoRisks,
  useNightStore,
  type CaseAiStatus,
} from "@/lib/store";
import type { Night, Verdict } from "@/lib/types";
import { verifyBrief } from "@/lib/verify";

/** How long a case takes by hand today (docs/problem.md). */
const BASELINE_SECONDS = 360;

const COLUMNS = ["Case", "Customer", "Amount (Taka)", "Type", "Held by", "Signals", "AI suggestion", "Status"];

export function QueueView() {
  return <RequireNight>{(night) => <Queue night={night} />}</RequireNight>;
}

function Queue({ night }: { night: Night }) {
  const ai = useNightStore((state) => state.ai);
  const aiStatus = useNightStore((state) => state.aiStatus);
  const decisions = useDecisionStore((state) => state.decisions);
  const rows = useMemo(
    () => buildQueue(night, verdictsOf(night, decisions), memoRisks(night, ai)),
    [night, ai, decisions],
  );
  const stats = useMemo(() => decisionStats(night, decisions), [night, decisions]);
  const suggestions = useMemo(
    () =>
      new Map(
        night.held.map(({ case_id }): [string, AiSuggestion | null] => {
          const { brief, input } = currentAnswers(night, case_id, ai[caseKey(night, case_id)]);
          if (!brief || !input) return [case_id, null];
          const { verdict, confidence } = brief.data;
          const issues = verifyBrief(brief.data, input).issues.length;
          const updated = hasFeedback(brief);
          const outdated = isOutdated(brief, correctionsFor(night, case_id, decisions));
          return [case_id, { verdict, confidence, issues, updated, outdated }];
        }),
      ),
    [night, ai, decisions],
  );
  const open = rows.filter(({ status }) => status === "OPEN");
  const toRerun = open
    .map(({ caseId }) => caseId)
    .filter((id) => suggestions.get(id)?.outdated && aiStatus[caseKey(night, id)] !== "working");

  if (rows.length === 0) {
    return <p className="text-muted-foreground">Night {night.night} has no held transactions.</p>;
  }
  return (
    <TooltipProvider delay={100}>
      <div className="mb-4 flex min-h-8 flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <p>
          <strong>{open.length}</strong> open · <strong>{stats.decided}</strong> decided
        </p>
        {stats.agreement !== null && (
          <p>
            Analysts agreed with the AI: <strong>{stats.agreement}%</strong>
          </p>
        )}
        {stats.averageSeconds !== null && (
          <p>
            Average <strong>{formatCount(stats.averageSeconds, "second")}</strong> per decision, against{" "}
            {BASELINE_SECONDS} by hand
          </p>
        )}
        {toRerun.length > 0 && (
          <Button variant="outline" onClick={() => void rerunCases(night, toRerun)}>
            <RotateCw aria-hidden /> Analyst feedback changed: re-run AI on{" "}
            {formatCount(toRerun.length, "open case")}
          </Button>
        )}
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted text-muted-foreground">
            <tr>
              {COLUMNS.map((column) => (
                <th
                  key={column}
                  scope="col"
                  className="px-3 py-2 font-medium whitespace-nowrap nth-3:text-right"
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Row
                key={row.caseId}
                row={row}
                suggestion={suggestions.get(row.caseId) ?? null}
                status={aiStatus[caseKey(night, row.caseId)]}
              />
            ))}
          </tbody>
        </table>
      </div>
    </TooltipProvider>
  );
}

type AiSuggestion = { verdict: Verdict; confidence: string; issues: number; updated: boolean; outdated: boolean };
type RowProps = {
  row: QueueRow;
  suggestion: AiSuggestion | null;
  status: CaseAiStatus | undefined;
};

function Row({ row, suggestion, status }: RowProps) {
  const router = useRouter();
  const href = `/case/${encodeURIComponent(row.caseId)}`;

  function openCase(event: MouseEvent) {
    // Links and rule buttons inside the row keep their own behaviour.
    if (!(event.target as Element).closest("a, button")) router.push(href);
  }

  return (
    <tr onClick={openCase} className="cursor-pointer border-t hover:bg-muted/50">
      <td className="px-3 py-2.5 font-medium whitespace-nowrap">
        <Link href={href} className="text-blue-700 underline-offset-4 hover:underline">
          {row.caseId}
        </Link>
        {row.callFirst && <CallFirstBadge />}
      </td>
      <td className="px-3 py-2.5">
        <HiddenName name={row.customerName} />
      </td>
      <td className="px-3 py-2.5 text-right tabular-nums">
        {row.amount === null ? "—" : formatNumber(row.amount)}
      </td>
      <td className="px-3 py-2.5 whitespace-nowrap">{row.type}</td>
      <td className="px-3 py-2.5">
        <div className="flex flex-wrap gap-1">
          {row.rules.map((rule) => (
            <RuleTag key={rule.id} rule={rule} />
          ))}
        </div>
      </td>
      <td className="px-3 py-2.5 whitespace-nowrap">
        {row.highSignals > 0 ? (
          <>
            {row.highSignals} <SeverityBadge severity="high" />
          </>
        ) : (
          <span className="text-muted-foreground">none high</span>
        )}
      </td>
      <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">
        <Suggestion suggestion={suggestion} status={status} />
      </td>
      <td className="px-3 py-2.5">
        <StatusBadge status={row.status} />
      </td>
    </tr>
  );
}

function Suggestion({ suggestion, status }: Omit<RowProps, "row">) {
  if (suggestion) {
    return (
      <>
        <VerdictBadge verdict={suggestion.verdict} /> {suggestion.confidence}{" "}
        <VerifiedBadge issues={suggestion.issues} />
        {status === "working" && (
          <LoaderCircle
            className="ml-1 inline size-4 animate-spin"
            role="status"
            aria-label="AI is reading again"
          />
        )}
        {suggestion.updated && <p className="text-xs text-blue-800">updated with analyst feedback</p>}
      </>
    );
  }
  if (status === "failed") return "AI unavailable";
  return <LoaderCircle className="size-4 animate-spin" role="status" aria-label="AI is reading" />;
}

/** A masked name that shows itself on hover, or on keyboard focus or tap. */
function HiddenName({ name }: { name: string }) {
  return (
    <button type="button" className="group cursor-default text-left whitespace-nowrap">
      <span className="group-hover:hidden group-focus:hidden">{maskName(name)}</span>
      <span className="hidden group-hover:inline group-focus:inline">{name}</span>
    </button>
  );
}

function RuleTag({ rule }: { rule: HoldingRule }) {
  return (
    <Tooltip>
      <TooltipTrigger className="cursor-help rounded border px-1.5 py-0.5 font-mono text-xs whitespace-nowrap">
        {rule.id}
      </TooltipTrigger>
      <TooltipContent>{rule.text ?? "This night's ruleset has no text for this rule."}</TooltipContent>
    </Tooltip>
  );
}

"use client";

import { Check, LoaderCircle, RotateCw, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, type ReactNode } from "react";
import { VerdictBadge } from "@/components/Badges";
import { Card } from "@/components/Card";
import { Dialog } from "@/components/Dialog";
import { RequireNight } from "@/components/RequireNight";
import { Button } from "@/components/ui/button";
import { rerunCases } from "@/lib/ai/prefetch";
import { BASELINE_SECONDS, decisionStats, nightId, useDecisionStore } from "@/lib/decisions";
import { costOf, useScore, type CaseScore, type Prices, type Score } from "@/lib/eval";
import { useEvaluationStore } from "@/lib/evaluation";
import { formatCount, formatDateTime, formatNumber } from "@/lib/format";
import { caseKey, useNightStore } from "@/lib/store";
import type { Night, Verdict } from "@/lib/types";
import { cn } from "@/lib/utils";
import { plainWords } from "@/lib/words";

type Props = { prices: Prices | null };

export function ScorecardView({ prices }: Props) {
  return (
    <RequireNight>
      {(night) => <ShownOnly>{() => <Scorecard night={night} prices={prices} />}</ShownOnly>}
    </RequireNight>
  );
}

/** Nothing of the answer key is on screen before someone asks for it. */
function ShownOnly({ children }: { children: () => ReactNode }) {
  const { isShown, setShown } = useEvaluationStore();
  if (isShown) return children();
  return (
    <>
      <p className="mb-4 max-w-prose text-muted-foreground">
        The scorecard compares the AI with the night’s answer key, so it gives the answers away. It is
        hidden until you switch the evaluation on.
      </p>
      <Button onClick={() => setShown(true)}>Show evaluation</Button>
    </>
  );
}

function Scorecard({ night, prices }: { night: Night } & Props) {
  const score = useScore(night);
  return (
    <div className="space-y-6">
      <RunBar night={night} score={score} />
      {!score.hasKey && (
        <p role="status" className="rounded-lg border bg-muted p-3 text-sm">
          <strong>No answer key in this file.</strong> Accuracy cannot be measured for night{" "}
          {night.night}; everything else below still can.
        </p>
      )}
      <Figures night={night} score={score} prices={prices} />
      {score.hasKey && (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_25rem]">
          <CaseTable cases={score.cases} />
          <MatrixCard matrix={score.matrix} />
        </div>
      )}
    </div>
  );
}

/* ---- What is being measured ---- */

function RunBar({ night, score }: { night: Night; score: Score }) {
  const aiStatus = useNightStore((state) => state.aiStatus);
  const startedAt = useEvaluationStore((state) => state.runs[nightId(night)]);
  const startRun = useEvaluationStore((state) => state.startRun);
  const dialog = useRef<HTMLDialogElement>(null);
  const all = night.held.map(({ case_id }) => case_id);
  const waiting = all.filter((id) => aiStatus[caseKey(night, id)] === "working").length;
  const without = score.cases.filter(({ ai }) => ai === null).map(({ caseId }) => caseId);

  if (all.length === 0) {
    return <p className="text-muted-foreground">Night {night.night} has no held transactions.</p>;
  }
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p role="status" className="mr-auto flex items-center gap-2">
          {waiting > 0 && <LoaderCircle className="size-4 shrink-0 animate-spin" aria-hidden />}
          <span>
            <strong>
              {score.briefs} of {formatCount(all.length, "case")}
            </strong>{" "}
            measured
            {startedAt ? `, in the run started ${formatDateTime(startedAt)}` : ", with the briefs now in use"}
            {waiting > 0 && `. ${waiting} still being written`}
          </span>
        </p>
        {waiting === 0 && without.length > 0 && without.length < all.length && (
          <Button variant="outline" onClick={() => void rerunCases(night, without)}>
            <RotateCw aria-hidden /> Try the missing {formatCount(without.length, "case")}
          </Button>
        )}
        <Button disabled={waiting > 0} onClick={() => dialog.current?.showModal()}>
          <RotateCw aria-hidden /> Re-run all briefs
        </Button>
      </div>
      {waiting === 0 && without.length > 0 && (
        <p className="rounded bg-amber-100 p-2 text-amber-900">
          <strong>Not counted:</strong> {without.join(", ")}. The AI gave no brief
          {startedAt && " in this run"}, so the figures below leave{" "}
          {without.length === 1 ? "it" : "them"} out.
          {score.tooOld > 0 && " Analysts still see the earlier brief, which is not counted either."}
        </p>
      )}
      {score.withFeedback > 0 && (
        <p className="rounded bg-amber-100 p-2 text-amber-900">
          {formatCount(score.withFeedback, "brief")} had help from analysts’ corrections, so this is not
          the AI alone. For a clean measurement, reset the decisions on the Audit page and re-run.
        </p>
      )}
      <Dialog
        ref={dialog}
        title={`Re-run all briefs of night ${night.night}?`}
        note={`This asks the AI again about ${formatCount(all.length, "case")} and uses at least as many requests.`}
      >
        <p className="text-sm">
          The scorecard starts again from zero and counts only the new answers, even if they are worse.
          Analysts keep the present briefs until the new ones arrive.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => dialog.current?.close()}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              dialog.current?.close();
              startRun(night);
              void rerunCases(night, all);
            }}
          >
            Re-run {formatCount(all.length, "brief")}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

/* ---- The figures ---- */

const percent = (part: number, whole: number) => `${Math.round((part * 100) / whole)}%`;
/** Small amounts need more digits: "$0.0043". */
const dollars = (amount: number) =>
  `$${amount >= 1 ? amount.toFixed(2) : Number(amount.toPrecision(2)).toString()}`;

function Figures({ night, score, prices }: { night: Night; score: Score } & Props) {
  const decisions = useDecisionStore((state) => state.decisions);
  const people = useMemo(() => decisionStats(night, decisions), [night, decisions]);
  const { compared, correct, familyCorrect, matrix, briefs, issues, average, models } = score;
  const cost = average && prices ? costOf(average, prices) : null;
  return (
    <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {score.hasKey && (
        <Figure name="Right verdicts" value={compared > 0 ? percent(correct, compared) : null}>
          {correct} of {formatCount(compared, "case")}. The kind of fraud was right in {familyCorrect}.
        </Figure>
      )}
      {score.hasKey && (
        <Figure name="Fraud called legit" value={compared > 0 ? String(matrix.FRAUD.LEGIT) : null}>
          The most costly mistake. The opposite, an honest customer called fraud:{" "}
          {matrix.LEGIT.FRAUD}.
        </Figure>
      )}
      <Figure name="Unsupported claims" value={briefs > 0 ? String(issues) : null}>
        Found by code in {formatCount(briefs, "brief")}, after the AI’s one chance to correct them.
      </Figure>
      <Figure name="Time per brief" value={average && `${(average.briefMs / 1000).toFixed(1)} s`}>
        {average && `${formatNumber(average.briefMs)} ms on average, without waiting for a free slot. `}
        Written by {models.map(([model, count]) => `${model} (${count})`).join(", ")}.
      </Figure>
      <Figure
        name="Cost per case"
        value={cost !== null ? dollars(cost) : average ? "No price set" : null}
      >
        {average &&
          `${formatNumber(average.inputTokens)} tokens in, ${formatNumber(average.outputTokens)} out, for the memo and the brief. `}
        {prices
          ? `Estimated at $${prices.input} and $${prices.output} per million tokens, whichever model answered.`
          : "Set AI_COST_INPUT_PER_1M and AI_COST_OUTPUT_PER_1M to see an estimate."}
      </Figure>
      <Figure
        name="Analysts agreed with the AI"
        value={people.agreement === null ? null : `${people.agreement}%`}
        empty="No decisions yet."
      >
        {formatCount(people.decided, "case")} decided
        {people.averageSeconds !== null &&
          `, ${formatCount(people.averageSeconds, "second")} per decision against ${BASELINE_SECONDS} by hand`}
        .
      </Figure>
    </dl>
  );
}

type FigureProps = { name: string; value: string | null; empty?: string; children: ReactNode };

function Figure({ name, value, empty = "Nothing measured yet.", children }: FigureProps) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <dt className="text-sm text-muted-foreground">{name}</dt>
      <dd>
        <p className="my-1 text-2xl font-semibold tabular-nums">{value ?? "—"}</p>
        <p className="text-xs text-muted-foreground">{value === null ? empty : children}</p>
      </dd>
    </div>
  );
}

/* ---- Case by case ---- */

const COLUMNS = ["Case", "AI said", "Answer key", "Verdict", "Kind of fraud", "Unsupported claims"];

function CaseTable({ cases }: { cases: CaseScore[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-left text-sm">
        <thead className="bg-muted text-muted-foreground">
          <tr>
            {COLUMNS.map((column) => (
              <th key={column} scope="col" className="px-3 py-2 font-medium">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cases.map(({ caseId, ai, truth, isMatch, isFamilyMatch, issues }) => (
            <tr key={caseId} className={cn("border-t align-top", isMatch === false && "bg-red-50")}>
              <td className="px-3 py-2.5 whitespace-nowrap">
                <Link
                  href={`/case/${encodeURIComponent(caseId)}`}
                  className="font-medium text-blue-700 underline-offset-4 hover:underline"
                >
                  {caseId}
                </Link>
              </td>
              <td className="px-3 py-2.5">{ai ? <Answer {...ai} /> : "No brief"}</td>
              <td className="px-3 py-2.5">
                {truth ? <Answer {...truth} /> : "Not in the key"}
                {truth && isMatch === false && <p className="mt-1 max-w-72 text-xs">{truth.why}</p>}
              </td>
              <td className="px-3 py-2.5">
                <Match value={isMatch} />
              </td>
              <td className="px-3 py-2.5">
                <Match value={isFamilyMatch} />
              </td>
              <td className="px-3 py-2.5 tabular-nums">{ai ? issues : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Answer({ verdict, family }: { verdict: Verdict; family: string }) {
  return (
    <>
      <VerdictBadge verdict={verdict} />
      {family !== "NONE" && (
        <span className="block text-xs text-muted-foreground">{plainWords(family)}</span>
      )}
    </>
  );
}

function Match({ value }: { value: boolean | null }) {
  if (value === null) return "—";
  const Icon = value ? Check : X;
  return (
    <span className={cn("inline-flex items-center gap-1", value ? "text-green-800" : "text-red-800")}>
      <Icon className="size-4" aria-hidden /> {value ? "Right" : "Wrong"}
    </span>
  );
}

const VERDICTS: Verdict[] = ["FRAUD", "LEGIT", "NEED_MORE_INFO"];

function MatrixCard({ matrix }: { matrix: Score["matrix"] }) {
  return (
    <Card title="Where the AI is right and wrong" note="Number of cases. Right answers are on the green diagonal.">
      <table className="w-full table-fixed text-center text-sm">
        <thead>
          <tr>
            <th scope="col" className="pb-2 text-left text-xs font-normal text-muted-foreground">
              Answer key ↓
              <br />
              AI →
            </th>
            {VERDICTS.map((verdict) => (
              <th key={verdict} scope="col" className="pb-2 text-xs font-medium">
                {plainWords(verdict)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {VERDICTS.map((row) => (
            <tr key={row}>
              <th scope="row" className="pr-2 text-left text-xs font-medium">
                {plainWords(row)}
              </th>
              {VERDICTS.map((column) => {
                const count = matrix[row][column];
                const style = row === column ? "bg-green-100 text-green-900" : "bg-red-100 text-red-900";
                return (
                  <td
                    key={column}
                    className={cn("border-4 border-card py-3 text-lg font-semibold tabular-nums", count ? style : "bg-muted font-normal text-muted-foreground")}
                  >
                    {count}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

"use client";

import { LoaderCircle, RotateCw } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { VerdictBadge, VerifiedBadge } from "@/components/Badges";
import { Card } from "@/components/Card";
import { Explain } from "@/components/Explain";
import { Fold } from "@/components/Fold";
import { SentDialog } from "@/components/SentDialog";
import { SeqChip } from "@/components/SeqChip";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { BriefInput } from "@/lib/ai/input";
import { formatCount } from "@/lib/format";
import type { Mask } from "@/lib/mask";
import { hasFeedback, isOutdated, type CaseAi, type CaseAiStatus } from "@/lib/store";
import type { Correction } from "@/lib/types";
import { knownSeqs, splitSentences, verifyBrief, type Issue } from "@/lib/verify";
import { FAMILY_MEANING, plainWords, readable } from "@/lib/words";

/** Shown at once; the rest is one click away. */
const TOP_REASONS = 3;

type Props = {
  /** Still masked, like the input it answers. */
  brief: CaseAi["brief"];
  input: BriefInput | null;
  memo: string | null;
  mask: Mask;
  status: CaseAiStatus | undefined;
  /** What a new brief would be written with. */
  corrections: Correction[];
  onRetry: () => void;
  onRerun: () => void;
};

export function BriefCard({ brief, input, memo, mask, status, corrections, onRetry, onRerun }: Props) {
  if (brief && input) {
    return (
      <BriefContent saved={brief} input={input} memo={memo} mask={mask}>
        <Feedback brief={brief} status={status} corrections={corrections} onRerun={onRerun} />
      </BriefContent>
    );
  }
  return (
    <Card title="AI suggestion">
      {status === "failed" ? (
        <div role="alert">
          <p className="mb-3 text-sm">AI unavailable: decide from the evidence</p>
          <Button variant="outline" onClick={onRetry}>
            <RotateCw aria-hidden /> Retry
          </Button>
        </div>
      ) : (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" aria-hidden />
          Reading the case. You can already decide from the evidence.
        </p>
      )}
    </Card>
  );
}

type ContentProps = {
  saved: NonNullable<CaseAi["brief"]>;
  input: BriefInput;
  memo: string | null;
  mask: Mask;
  children: ReactNode;
};

function BriefContent({ saved, input, memo, mask, children }: ContentProps) {
  const { data: brief, model, ms, review } = saved;
  const { issues } = useMemo(() => verifyBrief(brief, input), [brief, input]);
  const known = useMemo(() => knownSeqs(input), [input]);
  const checked = { issues, mask };

  /** Some claims of a list, each with the events that prove it. */
  const claims = (where: "reasons" | "counter_evidence", from: number, to?: number) => (
    <ul className="space-y-2">
      {brief[where].slice(from, to).map(({ text, seqs }, i) => (
        <li key={i}>
          <Checked text={text} where={`${where}.${from + i}`} {...checked} />{" "}
          <span className="inline-flex flex-wrap gap-1 align-middle">
            {[...new Set(seqs)].map((seq) => (
              <SeqChip key={seq} seq={seq} missing={!known.has(seq)} />
            ))}
          </span>
        </li>
      ))}
    </ul>
  );
  const { reasons, counter_evidence: against, unknowns, family } = brief;
  const folded = [
    reasons.length > TOP_REASONS && formatCount(reasons.length - TOP_REASONS, "more reason"),
    against.length > 0 && `${formatCount(against.length, "point")} against`,
    unknowns.length > 0 && formatCount(unknowns.length, "open question"),
    "how this was checked",
  ].filter(Boolean);
  // A problem must never be hidden behind a click.
  const hasHiddenIssue = issues.some(({ where }) =>
    /^(?:counter_evidence|unknowns)\.|^reasons\.(?:[3-9]|\d\d)/.test(where),
  );

  return (
    <Card title="AI suggestion">
      <div className="space-y-4 text-sm">
        <div className="grid gap-x-8 gap-y-4 lg:grid-cols-2">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <VerdictBadge verdict={brief.verdict} large />
              {family !== "NONE" && (
                <span className="font-medium">
                  <Explain meaning={FAMILY_MEANING[family]}>{plainWords(family)}</Explain>
                </span>
              )}
              <span className="text-muted-foreground">{brief.confidence} confidence</span>
            </div>
            <p className="text-base">
              <Checked text={brief.summary} where="summary" {...checked} />
            </p>
            <div>
              <VerifiedBadge issues={issues.length} long />
              {issues.length > 0 && (
                <ul className="mt-2 space-y-2 text-xs text-amber-950">
                  {issues.map(({ where, text, problem }) => (
                    <li key={`${where} ${text} ${problem}`} className="rounded bg-amber-50 p-2">
                      {text && (
                        <p>
                          <strong>The AI wrote:</strong> “{readable(mask.restore(text))}”
                        </p>
                      )}
                      <p>
                        <strong>Problem:</strong> {readable(mask.restore(problem))}.
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          <div className="space-y-4">
            {reasons.length > 0 && <Part title="Why">{claims("reasons", 0, TOP_REASONS)}</Part>}
            <Part title="What to do next">
              <p className="font-medium">
                <Checked text={brief.next_action} where="next_action" {...checked} />
              </p>
            </Part>
          </div>
        </div>
        {children}
        <Fold key={String(hasHiddenIssue)} title={`Show ${listOf(folded)}`} open={hasHiddenIssue}>
          {reasons.length > TOP_REASONS && (
            <Part title="More reasons">{claims("reasons", TOP_REASONS)}</Part>
          )}
          {against.length > 0 && (
            <Part title="Evidence against this">{claims("counter_evidence", 0)}</Part>
          )}
          {unknowns.length > 0 && (
            <Part title="Open questions">
              <ul className="list-disc space-y-1 pl-5">
                {unknowns.map((text, i) => (
                  <li key={i}>
                    <Checked text={text} where={`unknowns.${i}`} {...checked} />
                  </li>
                ))}
              </ul>
            </Part>
          )}
          <p className="text-xs text-muted-foreground">
            Written by {model} in {(ms / 1000).toFixed(1)} s
            {review && ", sent back once by the checker"}. Code checks the event numbers, ids and
            figures; the judgement is still yours.
          </p>
        </Fold>
        <SentDialog memo={memo} input={input} review={review} />
      </div>
    </Card>
  );
}

/** "1 point against, 2 open questions and how this was checked" */
const listOf = (parts: unknown[]) =>
  parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;

type FeedbackProps = {
  brief: NonNullable<CaseAi["brief"]>;
  status: CaseAiStatus | undefined;
  corrections: Correction[];
  onRerun: () => void;
};

/** Whether the brief knows tonight's analyst corrections, and a way to have it written again. */
function Feedback({ brief, status, corrections, onRerun }: FeedbackProps) {
  if (status === "working") {
    return (
      <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
        <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> Reading the case again…
      </p>
    );
  }
  return (
    <div className="space-y-2 text-xs">
      {hasFeedback(brief) && <p className="text-blue-800">Updated with analyst feedback</p>}
      {status === "failed" && <p>The AI is unavailable, so this is still the earlier brief.</p>}
      {isOutdated(brief, corrections) && (
        <div className="flex flex-wrap items-center gap-2">
          <span>Analyst feedback has changed since this was written.</span>
          <Button variant="outline" size="sm" onClick={onRerun}>
            <RotateCw aria-hidden /> Re-run AI
          </Button>
        </div>
      )}
    </div>
  );
}

type CheckedProps = { text: string; where: string; issues: Issue[]; mask: Mask };

/** A text with its unsupported sentences underlined, and the problem on hover or focus. */
function Checked({ text, where, issues, mask }: CheckedProps) {
  return splitSentences(text).map((sentence, i) => {
    const problems = issues
      .filter((issue) => issue.where === where && [sentence, text].includes(issue.text))
      .map(({ problem }) => mask.restore(problem));
    const shown = readable(mask.restore(sentence));
    return (
      <span key={i}>
        {i > 0 && " "}
        {problems.length === 0 ? (
          shown
        ) : (
          <Tooltip>
            <TooltipTrigger
              render={<span tabIndex={0} />}
              className="cursor-help underline decoration-amber-500 decoration-2 underline-offset-4"
            >
              {shown}
            </TooltipTrigger>
            <TooltipContent>{problems.join("; ")}</TooltipContent>
          </Tooltip>
        )}
      </span>
    );
  });
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="mb-1 text-xs font-medium text-muted-foreground">{title}</h3>
      {children}
    </div>
  );
}

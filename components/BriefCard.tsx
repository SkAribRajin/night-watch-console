"use client";

import { LoaderCircle, RotateCw } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { VerdictBadge, VerifiedBadge } from "@/components/Badges";
import { Card } from "@/components/Card";
import { SentDialog } from "@/components/SentDialog";
import { SeqChip } from "@/components/SeqChip";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { BriefInput } from "@/lib/ai/input";
import type { Mask } from "@/lib/mask";
import { hasFeedback, isOutdated, type CaseAi, type CaseAiStatus } from "@/lib/store";
import type { Correction } from "@/lib/types";
import { knownSeqs, splitSentences, verifyBrief, type Issue } from "@/lib/verify";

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
    <Card title="AI brief">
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

  const claims = (title: string, where: "reasons" | "counter_evidence") =>
    brief[where].length > 0 && (
      <Part title={title}>
        <ul className="space-y-2">
          {brief[where].map(({ text, seqs }, i) => (
            <li key={i}>
              <Checked text={text} where={`${where}.${i}`} {...checked} />{" "}
              <span className="inline-flex flex-wrap gap-1 align-middle">
                {[...new Set(seqs)].map((seq) => (
                  <SeqChip key={seq} seq={seq} missing={!known.has(seq)} />
                ))}
              </span>
            </li>
          ))}
        </ul>
      </Part>
    );

  return (
    <TooltipProvider delay={100}>
      <Card title="AI brief">
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <VerdictBadge verdict={brief.verdict} large />
            {brief.family !== "NONE" && <span>{brief.family.replaceAll("_", " ")}</span>}
            <span className="text-muted-foreground">{brief.confidence} confidence</span>
          </div>
          <div>
            <VerifiedBadge issues={issues.length} long />
            {issues.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-amber-900">
                {[...new Set(issues.map(({ problem }) => problem))].map((problem) => (
                  <li key={problem}>{mask.restore(problem)}</li>
                ))}
              </ul>
            )}
          </div>
          <p className="text-base">
            <Checked text={brief.summary} where="summary" {...checked} />
          </p>
          {claims("Reasons", "reasons")}
          {claims("Evidence against this", "counter_evidence")}
          {brief.unknowns.length > 0 && (
            <Part title="Unknown">
              <ul className="list-disc space-y-1 pl-5">
                {brief.unknowns.map((text, i) => (
                  <li key={i}>
                    <Checked text={text} where={`unknowns.${i}`} {...checked} />
                  </li>
                ))}
              </ul>
            </Part>
          )}
          <Part title="Next action">
            <p>
              <Checked text={brief.next_action} where="next_action" {...checked} />
            </p>
          </Part>
          {children}
          <SentDialog memo={memo} input={input} review={review} />
          <p className="text-xs text-muted-foreground">
            Written by {model} in {(ms / 1000).toFixed(1)} s
            {review && ", sent back once by the checker"}. Code checks the event numbers, ids and
            figures; the judgement is still yours.
          </p>
        </div>
      </Card>
    </TooltipProvider>
  );
}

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
    const shown = mask.restore(sentence);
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

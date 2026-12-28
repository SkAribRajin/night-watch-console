"use client";

import { LoaderCircle, RotateCw } from "lucide-react";
import type { ReactNode } from "react";
import { VerdictBadge } from "@/components/Badges";
import { Card } from "@/components/Card";
import { SeqChip } from "@/components/SeqChip";
import { Button } from "@/components/ui/button";
import type { CaseAiStatus, Saved } from "@/lib/store";
import type { Brief } from "@/lib/types";

type Props = {
  brief: Saved<Brief> | undefined;
  status: CaseAiStatus | undefined;
  onRetry: () => void;
};

export function BriefCard({ brief, status, onRetry }: Props) {
  if (brief) return <BriefContent brief={brief.data} model={brief.model} ms={brief.ms} />;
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

function BriefContent({ brief, model, ms }: { brief: Brief; model: string; ms: number }) {
  return (
    <Card title="AI brief">
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <VerdictBadge verdict={brief.verdict} large />
          {brief.family !== "NONE" && <span>{brief.family.replaceAll("_", " ")}</span>}
          <span className="text-muted-foreground">{brief.confidence} confidence</span>
        </div>
        <p className="text-base">{brief.summary}</p>
        <Claims title="Reasons" claims={brief.reasons} />
        <Claims title="Evidence against this" claims={brief.counter_evidence} />
        {brief.unknowns.length > 0 && (
          <Part title="Unknown">
            <ul className="list-disc space-y-1 pl-5">
              {brief.unknowns.map((unknown, i) => (
                <li key={i}>{unknown}</li>
              ))}
            </ul>
          </Part>
        )}
        <Part title="Next action">
          <p>{brief.next_action}</p>
        </Part>
        <p className="text-xs text-muted-foreground">
          Written by {model} in {(ms / 1000).toFixed(1)} s. AI can be wrong: check the events it cites.
        </p>
      </div>
    </Card>
  );
}

function Claims({ title, claims }: { title: string; claims: Brief["reasons"] }) {
  if (claims.length === 0) return null;
  return (
    <Part title={title}>
      <ul className="space-y-2">
        {claims.map(({ text, seqs }, i) => (
          <li key={i}>
            {text}{" "}
            <span className="inline-flex flex-wrap gap-1 align-middle">
              {[...new Set(seqs)].map((seq) => (
                <SeqChip key={seq} seq={seq} />
              ))}
            </span>
          </li>
        ))}
      </ul>
    </Part>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="mb-1 text-xs font-medium text-muted-foreground">{title}</h3>
      {children}
    </div>
  );
}

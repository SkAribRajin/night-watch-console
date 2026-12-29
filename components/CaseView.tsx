"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { SeverityBadge } from "@/components/Badges";
import { BriefCard } from "@/components/BriefCard";
import { Card } from "@/components/Card";
import { Explain } from "@/components/Explain";
import { Fold } from "@/components/Fold";
import { DecisionBar } from "@/components/DecisionBar";
import { MemoCard } from "@/components/MemoCard";
import { MissedInCase } from "@/components/MissedNotice";
import { RequireNight } from "@/components/RequireNight";
import { SeqChip } from "@/components/SeqChip";
import { StepGraph } from "@/components/StepGraph";
import { useMissed } from "@/components/use-missed";
import { currentAnswers } from "@/lib/ai/input";
import { rerunCases, retryCase } from "@/lib/ai/prefetch";
import { caseSteps, getCaseFile, type CaseFile } from "@/lib/cases";
import { correctionsFor, useDecisionStore } from "@/lib/decisions";
import { memoOf } from "@/lib/describe";
import { networkHref } from "@/lib/nav";
import { formatCount, formatTaka } from "@/lib/format";
import { chainOf, findChains, getGraph } from "@/lib/graph";
import { getMask } from "@/lib/mask";
import { caseKey, useNightStore } from "@/lib/store";
import type { Night } from "@/lib/types";
import { eventName, plainWords, readable, ruleName, SIGNAL_MEANING } from "@/lib/words";

export function CaseView({ caseId }: { caseId: string }) {
  return (
    <>
      <p className="mb-4 flex justify-between text-sm text-muted-foreground">
        <Link href="/queue" className="inline-flex items-center gap-1 hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden /> Queue
        </Link>
        <Link
          href={networkHref({ caseId })}
          className="inline-flex items-center gap-1 hover:text-foreground"
        >
          See it in the network <ArrowRight className="size-4" aria-hidden />
        </Link>
      </p>
      <RequireNight>{(night) => <Case night={night} caseId={caseId} />}</RequireNight>
    </>
  );
}

function Case({ night, caseId }: { night: Night; caseId: string }) {
  const file = useMemo(() => getCaseFile(night, caseId), [night, caseId]);
  if (!file) {
    return (
      <p className="text-muted-foreground">
        Night {night.night} has no case called {caseId}.
      </p>
    );
  }
  return <Story night={night} file={file} />;
}

/** The suggestion first, then what happened and why it was flagged. The rest is one click away. */
function Story({ night, file }: { night: Night; file: CaseFile }) {
  const { event, held, customer } = file;
  const caseId = held.case_id;
  const key = caseKey(night, caseId);
  const ai = useNightStore((state) => state.ai[key]);
  const status = useNightStore((state) => state.aiStatus[key]);
  const answers = useMemo(() => currentAnswers(night, caseId, ai), [night, caseId, ai]);
  const decisions = useDecisionStore((state) => state.decisions);
  const corrections = useMemo(
    () => correctionsFor(night, caseId, decisions),
    [night, caseId, decisions],
  );
  const mask = getMask(night);
  const reading = useMemo(() => mask.restore(answers.memo?.data), [mask, answers.memo]);
  const chain = useMemo(() => chainOf(findChains(getGraph(night)), held.seq), [night, held.seq]);
  const steps = useMemo(
    () => caseSteps(night, file, chain?.edges.map(({ seq }) => seq)),
    [night, file, chain],
  );
  const caseBySeq = useMemo(
    () => new Map(night.held.map(({ seq, case_id }) => [seq, case_id])),
    [night],
  );
  const stepSeqs = useMemo(() => new Set(steps.map(({ event: { seq } }) => seq)), [steps]);
  const check = useMissed(night);
  const memo = memoOf(event);

  return (
    <div className="pb-40">
      <header className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{caseId}</h1>
        <p className="text-lg">
          {eventName(event.type)}
          {"amount" in event && ` of ${formatTaka(event.amount)}`}
        </p>
        <p className="text-muted-foreground">
          {customer.name ?? customer.id} · {plainWords(customer.segment)}, {customer.age_band} · from{" "}
          {customer.home_geo}
        </p>
      </header>
      <MissedInCase check={check} seqs={stepSeqs} />

      <div className="space-y-6">
        <BriefCard
          brief={answers.brief}
          input={answers.input}
          memo={answers.text}
          mask={mask}
          status={status}
          corrections={corrections}
          onRetry={() => void retryCase(night, caseId)}
          onRerun={() => void rerunCases(night, [caseId])}
        />
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_23rem]">
          <div className="space-y-6">
            <Card title="What happened, step by step" note="Read from left to right, row by row.">
              <StepGraph
                steps={steps}
                customerId={event.customer.id}
                accountId={"account_id" in event ? event.account_id : customer.account_id}
                missed={check.seqs}
                caseBySeq={caseBySeq}
                caseHref={(id) => `/case/${encodeURIComponent(id)}`}
              />
            </Card>
            <CustomerCard customer={customer} />
          </div>
          <div className="space-y-6">
            <SignalCard signals={file.signals} title="Why it was flagged" />
            {memo && (
              <MemoCard
                memo={memo}
                reading={reading}
                failed={status === "failed" || answers.brief !== undefined}
              />
            )}
            {(file.linked.length > 0 || chain) && (
              <LinkedCard linked={file.linked} chainId={chain?.id} />
            )}
            <RulesCard rules={file.rules} />
          </div>
        </div>
      </div>
      <DecisionBar
        key={caseId}
        night={night}
        caseId={caseId}
        brief={answers.brief?.data ?? null}
        input={answers.input}
        aiFailed={status === "failed"}
      />
    </div>
  );
}

function CustomerCard({ customer }: { customer: CaseFile["customer"] }) {
  const facts = [
    ["Customer number", customer.id],
    ["Account age", formatCount(customer.account_age_days, "day")],
    ["Last active", `${formatCount(customer.last_active_days, "day")} before tonight`],
    ["Usually spends per month", formatTaka(customer.avg_monthly_out)],
  ];
  return (
    <Card title="About the customer">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

type SignalCardProps = { signals: CaseFile["signals"]; title: string };

/** Warnings and good signs at once; minor facts one click away. */
export function SignalCard({ signals, title }: SignalCardProps) {
  const minor = signals.filter(({ severity }) => severity === "low");
  const main = signals.filter(({ severity }) => severity !== "low");
  return (
    <Card title={title} note="Facts computed from the data. Click a number to see that step.">
      <div className="space-y-4">
        {main.length > 0 ? (
          <SignalList signals={main} />
        ) : (
          <p className="text-sm">No strong warning sign in the data.</p>
        )}
        {minor.length > 0 && (
          <Fold title={`Show ${formatCount(minor.length, "minor fact")}`}>
            <SignalList signals={minor} />
          </Fold>
        )}
      </div>
    </Card>
  );
}

function SignalList({ signals }: { signals: CaseFile["signals"] }) {
  return (
    <ul className="space-y-3 text-sm">
      {signals.map(({ id, label, severity, evidence_seqs }) => (
        <li key={id} className="grid grid-cols-[4.5rem_1fr] gap-x-2 gap-y-1">
          <div>
            <SeverityBadge severity={severity} />
          </div>
          <div>
            <p>
              <Explain meaning={SIGNAL_MEANING[id]}>{readable(label)}</Explain>
            </p>
            <div className="mt-1 flex flex-wrap gap-1">
              {evidence_seqs.map((seq) => (
                <SeqChip key={seq} seq={seq} />
              ))}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function LinkedCard({ linked, chainId }: { linked: CaseFile["linked"]; chainId?: string }) {
  const style = "font-medium text-blue-700 underline-offset-4 hover:underline";
  return (
    <Card title="Linked to">
      <ul className="space-y-1 text-sm">
        {linked.map(({ caseId, reasons }) => (
          <li key={caseId}>
            <Link href={`/case/${encodeURIComponent(caseId)}`} className={style}>
              {caseId}
            </Link>{" "}
            · {reasons.join(", ")}
          </li>
        ))}
        {chainId !== undefined && (
          <li>
            <Link href={networkHref({ chainId })} className={style}>
              Mule chain
            </Link>{" "}
            · This payment is one step of it
          </li>
        )}
      </ul>
    </Card>
  );
}

/** The rules by name; their full text is one click away. */
export function RulesCard({ rules }: { rules: CaseFile["rules"] }) {
  return (
    <Card title="Rules that held it">
      {rules.length === 0 && <p className="text-sm text-muted-foreground">No rule is recorded.</p>}
      <ul className="space-y-3">
        {rules.map(({ id, text }) => (
          <li key={id}>
            <Fold title={ruleName(text) ?? id}>
              <p>
                <span className="font-mono text-xs text-muted-foreground">{id}</span>{" "}
                {text ?? "This night's ruleset has no text for this rule."}
              </p>
            </Fold>
          </li>
        ))}
      </ul>
    </Card>
  );
}

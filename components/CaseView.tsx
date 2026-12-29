"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { SeverityBadge } from "@/components/Badges";
import { BriefCard } from "@/components/BriefCard";
import { Card } from "@/components/Card";
import { DecisionBar } from "@/components/DecisionBar";
import { MemoCard } from "@/components/MemoCard";
import { RequireNight } from "@/components/RequireNight";
import { SeqChip } from "@/components/SeqChip";
import { Timeline } from "@/components/Timeline";
import { currentAnswers } from "@/lib/ai/input";
import { rerunCases, retryCase } from "@/lib/ai/prefetch";
import { getCaseFile, type CaseFile } from "@/lib/cases";
import { correctionsFor, useDecisionStore } from "@/lib/decisions";
import { memoOf } from "@/lib/describe";
import { networkHref } from "@/lib/nav";
import { formatCount, formatTaka } from "@/lib/format";
import { getMask } from "@/lib/mask";
import { caseKey, useNightStore } from "@/lib/store";
import type { Night } from "@/lib/types";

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
  if (!file) {
    return (
      <p className="text-muted-foreground">
        Night {night.night} has no case called {caseId}.
      </p>
    );
  }

  const { event, related, timeline, held } = file;
  const accountId = "account_id" in event ? event.account_id : file.customer.account_id;
  return (
    <div className="pb-40">
      <header className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">{caseId}</h1>
        <p className="text-lg">
          {event.type}
          {"amount" in event && ` · ${formatTaka(event.amount)}`}
        </p>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="space-y-6">
          <CustomerCard customer={file.customer} />
          <Card title="Timeline">
            <Timeline events={timeline} accountId={accountId} heldSeq={held.seq} />
          </Card>
          {related.length > 0 && (
            <Card title="Related events" note="Cited by the signals, but outside this timeline.">
              <Timeline events={related} accountId={accountId} showCustomer />
            </Card>
          )}
        </div>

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

        <div className="space-y-6">
          <SignalCard signals={file.signals} />
          <MemoCard
            memo={memoOf(event)}
            reading={reading}
            failed={status === "failed" || answers.brief !== undefined}
          />
          <LinkedCard linked={file.linked} />
          <RulesCard rules={file.rules} />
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
    ["Segment", customer.segment],
    ["Age band", customer.age_band],
    ["Home city", customer.home_geo],
    ["Account age", formatCount(customer.account_age_days, "day")],
    ["Last active", `${formatCount(customer.last_active_days, "day")} before tonight`],
    ["Monthly average out", formatTaka(customer.avg_monthly_out)],
  ];
  return (
    <Card title={customer.name ?? "Name unknown"} note={customer.id}>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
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

type SignalCardProps = { signals: CaseFile["signals"]; title?: string; note?: string };

export function SignalCard({ signals, title = "Signals", note }: SignalCardProps) {
  return (
    <Card title={title} note={note}>
      <ul className="space-y-3 text-sm">
        {signals.map(({ id, label, severity, evidence_seqs }) => (
          <li key={id} className="grid grid-cols-[4.5rem_1fr] gap-x-2 gap-y-1">
            <div>
              <SeverityBadge severity={severity} />
            </div>
            <div>
              <p>{label}</p>
              <div className="mt-1 flex flex-wrap gap-1">
                {evidence_seqs.map((seq) => (
                  <SeqChip key={seq} seq={seq} />
                ))}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function LinkedCard({ linked }: { linked: CaseFile["linked"] }) {
  return (
    <Card title="Linked cases">
      {linked.length === 0 && <p className="text-sm text-muted-foreground">None found tonight.</p>}
      <ul className="space-y-1 text-sm">
        {linked.map(({ caseId, reasons }) => (
          <li key={caseId}>
            <Link
              href={`/case/${encodeURIComponent(caseId)}`}
              className="font-medium text-blue-700 underline-offset-4 hover:underline"
            >
              {caseId}
            </Link>{" "}
            · {reasons.join(", ")}
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function RulesCard({ rules }: { rules: CaseFile["rules"] }) {
  return (
    <Card title="Why it was held">
      {rules.length === 0 && <p className="text-sm text-muted-foreground">No rule is recorded.</p>}
      <ul className="space-y-3 text-sm">
        {rules.map(({ id, text }) => (
          <li key={id}>
            <p className="font-mono text-xs text-muted-foreground">{id}</p>
            <p>{text ?? "This night's ruleset has no text for this rule."}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}

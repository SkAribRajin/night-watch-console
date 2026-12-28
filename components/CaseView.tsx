"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useMemo, type ReactNode } from "react";
import { SeverityBadge } from "@/components/Badges";
import { Memo } from "@/components/Memo";
import { RequireNight } from "@/components/RequireNight";
import { SeqChip } from "@/components/SeqChip";
import { Timeline } from "@/components/Timeline";
import { getCaseFile, type CaseFile } from "@/lib/cases";
import { memoOf } from "@/lib/describe";
import { formatCount, formatTaka } from "@/lib/format";
import type { Night } from "@/lib/types";

export function CaseView({ caseId }: { caseId: string }) {
  return (
    <>
      <Link
        href="/queue"
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden /> Queue
      </Link>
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

  const { event, related, timeline, held } = file;
  const accountId = "account_id" in event ? event.account_id : file.customer.account_id;
  return (
    <>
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

        <Card title="AI brief">
          <p className="text-sm text-muted-foreground">
            No AI brief yet. Decide from the evidence: the timeline and signals are complete.
          </p>
        </Card>

        <div className="space-y-6">
          <SignalCard signals={file.signals} />
          <MemoCard memo={memoOf(event)} />
          <LinkedCard linked={file.linked} />
          <RulesCard rules={file.rules} />
        </div>
      </div>
    </>
  );
}

function Card({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border bg-card p-4">
      <h2 className="font-semibold">{title}</h2>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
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

function SignalCard({ signals }: { signals: CaseFile["signals"] }) {
  return (
    <Card title="Signals">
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

function MemoCard({ memo }: { memo: string | null }) {
  return (
    <Card title="Memo">
      {memo ? (
        <>
          <p className="text-lg break-words">
            <Memo text={memo} />
          </p>
          <p className="mt-2 text-sm text-muted-foreground">English meaning: not available yet.</p>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">This transaction has no memo.</p>
      )}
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

function RulesCard({ rules }: { rules: CaseFile["rules"] }) {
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

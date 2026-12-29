"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, type ReactNode } from "react";
import { RiskBadge, SeverityBadge } from "@/components/Badges";
import { Card } from "@/components/Card";
import { RulesCard, SignalCard } from "@/components/CaseView";
import { ChainCard, chainPath } from "@/components/ChainCard";
import { FlowGraphView } from "@/components/FlowGraph";
import { MemoCard } from "@/components/MemoCard";
import { MissedCard } from "@/components/MissedCard";
import { CaseLink, Seq } from "@/components/References";
import { RequireNight } from "@/components/RequireNight";
import { StepGraph } from "@/components/StepGraph";
import { buttonVariants } from "@/components/ui/button";
import { currentAnswers } from "@/lib/ai/input";
import { ruleStates, type RuleState } from "@/lib/ai/network";
import { caseSteps, getCaseFile, toSteps, type CaseFile } from "@/lib/cases";
import { memoOf } from "@/lib/describe";
import { formatCount, formatTaka } from "@/lib/format";
import {
  caseGraph, chainGraph, chainOf, countPayers, findChains, findSharedPayees, getGraph,
  type Chain, type FlowGraph, type SharedPayee,
} from "@/lib/graph";
import { getMask } from "@/lib/mask";
import { networkHref } from "@/lib/nav";
import { findMissed, type Missed } from "@/lib/rules";
import { caseKey, memoRisks, useNightStore } from "@/lib/store";
import type { Night } from "@/lib/types";
import { cn } from "@/lib/utils";

export function NetworkView() {
  return <RequireNight>{(night) => <Network night={night} />}</RequireNight>;
}

/** Everything code found in the night, whichever part of it is on screen. */
type Findings = {
  night: Night;
  graph: FlowGraph;
  chains: Chain[];
  shared: SharedPayee[];
  payers: Map<string, number>;
  rules: RuleState[];
  missed: Missed[];
  missedSeqs: Set<number>;
  caseBySeq: Map<number, string>;
};

function useFindings(night: Night): Findings {
  const savedRules = useNightStore((state) => state.rules);
  const facts = useMemo(() => {
    const graph = getGraph(night);
    const shared = findSharedPayees(night);
    return {
      night,
      graph,
      chains: findChains(graph),
      shared,
      payers: new Map(shared.map(({ accountId, payments }) => [accountId, countPayers(payments)])),
      caseBySeq: new Map(night.held.map(({ seq, case_id }) => [seq, case_id])),
    };
  }, [night]);
  return useMemo(() => {
    const rules = ruleStates(night, savedRules);
    const ready = rules.flatMap(({ id, state, compiled }) =>
      state === "ready" && compiled ? [[id, compiled] as const] : [],
    );
    const missed = findMissed(night, new Map(ready));
    return { ...facts, rules, missed, missedSeqs: new Set(missed.map(({ event }) => event.seq)) };
  }, [night, savedRules, facts]);
}

function Network({ night }: { night: Night }) {
  const findings = useFindings(night);
  const params = useSearchParams();
  const caseId = params.get("case");
  const file = useMemo(
    () => (caseId === null ? null : getCaseFile(night, caseId)),
    [night, caseId],
  );
  const chain = findings.chains.find(({ id }) => id === params.get("chain"));

  return (
    <div className="space-y-6">
      <CasePicker night={night} current={file?.held.case_id} />
      {caseId !== null && !file && (
        <p role="alert" className="text-sm">
          Night {night.night} has no case called {caseId}.
        </p>
      )}
      {file ? (
        <CaseStory key={file.held.case_id} file={file} findings={findings} />
      ) : chain ? (
        <ChainStoryView key={chain.id} chain={chain} findings={findings} />
      ) : (
        <WholeNight findings={findings} />
      )}
    </div>
  );
}

function CasePicker({ night, current }: { night: Night; current?: string }) {
  const files = useMemo(
    () => night.held.flatMap(({ case_id }) => getCaseFile(night, case_id) ?? []),
    [night],
  );
  const ai = useNightStore((state) => state.ai);
  const risks = memoRisks(night, ai);
  return (
    <nav aria-label="Flagged cases">
      <h2 className="mb-2 text-sm text-muted-foreground">
        {current ? "Flagged cases" : "Click a flagged case to see what happened, step by step"}
      </h2>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {files.map(({ held, event, signals }) => {
          const [worst] = signals;
          // Without a high signal, a memo that reads like a scam is the better headline.
          const isMemo = worst?.severity !== "high" && risks[held.case_id] === "high";
          const isCurrent = held.case_id === current;
          return (
            <li key={held.case_id}>
              <Link
                href={networkHref({ caseId: held.case_id })}
                aria-current={isCurrent ? "true" : undefined}
                className={cn(
                  "block h-full rounded-lg border bg-card px-3 py-2 text-sm hover:border-blue-600",
                  isCurrent && "border-blue-700 ring-2 ring-blue-700/30",
                )}
              >
                <span className="font-semibold">{held.case_id}</span>{" "}
                {"amount" in event && formatTaka(event.amount)}
                {!current && worst && (
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {isMemo ? (
                      <>
                        <RiskBadge risk="high" /> in the memo
                      </>
                    ) : (
                      <>
                        <SeverityBadge severity={worst.severity} /> {worst.label}
                      </>
                    )}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/* ---- The whole night ---- */

function WholeNight({ findings }: { findings: Findings }) {
  const { night, graph, chains, shared, payers, rules, missed, missedSeqs } = findings;
  const router = useRouter();
  const open = useCallback(
    (show: { caseId?: string; chainId?: string }) => router.push(networkHref(show)),
    [router],
  );
  return (
    <>
      <section>
        <h2 className="mb-2 font-semibold">All money of the night</h2>
        {graph.edges.length > 0 ? (
          <FlowGraphView
            graph={graph}
            chains={chains}
            missed={missedSeqs}
            payers={payers}
            onOpen={open}
          />
        ) : (
          <p className="text-sm text-muted-foreground">No money moved between accounts tonight.</p>
        )}
      </section>
      <div className="grid items-start gap-6 lg:grid-cols-3">
        <ChainsCard graph={graph} chains={chains} />
        <MissedCard night={night} rules={rules} missed={missed} chains={chains} />
        <SharedPayeesCard shared={shared} />
      </div>
    </>
  );
}

function ChainsCard({ graph, chains }: { graph: FlowGraph; chains: Chain[] }) {
  return (
    <Card title="Mule chains" note="Money that passed through two or more accounts in a row.">
      {chains.length === 0 && <p className="text-sm text-muted-foreground">None found tonight.</p>}
      <ul className="space-y-4 text-sm">
        {chains.map((chain) => (
          <li key={chain.id}>
            <p className="font-medium">{chainPath(graph, chain)}</p>
            <p className="mb-2">
              {formatTaka(chain.moneyIn)} in, {formatTaka(chain.moneyOut)} out, in{" "}
              {formatCount(chain.minutes, "minute")}
            </p>
            <Link
              href={networkHref({ chainId: chain.id })}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              See the chain step by step
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function SharedPayeesCard({ shared }: { shared: SharedPayee[] }) {
  return (
    <Card title="Shared payees" note="Accounts that two or more customers paid tonight.">
      {shared.length === 0 && <p className="text-sm text-muted-foreground">None found tonight.</p>}
      <ul className="space-y-3 text-sm">
        {shared.map(({ accountId, payments }) => (
          <li key={accountId}>
            <p className="font-medium">
              {accountId}{" "}
              <span className="font-normal text-muted-foreground">
                received {formatCount(payments.length, "transfer")}
              </span>
            </p>
            <ul className="mt-1 space-y-1">
              {payments.map(({ seq, accountId: from, amount, isNewPayee, caseId }) => (
                <li key={seq}>
                  <Seq>{seq}</Seq> {formatTaka(amount)} from {from},{" "}
                  {isNewPayee ? "never paid before" : "paid before"}
                  {caseId && (
                    <>
                      {" "}
                      · <CaseLink caseId={caseId} />
                    </>
                  )}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* ---- One case or one chain ---- */

type StoryLayoutProps = { title: string; action?: ReactNode; side: ReactNode; children: ReactNode };

function StoryLayout({ title, action, side, children }: StoryLayoutProps) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Link href={networkHref()} className={buttonVariants({ variant: "outline", size: "sm" })}>
          <ArrowLeft aria-hidden /> Whole night
        </Link>
        <h2 className="mr-auto text-lg font-semibold">{title}</h2>
        {action}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="space-y-6">{children}</div>
        <div className="space-y-6">{side}</div>
      </div>
    </>
  );
}

function CaseStory({ file, findings }: { file: CaseFile; findings: Findings }) {
  const { night, graph, chains, payers, missedSeqs, caseBySeq } = findings;
  const { held, event, customer, signals, rules } = file;
  const chain = chainOf(chains, held.seq);
  const money = useMemo(
    () => caseGraph(graph, chains, held.case_id),
    [graph, chains, held.case_id],
  );
  const steps = useMemo(
    () => caseSteps(night, file, chain?.edges.map(({ seq }) => seq)),
    [night, file, chain],
  );
  const ai = useNightStore((state) => state.ai[caseKey(night, held.case_id)]);
  const status = useNightStore((state) => state.aiStatus[caseKey(night, held.case_id)]);
  const { reading, hasBrief } = useMemo(() => {
    const { memo, brief } = currentAnswers(night, held.case_id, ai);
    return { reading: getMask(night).restore(memo?.data), hasBrief: brief !== undefined };
  }, [night, held.case_id, ai]);
  // The held event may be something else, although the account also passed money on.
  const nearby = chain
    ? undefined
    : chains.find(({ edges }) => money.edges.some((edge) => edges.includes(edge)));

  return (
    <StoryLayout
      title={`${held.case_id}: ${event.type.replaceAll("_", " ")}${"amount" in event ? `, ${formatTaka(event.amount)}` : ""}`}
      action={
        <Link
          href={`/case/${encodeURIComponent(held.case_id)}`}
          className={buttonVariants({ size: "sm" })}
        >
          Open the case to decide <ArrowRight aria-hidden />
        </Link>
      }
      side={
        <>
          <SignalCard
            signals={signals}
            title="Why it was flagged"
            note="Facts computed from the data. Click a number to see that step."
          />
          {memoOf(event) && (
            <MemoCard
              memo={memoOf(event)}
              reading={reading}
              failed={status === "failed" || hasBrief}
            />
          )}
          <RulesCard rules={rules} />
          {chain && <ChainCard night={night} graph={graph} chain={chain} />}
          {nearby && (
            <Card title="Near a mule chain">
              <p className="mb-2 text-sm">
                This account also handled money of the chain {chainPath(graph, nearby)}.
              </p>
              <Link
                href={networkHref({ chainId: nearby.id })}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                See the chain
              </Link>
            </Card>
          )}
        </>
      }
    >
      <Card title="What happened, step by step" note="Read from left to right, row by row.">
        <StepGraph
          steps={steps}
          customerId={event.customer.id}
          accountId={"account_id" in event ? event.account_id : customer.account_id}
          missed={missedSeqs}
          caseBySeq={caseBySeq}
        />
      </Card>
      {money.edges.length > 0 && (
        <Card title="Where the money went">
          <FlowGraphView
            graph={money}
            chains={chains.filter((item) => item === chain || item === nearby)}
            caseId={held.case_id}
            missed={missedSeqs}
            payers={payers}
          />
        </Card>
      )}
    </StoryLayout>
  );
}

function ChainStoryView({ chain, findings }: { chain: Chain; findings: Findings }) {
  const { night, graph, payers, missedSeqs, caseBySeq } = findings;
  const money = useMemo(() => chainGraph(graph, chain), [graph, chain]);
  const steps = useMemo(
    () => toSteps(night, new Set(chain.edges.map(({ seq }) => seq))),
    [night, chain],
  );
  const chains = useMemo(() => [chain], [chain]);
  return (
    <StoryLayout
      title={`Mule chain: ${chainPath(graph, chain)}`}
      side={<ChainCard night={night} graph={graph} chain={chain} />}
    >
      <Card title="What happened, step by step" note="Read from left to right, row by row.">
        <StepGraph steps={steps} missed={missedSeqs} caseBySeq={caseBySeq} />
      </Card>
      <Card title="Where the money went">
        <FlowGraphView graph={money} chains={chains} missed={missedSeqs} payers={payers} />
      </Card>
    </StoryLayout>
  );
}

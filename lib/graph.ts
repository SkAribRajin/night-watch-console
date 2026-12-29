import { isBankAccount } from "./night";
import type { Night, NightEvent } from "./types";

/*
 * Where the money went (spec section 10). Code alone finds the flows, the mule chains and the
 * shared payees, so all of this works without AI. Every edge is one event, named by its seq.
 */

const MINUTE = 60_000;
/** Money sent on within this time after it arrived counts as forwarded. */
const FORWARD_MINUTES = 60;

export type NodeKind = "bank" | "outside" | "agent" | "source";

export type FlowNode = {
  /** The kind is part of it, so that an agent and an account may share a number. */
  id: string;
  kind: NodeKind;
  /** The account number, the agent, or the origin of the money. */
  label: string;
  /** Held cases about this account. */
  caseIds: string[];
  /** The owner's profile, for accounts at this bank whose customer is known. */
  owner: { segment: string; account_age_days: number } | null;
};

export type FlowEdge = {
  seq: number;
  ts: string;
  type: "TRANSFER" | "MFS_CASHOUT" | "REMITTANCE_IN" | "SALARY_CREDIT";
  from: string;
  to: string;
  amount: number;
  memo: string | null;
  /** The case, when this event is held. */
  caseId: string | null;
};

export type FlowGraph = { nodes: Map<string, FlowNode>; edges: FlowEdge[] };

/** Loaded nights are never modified, so a graph stays valid for as long as its night exists. */
const graphs = new WeakMap<Night, FlowGraph>();

export function getGraph(night: Night): FlowGraph {
  let graph = graphs.get(night);
  if (!graph) graphs.set(night, (graph = buildGraph(night)));
  return graph;
}

const nodeId = (kind: NodeKind, label: string) => `${kind}:${label}`;

function buildGraph(night: Night): FlowGraph {
  const nodes = new Map<string, FlowNode>();
  const edges: FlowEdge[] = [];
  const caseBySeq = new Map(night.held.map(({ seq, case_id }) => [seq, case_id]));

  // The night's own copy of a profile, or the one on any event of that account.
  const owners = new Map<string, FlowNode["owner"]>();
  for (const event of night.events) {
    if ("account_id" in event) owners.set(event.account_id, event.customer);
  }
  for (const customer of night.customers) owners.set(customer.account_id, customer);

  const casesByAccount = new Map<string, string[]>();
  const accountOf = (event: NightEvent) =>
    "account_id" in event
      ? event.account_id
      : night.customers.find(({ id }) => id === event.customer.id)?.account_id;
  for (const event of night.events) {
    const caseId = caseBySeq.get(event.seq);
    const account = caseId && accountOf(event);
    if (caseId && account) {
      casesByAccount.set(account, [...(casesByAccount.get(account) ?? []), caseId]);
    }
  }

  const add = (kind: NodeKind, label: string): string => {
    const id = nodeId(kind, label);
    if (!nodes.has(id)) {
      const owner = kind === "bank" ? owners.get(label) : null;
      nodes.set(id, {
        id,
        kind,
        label,
        caseIds: kind === "bank" ? (casesByAccount.get(label) ?? []) : [],
        owner: owner ? { segment: owner.segment, account_age_days: owner.account_age_days } : null,
      });
    }
    return id;
  };

  for (const event of night.events) {
    let ends: [from: string, to: string];
    switch (event.type) {
      case "TRANSFER": {
        const payee = event.counterparty.account_id;
        ends = [
          add("bank", event.account_id),
          add(isBankAccount(night, payee) ? "bank" : "outside", payee),
        ];
        break;
      }
      case "MFS_CASHOUT":
        ends = [add("bank", event.account_id), add("agent", event.agent_id)];
        break;
      case "REMITTANCE_IN":
        ends = [add("source", `Remittance from ${event.source_country}`), add("bank", event.account_id)];
        break;
      case "SALARY_CREDIT":
        ends = [add("source", `Salary from ${event.source}`), add("bank", event.account_id)];
        break;
      default:
        continue; // card payments and events without money are not part of the picture
    }
    edges.push({
      seq: event.seq,
      ts: event.ts,
      type: event.type,
      from: ends[0],
      to: ends[1],
      amount: event.amount,
      memo: ("memo" in event && event.memo?.trim()) || null,
      caseId: caseBySeq.get(event.seq) ?? null,
    });
  }
  return { nodes, edges };
}

/* ---- Chains ---- */

/** Money that came into one account and went on again. */
type Pass = { account: string; credits: FlowEdge[]; payments: FlowEdge[] };

export type Chain = {
  id: string;
  /** Node ids of the accounts that passed the money on, in the order it reached them. */
  accounts: string[];
  /** Every movement, in order. */
  edges: FlowEdge[];
  /** What came from outside the chain, and what left it for good. */
  moneyIn: number;
  moneyOut: number;
  /** Whole minutes from the first movement to the last. */
  minutes: number;
};

/** Money that passed through at least two accounts of this bank in a row, each within an hour. */
export function findChains({ edges }: FlowGraph): Chain[] {
  const passes = findPasses(edges);
  // Two passes belong together when a payment of one is a credit of the other.
  const passByCredit = new Map<number, Pass[]>();
  for (const pass of passes) {
    for (const { seq } of pass.credits) {
      passByCredit.set(seq, [...(passByCredit.get(seq) ?? []), pass]);
    }
  }
  const next = new Map(
    passes.map((pass) => [pass, pass.payments.flatMap(({ seq }) => passByCredit.get(seq) ?? [])]),
  );
  return groupLinked(passes, (pass) => next.get(pass)!)
    .filter((group) => group.length > 1)
    .map(toChain)
    .sort((a, b) => a.edges[0].seq - b.edges[0].seq);
}

function toChain(passes: Pass[]): Chain {
  const credits = new Set(passes.flatMap((pass) => pass.credits));
  const payments = new Set(passes.flatMap((pass) => pass.payments));
  const edges = [...new Set([...credits, ...payments])].sort((a, b) => a.seq - b.seq);
  const times = edges.map(({ ts }) => Date.parse(ts));
  const firstCredit = (pass: Pass) => pass.credits[0].seq;
  return {
    id: String(edges[0].seq),
    accounts: [
      ...new Set(
        passes.toSorted((a, b) => firstCredit(a) - firstCredit(b)).map(({ account }) => account),
      ),
    ],
    edges,
    moneyIn: total([...credits].filter((edge) => !payments.has(edge))),
    moneyOut: total([...payments].filter((edge) => !credits.has(edge))),
    minutes: Math.floor((Math.max(...times) - Math.min(...times)) / MINUTE),
  };
}

/**
 * Finds, for every account, the credits that were sent on: the payments that follow them within
 * the hour add up to 80% to 150% of them. The sum is taken again after each payment and from each
 * credit onwards, so that money received earlier or a large payment made later cannot hide it.
 */
function findPasses(edges: FlowEdge[]): Pass[] {
  const credits = new Map<string, FlowEdge[]>();
  const payments = new Map<string, FlowEdge[]>();
  for (const edge of edges) {
    if (edge.from === edge.to) continue; // moving money to oneself is not passing it on
    credits.set(edge.to, [...(credits.get(edge.to) ?? []), edge]);
    payments.set(edge.from, [...(payments.get(edge.from) ?? []), edge]);
  }

  const passes: Pass[] = [];
  for (const [account, sent] of payments) {
    const received = credits.get(account) ?? [];
    let current: Pass | undefined;
    for (const [i, payment] of sent.entries()) {
      const match = matchCredits(received, sent.slice(0, i + 1), payment);
      if (!match) continue;
      if (current?.credits.some((credit) => match.credits.includes(credit))) {
        current.credits = merge(current.credits, match.credits);
        current.payments = merge(current.payments, match.payments);
      } else {
        passes.push((current = { account, ...match }));
      }
    }
  }
  return passes;
}

function matchCredits(received: FlowEdge[], sent: FlowEdge[], last: FlowEdge) {
  const age = (edge: FlowEdge) => Date.parse(last.ts) - Date.parse(edge.ts);
  const recent = received.filter(
    (credit) => credit.seq < last.seq && age(credit) >= 0 && age(credit) <= FORWARD_MINUTES * MINUTE,
  );
  for (const [i, first] of recent.entries()) {
    const credits = recent.slice(i);
    const payments = sent.filter(({ seq }) => seq > first.seq);
    const moneyIn = total(credits);
    const moneyOut = total(payments);
    if (moneyIn > 0 && moneyOut * 100 >= moneyIn * 80 && moneyOut * 100 <= moneyIn * 150) {
      return { credits, payments };
    }
  }
  return null;
}

const merge = (a: FlowEdge[], b: FlowEdge[]) =>
  [...new Set([...a, ...b])].sort((x, y) => x.seq - y.seq);

const total = (edges: { amount: number }[]) => edges.reduce((sum, { amount }) => sum + amount, 0);

/** Splits items into groups that are connected, in either direction. Keeps the given order. */
function groupLinked<T>(items: T[], linksOf: (item: T) => T[]): T[][] {
  const neighbours = new Map<T, T[]>(items.map((item) => [item, []]));
  for (const item of items) {
    for (const other of linksOf(item)) {
      neighbours.get(item)!.push(other);
      neighbours.get(other)!.push(item);
    }
  }
  const seen = new Set<T>();
  return items.flatMap((start) => {
    if (seen.has(start)) return [];
    const group = [start];
    seen.add(start);
    for (const item of group) {
      for (const other of neighbours.get(item)!) {
        if (!seen.has(other)) {
          seen.add(other);
          group.push(other);
        }
      }
    }
    return [group];
  });
}

/** The chain that one event is a step of, if any. */
export const chainOf = (chains: Chain[], seq: number | undefined): Chain | undefined =>
  chains.find(({ edges }) => edges.some((edge) => edge.seq === seq));

/** Only these movements, and the accounts they touch. */
function subgraph({ nodes }: FlowGraph, edges: FlowEdge[]): FlowGraph {
  const used = new Set(edges.flatMap(({ from, to }) => [from, to]));
  return { nodes: new Map([...nodes].filter(([id]) => used.has(id))), edges };
}

export const chainGraph = (graph: FlowGraph, chain: Chain): FlowGraph =>
  subgraph(graph, chain.edges);

/**
 * The money around one case: everything in and out of its account, everyone else who paid the same
 * payee, and the whole chain when the held event is a step of one.
 */
export function caseGraph(graph: FlowGraph, chains: Chain[], caseId: string): FlowGraph {
  const accounts = new Set(
    [...graph.nodes.values()].filter(({ caseIds }) => caseIds.includes(caseId)).map(({ id }) => id),
  );
  const held = graph.edges.find((edge) => edge.caseId === caseId);
  const chain = new Set(chainOf(chains, held?.seq)?.edges);
  return subgraph(
    graph,
    graph.edges.filter(
      (edge) =>
        accounts.has(edge.from) ||
        accounts.has(edge.to) ||
        chain.has(edge) ||
        (held?.type === "TRANSFER" && edge.to === held.to),
    ),
  );
}

/* ---- Shared payees ---- */

export type SharedPayee = {
  accountId: string;
  payments: {
    seq: number;
    customerId: string;
    accountId: string;
    amount: number;
    isNewPayee: boolean;
    caseId: string | null;
  }[];
};

/** Accounts that two or more customers paid tonight, those with the most customers first. */
export function findSharedPayees(night: Night): SharedPayee[] {
  const caseBySeq = new Map(night.held.map(({ seq, case_id }) => [seq, case_id]));
  const byPayee = new Map<string, SharedPayee["payments"]>();
  for (const event of night.events) {
    if (event.type !== "TRANSFER") continue;
    const payee = event.counterparty.account_id;
    if (!byPayee.has(payee)) byPayee.set(payee, []);
    byPayee.get(payee)!.push({
      seq: event.seq,
      customerId: event.customer.id,
      accountId: event.account_id,
      amount: event.amount,
      isNewPayee: event.counterparty.first_seen === null,
      caseId: caseBySeq.get(event.seq) ?? null,
    });
  }
  return [...byPayee]
    .map(([accountId, payments]) => ({ accountId, payments }))
    .filter(({ payments }) => countPayers(payments) > 1)
    .sort((a, b) => countPayers(b.payments) - countPayers(a.payments));
}

export const countPayers = (payments: SharedPayee["payments"]) =>
  new Set(payments.map(({ customerId }) => customerId)).size;

/* ---- Drawing ---- */

/** Position on a grid: money moves from left to right. */
export type Place = { column: number; row: number };

const MIN_SHELF_COLUMNS = 5;
const GAP = 0.4;

/**
 * Places every node. Accounts connected by money form an island; `first` islands, such as those
 * with a chain, come on top, then the earliest. Small islands share a line.
 */
export function layoutGraph({ nodes, edges }: FlowGraph, first: string[] = []): Map<string, Place> {
  const out = new Map<string, string[]>();
  const into = new Map<string, string[]>();
  for (const { from, to } of edges) {
    out.set(from, [...(out.get(from) ?? []), to]);
    into.set(to, [...(into.get(to) ?? []), from]);
  }
  const islands = groupLinked([...nodes.keys()], (id) => out.get(id) ?? []);
  const isFirst = (island: string[]) => island.some((id) => first.includes(id));
  islands.sort((a, b) => Number(isFirst(b)) - Number(isFirst(a)));

  const drawn = islands.map((island) => placeIsland(island, out, into));
  const shelf = Math.max(MIN_SHELF_COLUMNS, ...drawn.map(({ columns }) => columns));
  const places = new Map<string, Place>();
  let left = 0;
  let top = 0;
  let height = 0;
  for (const { places: island, columns, rows } of drawn) {
    if (left > 0 && left + columns > shelf) {
      top += height + GAP;
      left = 0;
      height = 0;
    }
    for (const [id, { column, row }] of island) {
      places.set(id, { column: left + column, row: top + row });
    }
    left += columns;
    height = Math.max(height, rows);
  }
  return places;
}

/** One column further for each step the money took, and each column centred. */
function placeIsland(island: string[], out: Map<string, string[]>, into: Map<string, string[]>) {
  const column = new Map([[island[0], 0]]);
  const order = [island[0]];
  for (const id of order) {
    const steps = [
      ...(out.get(id) ?? []).map((other) => [other, 1] as const),
      ...(into.get(id) ?? []).map((other) => [other, -1] as const),
    ];
    for (const [other, step] of steps) {
      if (column.has(other)) continue;
      column.set(other, column.get(id)! + step);
      order.push(other);
    }
  }
  const leftmost = Math.min(...column.values());
  const stacks = new Map<number, string[]>();
  // The island keeps the order in which its accounts first moved money.
  for (const id of island) {
    const at = column.get(id)! - leftmost;
    stacks.set(at, [...(stacks.get(at) ?? []), id]);
  }
  const rows = Math.max(...[...stacks.values()].map((stack) => stack.length));
  const places = new Map<string, Place>();
  for (const [at, stack] of stacks) {
    stack.forEach((id, i) => places.set(id, { column: at, row: (rows - stack.length) / 2 + i }));
  }
  return { places, columns: Math.max(...stacks.keys()) + 1, rows };
}

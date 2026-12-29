"use client";

import {
  Background,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  getBezierPath,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatCount, formatNumber, formatTime } from "@/lib/format";
import { layoutGraph, type Chain, type FlowEdge, type FlowGraph, type FlowNode, type NodeKind } from "@/lib/graph";
import { cn } from "@/lib/utils";
import { plainWords } from "@/lib/words";

const NODE = { width: 156, height: 58 };
const STEP = { x: 250, y: 80 };
const MAX_LABELS = 3;

const KIND_STYLE: Record<NodeKind, string> = {
  bank: "rounded-md bg-white",
  outside: "rounded-md border-dashed bg-neutral-100",
  agent: "rounded-full bg-violet-50",
  source: "rounded-full bg-green-50",
};
const KIND_LABEL: Record<NodeKind, string> = {
  bank: "Account at this bank",
  outside: "Account at another bank",
  agent: "MFS agent",
  source: "Source of money",
};

const COLOR = { normal: "#737373", chain: "#d97706", held: "#b91c1c", missed: "#dc2626" };
/** Free space around the drawing; the zoom buttons need the room below. */
const PADDING = { x: 16, top: 16, bottom: 56 };
const FIT = {
  padding: { x: `${PADDING.x}px`, top: `${PADDING.top}px`, bottom: `${PADDING.bottom}px` },
  maxZoom: 1,
} as const;

type AccountNode = Node<{ flow: FlowNode; payers: number; caseId?: string; chainId?: string; isClickable: boolean }, "account">;
type MoneyEdge = Edge<{ moves: FlowEdge[]; color: string; caseId?: string; chainId?: string }, "money">;

const nodeTypes = { account: AccountBox };
const edgeTypes = { money: MoneyLine };

type Props = {
  graph: FlowGraph;
  chains: Chain[];
  /** The case on screen: its held event is drawn in red. */
  caseId?: string;
  /** Events the live rules describe but did not hold. */
  missed: Set<number>;
  /** How many customers paid each shared payee, by account number. */
  payers: Map<string, number>;
  /** Called with a case or a chain when one is clicked. Without it, nothing is clickable. */
  onOpen?: (show: { caseId?: string; chainId?: string }) => void;
};

/** Money moving from left to right. The text next to it says the same in words. */
export function FlowGraphView({ graph, chains, caseId, missed, payers, onOpen }: Props) {
  const places = useMemo(
    () => layoutGraph(graph, chains.flatMap(({ accounts }) => accounts)),
    [graph, chains],
  );
  const { nodes, edges } = useMemo(
    () => draw(graph, places, chains, caseId, missed, payers, onOpen !== undefined),
    [graph, places, chains, caseId, missed, payers, onOpen],
  );
  const width = Math.max(...nodes.map(({ position }) => position.x)) + NODE.width + 2 * PADDING.x;
  const height =
    Math.max(...nodes.map(({ position }) => position.y)) + NODE.height + PADDING.top + PADDING.bottom;

  // The drawing keeps fitting its frame when the window changes size.
  const frame = useRef<HTMLDivElement>(null);
  const [flow, setFlow] = useState<ReactFlowInstance<AccountNode, MoneyEdge> | null>(null);
  useEffect(() => {
    if (!flow || !frame.current) return;
    const observer = new ResizeObserver(() => void flow.fitView(FIT));
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, [flow]);

  const open = (data?: { caseId?: string; chainId?: string }) => {
    if (data?.caseId ?? data?.chainId) onOpen?.({ caseId: data?.caseId, chainId: data?.chainId });
  };
  return (
    <div>
      <div
        ref={frame}
        className="min-h-40 w-full overflow-hidden rounded-lg border bg-card"
        style={{ aspectRatio: `${width} / ${height}`, maxHeight: height }}
      >
        <ReactFlow<AccountNode, MoneyEdge>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onInit={setFlow}
          onNodeClick={onOpen && ((_, { data }) => open(data))}
          onEdgeClick={onOpen && ((_, { data }) => open(data))}
          forceColorMode="light"
          fitView
          fitViewOptions={FIT}
          minZoom={0.1}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          // The page scrolls as usual; the buttons and pinching zoom.
          zoomOnScroll={false}
          preventScrolling={false}
        >
          <Background />
          <Controls showInteractive={false} orientation="horizontal" fitViewOptions={FIT} />
        </ReactFlow>
      </div>
      <Legend hasMissed={graph.edges.some(({ seq }) => missed.has(seq))} hasChain={chains.length > 0} />
    </div>
  );
}

function draw(
  graph: FlowGraph,
  places: ReturnType<typeof layoutGraph>,
  chains: Chain[],
  shownCase: string | undefined,
  missed: Set<number>,
  payers: Map<string, number>,
  isClickable: boolean,
) {
  const chainBySeq = new Map(chains.flatMap(({ id, edges }) => edges.map(({ seq }) => [seq, id])));
  const chainByNode = new Map(
    chains.flatMap(({ id, edges }) => edges.flatMap(({ from, to }) => [[from, id], [to, id]] as const)),
  );
  const nodes = [...graph.nodes.values()].map((flow): AccountNode => {
    const { column, row } = places.get(flow.id)!;
    const caseId = flow.caseIds.at(0);
    const chainId = chainByNode.get(flow.id);
    const opens = isClickable && (caseId ?? chainId) !== undefined;
    return {
      id: flow.id,
      type: "account",
      position: { x: column * STEP.x, y: row * STEP.y },
      ...NODE,
      className: opens ? "cursor-pointer!" : undefined,
      data: {
        flow,
        payers: (flow.kind !== "agent" && payers.get(flow.label)) || 0,
        caseId,
        chainId,
        isClickable: opens,
      },
    };
  });

  // Several payments between the same two accounts share one line.
  const lines = new Map<string, FlowEdge[]>();
  for (const edge of graph.edges) {
    const key = JSON.stringify([edge.from, edge.to]);
    lines.set(key, [...(lines.get(key) ?? []), edge]);
  }
  const edges = [...lines].map(([id, moves]): MoneyEdge => {
    const chainId = moves.map(({ seq }) => chainBySeq.get(seq)).find((found) => found !== undefined);
    const caseId = moves.find((move) => move.caseId !== null)?.caseId ?? undefined;
    const isShown = shownCase !== undefined && moves.some((move) => move.caseId === shownCase);
    const color = moves.some(({ seq }) => missed.has(seq))
      ? COLOR.missed
      : isShown
        ? COLOR.held
        : chainId !== undefined
          ? COLOR.chain
          : COLOR.normal;
    return {
      id,
      type: "money",
      source: moves[0].from,
      target: moves[0].to,
      className: isClickable && (caseId ?? chainId) !== undefined ? "cursor-pointer!" : undefined,
      markerEnd: {
        type: MarkerType.ArrowClosed, color, width: 16, height: 16, markerUnits: "userSpaceOnUse",
      },
      data: { moves, color, caseId, chainId },
    };
  });
  return { nodes, edges };
}

function AccountBox({ data: { flow, payers, isClickable } }: NodeProps<AccountNode>) {
  const { kind, label, owner, caseIds } = flow;
  const isHeld = caseIds.length > 0;
  return (
    <div
      title={`${KIND_LABEL[kind]}: ${label}`}
      className={cn(
        "flex size-full flex-col items-center justify-center border border-neutral-400 px-2 text-center text-xs leading-tight",
        KIND_STYLE[kind],
        isHeld && "border-2 border-red-600",
        isClickable && "hover:shadow-md hover:ring-2 hover:ring-blue-600/40",
      )}
    >
      <Handle type="target" position={Position.Left} className="invisible" />
      <p className="line-clamp-2 font-medium break-words">{label}</p>
      {owner && (
        <p className="text-[0.65rem] whitespace-nowrap text-muted-foreground">
          {plainWords(owner.segment)}, {formatCount(owner.account_age_days, "day")}
        </p>
      )}
      {payers > 0 && (
        <p className="text-[0.65rem] font-semibold text-amber-800">paid by {formatCount(payers, "customer")}</p>
      )}
      {isHeld && <p className="max-w-full truncate text-[0.65rem] font-semibold text-red-700">{caseIds.join(", ")}</p>}
      <Handle type="source" position={Position.Right} className="invisible" />
    </div>
  );
}

function MoneyLine({ id, data, markerEnd, ...ends }: EdgeProps<MoneyEdge>) {
  const [path, x, y] = getBezierPath(ends);
  if (!data) return null;
  const { moves, color } = data;
  const isStrong = color !== COLOR.normal;
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        style={{
          stroke: color,
          strokeWidth: isStrong ? 2.5 : 1.25,
          strokeDasharray: color === COLOR.missed ? "6 4" : undefined,
        }}
      />
      <EdgeLabelRenderer>
        <div
          className={cn(
            "absolute rounded bg-white/90 px-1 text-center text-[0.7rem] leading-tight whitespace-nowrap",
            isStrong && "font-semibold",
          )}
          style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}
        >
          {moves.length > MAX_LABELS ? (
            <p>
              {moves.length}×, {formatNumber(moves.reduce((sum, { amount }) => sum + amount, 0))}
            </p>
          ) : (
            moves.map(({ seq, amount, ts }) => (
              <p key={seq}>
                {formatNumber(amount)}
                <span className="block font-normal text-neutral-600">
                  #{seq} · {formatTime(ts).slice(0, 5)}
                </span>
              </p>
            ))
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

function Legend({ hasMissed, hasChain }: { hasMissed: boolean; hasChain: boolean }) {
  const line = (color: string, dashed = false) => (
    <span
      className="inline-block w-6 border-t-2"
      style={{ borderColor: color, borderStyle: dashed ? "dashed" : "solid" }}
      aria-hidden
    />
  );
  const items = [
    ...(Object.keys(KIND_LABEL) as NodeKind[]).map((kind) => ({
      label: KIND_LABEL[kind],
      sign: <span className={cn("inline-block h-3 w-5 border border-neutral-400", KIND_STYLE[kind])} aria-hidden />,
    })),
    {
      label: "Has a held case",
      sign: <span className="inline-block h-3 w-5 rounded-sm border-2 border-red-600" aria-hidden />,
    },
    ...(hasChain ? [{ label: "Mule chain", sign: line(COLOR.chain) }] : []),
    ...(hasMissed ? [{ label: "Missed by the live rules", sign: line(COLOR.missed, true) }] : []),
  ];
  return (
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map(({ label, sign }) => (
        <li key={label} className="flex items-center gap-1.5">
          {sign} {label}
        </li>
      ))}
    </ul>
  );
}

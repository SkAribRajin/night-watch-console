"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent as KeyPress } from "react";
import { VerdictBadge } from "@/components/Badges";
import { CallScriptDialog } from "@/components/CallScriptDialog";
import { Button } from "@/components/ui/button";
import type { BriefInput } from "@/lib/ai/input";
import { latestDecisions, nextOpenCase, nightId, useDecisionStore } from "@/lib/decisions";
import { formatDateTime } from "@/lib/format";
import { choiceFor, type Choice } from "@/lib/shortcuts";
import { memoRisks, useNightStore } from "@/lib/store";
import type { Brief, Night } from "@/lib/types";

/** A second tap of the same key must not decide the next case before anyone has seen it. */
const MIN_OPEN_MS = 600;

const BUTTONS: { choice: Choice; letter: string; label: string; style: string }[] = [
  { choice: "ACCEPT", letter: "A", label: "Accept AI", style: "" },
  { choice: "FRAUD", letter: "F", label: "Fraud", style: "bg-red-700 text-white hover:bg-red-800" },
  { choice: "LEGIT", letter: "L", label: "Legit", style: "bg-green-700 text-white hover:bg-green-800" },
  {
    choice: "NEED_MORE_INFO",
    letter: "M",
    label: "Need more info",
    style: "bg-amber-300 text-amber-950 hover:bg-amber-400",
  },
];

type Props = {
  night: Night;
  caseId: string;
  /** The AI brief on screen, still masked, or null. */
  brief: Brief | null;
  input: BriefInput | null;
  aiFailed: boolean;
};

/** Fixed at the bottom of a case. Mount it with key={caseId}: the timer starts when it appears. */
export function DecisionBar({ night, caseId, brief, input, aiFailed }: Props) {
  const router = useRouter();
  const decisions = useDecisionStore((state) => state.decisions);
  const analyst = useDecisionStore((state) => state.analyst);
  const [note, setNote] = useState("");
  const [nameMissing, setNameMissing] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const openedAt = useRef(0);
  const decided = latestDecisions(night, decisions).get(caseId);

  useEffect(() => {
    openedAt.current = performance.now();
  }, []);

  function decide(choice: Choice) {
    const verdict = choice === "ACCEPT" ? brief?.verdict : choice;
    const openFor = performance.now() - openedAt.current;
    if (!verdict || openFor < MIN_OPEN_MS) return;
    if (!analyst) {
      setNameMissing(true);
      nameInput.current?.focus();
      return;
    }
    const store = useDecisionStore.getState();
    store.record({
      night: nightId(night),
      caseId,
      analyst,
      aiVerdict: brief?.verdict ?? null,
      verdict,
      secondsToDecide: Math.max(1, Math.round(openFor / 1000)),
      note: note.trim(),
      decidedAt: new Date().toISOString(),
    });
    const next = nextOpenCase(
      night,
      useDecisionStore.getState().decisions,
      memoRisks(night, useNightStore.getState().ai),
    );
    const text = `marked ${verdict.replaceAll("_", " ")}${next ? "" : ". Every case is decided"}`;
    useDecisionStore.setState({ notice: { caseId, text } });
    router.push(next ? `/case/${encodeURIComponent(next)}` : "/queue");
  }

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const isTyping = (event.target as Element | null)?.closest?.(
      "input, textarea, select, [contenteditable]",
    );
    if (isTyping || document.querySelector("dialog[open]")) return;
    const choice = choiceFor(event);
    if (!choice) return;
    // Otherwise the letter lands in the name box when the decision moves the focus there.
    event.preventDefault();
    decide(choice);
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  /** Leaves the field, so that the next key press is a decision again. */
  const leaveOnEnter = (event: KeyPress<HTMLInputElement>) => {
    if ((event.key === "Enter" && !event.nativeEvent.isComposing) || event.key === "Escape") {
      event.currentTarget.blur();
    }
  };

  const callFor = decided?.verdict ?? brief?.verdict ?? (aiFailed ? "NEED_MORE_INFO" : null);
  const field = "h-9 rounded-lg border bg-background px-2.5 text-sm";
  return (
    <section
      aria-label="Decision"
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-card shadow-[0_-2px_8px_rgb(0_0_0/0.06)]"
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-2 px-4 py-3">
        {BUTTONS.map(({ choice, letter, label, style }) => (
          <Button
            key={choice}
            size="lg"
            className={style}
            disabled={choice === "ACCEPT" && !brief}
            aria-keyshortcuts={letter}
            onClick={() => decide(choice)}
          >
            {label} <kbd className="rounded border border-current/40 px-1 font-mono text-xs">{letter}</kbd>
          </Button>
        ))}
        <input
          value={note}
          onChange={(event) => setNote(event.target.value)}
          onKeyDown={leaveOnEnter}
          maxLength={500}
          placeholder="Note (optional)"
          aria-label="Note"
          className={`${field} min-w-40 flex-1`}
        />
        <AnalystName
          ref={nameInput}
          missing={nameMissing && !analyst}
          className={field}
          onKeyDown={leaveOnEnter}
        />
        {(callFor === "NEED_MORE_INFO" || brief?.verdict === "NEED_MORE_INFO") && (
          <CallScriptDialog night={night} caseId={caseId} brief={brief} input={input} />
        )}
        {decided && (
          <p className="w-full text-xs text-muted-foreground">
            <VerdictBadge verdict={decided.verdict} /> by {decided.analyst},{" "}
            {formatDateTime(decided.decidedAt)}. A new decision replaces it; both stay in the audit log.
          </p>
        )}
      </div>
    </section>
  );
}

type NameProps = {
  ref: React.Ref<HTMLInputElement>;
  missing: boolean;
  className: string;
  onKeyDown: (event: KeyPress<HTMLInputElement>) => void;
};

/** The analyst's name, asked once and remembered in this browser. */
function AnalystName({ ref, missing, className, onKeyDown }: NameProps) {
  const analyst = useDecisionStore((state) => state.analyst);
  const setAnalyst = useDecisionStore((state) => state.setAnalyst);
  return (
    <span className="flex items-center gap-2">
      <input
        // Starts again from the saved name whenever that changes, for example in another tab.
        key={analyst}
        ref={ref}
        defaultValue={analyst}
        onBlur={(event) => setAnalyst(event.target.value)}
        onKeyDown={onKeyDown}
        maxLength={60}
        placeholder="Your name"
        aria-label="Your name"
        aria-invalid={missing}
        className={`${className} w-36 aria-invalid:border-red-600`}
      />
      {missing && (
        <span role="alert" className="text-xs text-red-700">
          Enter your name first
        </span>
      )}
    </span>
  );
}

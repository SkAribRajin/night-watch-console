"use client";

import { Check, Copy, LoaderCircle, Phone } from "lucide-react";
import { useRef, useState } from "react";
import { Dialog } from "@/components/Dialog";
import { Button } from "@/components/ui/button";
import type { BriefInput } from "@/lib/ai/input";
import { draftCallScript } from "@/lib/ai/prefetch";
import { ANALYST_TOKEN, STANDARD_SCRIPT, type CallScript } from "@/lib/call-script";
import { useDecisionStore } from "@/lib/decisions";
import { getMask } from "@/lib/mask";
import type { Brief, Night } from "@/lib/types";
import { findInvented } from "@/lib/verify";

type Props = {
  night: Night;
  caseId: string;
  /** Null when the AI is unavailable: then the standard script is shown. */
  brief: Brief | null;
  input: BriefInput | null;
};

type Draft = { script: CallScript; fromAi: boolean; invented: string[] };

/** A button that opens what to say when calling the customer, in Bangla and English. */
export function CallScriptDialog({ night, caseId, brief, input }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const analyst = useDecisionStore((state) => state.analyst);
  const [draft, setDraft] = useState<Draft | null>(null);

  async function open() {
    dialog.current?.showModal();
    setDraft(null);
    setDraft(await makeDraft());
  }

  async function makeDraft(): Promise<Draft> {
    const standard = { script: STANDARD_SCRIPT, fromAi: false, invented: [] };
    if (!brief || !input) return standard;
    const { signals, memo_reading } = input;
    const result = await draftCallScript(night, caseId, { brief, signals, memo_reading });
    if (!result.ok) return standard;
    const { script_bn, script_en, questions } = result.data;
    const mask = getMask(night);
    return {
      script: mask.restore(result.data),
      fromAi: true,
      invented: mask.restore(findInvented([script_bn, script_en, ...questions].join("\n"), input)),
    };
  }

  const withName = (text: string) => text.replaceAll(ANALYST_TOKEN, analyst || "…");
  return (
    <>
      <Button variant="outline" size="lg" onClick={() => void open()}>
        <Phone aria-hidden /> Draft call script
      </Button>
      <Dialog
        ref={dialog}
        title={`Call script for ${caseId}`}
        note="Read it before you call. The bank never asks for an OTP, PIN or password."
      >
        {draft ? (
          <div className="space-y-4 text-sm">
            <p className="text-xs text-muted-foreground">
              {draft.fromAi
                ? "Drafted by AI from the masked brief."
                : "AI unavailable: this is the standard script, which fits any payment on hold."}
            </p>
            {draft.invented.length > 0 && (
              <p role="alert" className="rounded bg-amber-100 p-2 text-amber-900">
                Check before you call: {draft.invented.join("; ")}
              </p>
            )}
            <Script title="বাংলা" lang="bn" text={withName(draft.script.script_bn)} />
            <Script title="English" lang="en" text={withName(draft.script.script_en)} />
            <List title="Questions to ask" items={draft.script.questions} />
            <List title="Never ask for" items={draft.script.never_ask} />
          </div>
        ) : (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" aria-hidden /> Drafting the script…
          </p>
        )}
      </Dialog>
    </>
  );
}

function Script({ title, lang, text }: { title: string; lang: "bn" | "en"; text: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <section lang={lang}>
      <div className="mb-1 flex items-center gap-2">
        <h3 className={lang === "bn" ? "font-bengali font-medium" : "font-medium"}>{title}</h3>
        <Button lang="en" variant="outline" size="xs" onClick={() => void copy()}>
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          <span aria-live="polite">
            {copied === null ? "Copy" : copied ? "Copied" : "Select the text and copy it"}
          </span>
        </Button>
      </div>
      <p
        className={`rounded bg-muted p-3 whitespace-pre-wrap ${lang === "bn" ? "font-bengali text-base leading-relaxed" : ""}`}
      >
        {text}
      </p>
    </section>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <section>
      <h3 className="mb-1 font-medium">{title}</h3>
      <ul className="list-disc space-y-1 pl-5">
        {items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </section>
  );
}

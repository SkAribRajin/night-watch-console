import { RiskBadge } from "@/components/Badges";
import { Card } from "@/components/Card";
import { Memo } from "@/components/Memo";
import type { MemoReading } from "@/lib/types";
import { plainWords } from "@/lib/words";

const LANGUAGE: Record<MemoReading["language"], string> = {
  bn: "Bangla",
  banglish: "Banglish",
  en: "English",
  mixed: "Mixed languages",
};

type Props = {
  memo: string | null;
  reading: MemoReading | undefined;
  /** True once the AI has stopped trying to read this memo. */
  failed: boolean;
};

export function MemoCard({ memo, reading, failed }: Props) {
  if (!memo) {
    return (
      <Card title="Memo">
        <p className="text-sm text-muted-foreground">This transaction has no memo.</p>
      </Card>
    );
  }
  const flagged = reading?.signals.filter(({ pattern }) => pattern !== "NONE") ?? [];
  return (
    <Card title="Memo">
      <p className="text-lg break-words">
        <Memo text={memo} highlight={flagged.map(({ phrase }) => phrase)} />
      </p>
      {reading ? (
        <div className="mt-3 space-y-3 text-sm">
          <p>
            <span className="text-muted-foreground">{LANGUAGE[reading.language]}, meaning: </span>
            {reading.english_meaning}
          </p>
          <RiskBadge risk={reading.risk} />
          {flagged.length > 0 && (
            <ul className="space-y-1">
              {flagged.map(({ phrase, pattern, explanation }, i) => (
                <li key={i}>
                  <Memo text={phrase} /> <strong>{plainWords(pattern)}</strong>:{" "}
                  {explanation}
                </li>
              ))}
            </ul>
          )}
          {reading.what_would_confirm && (
            <p>
              <span className="text-muted-foreground">To confirm: </span>
              {reading.what_would_confirm}
            </p>
          )}
        </div>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">
          {failed ? "AI unavailable: read the memo yourself." : "Reading the memo…"}
        </p>
      )}
    </Card>
  );
}

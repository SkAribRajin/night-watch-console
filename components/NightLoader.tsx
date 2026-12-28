"use client";

import { CircleAlert, Moon, Upload } from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";
import { NightSummary } from "@/components/NightSummary";
import { Button } from "@/components/ui/button";
import { quarantineTruth } from "@/lib/eval";
import { parseNightText, validateNight, type LoadResult } from "@/lib/night";
import { useNightStore } from "@/lib/store";

const MAX_PROBLEMS_SHOWN = 20;

export function NightLoader() {
  const night = useNightStore((state) => state.night);
  const setNight = useNightStore((state) => state.setNight);
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ source: string; problems: string[] } | null>(null);

  async function load(source: string, read: () => Promise<LoadResult>) {
    setBusy(true);
    setFailure(null);
    try {
      const result = await read();
      if (result.ok) {
        setNight(result.night);
        quarantineTruth(result.truth);
      } else {
        setFailure({ source, problems: result.problems });
      }
    } catch {
      setFailure({ source, problems: ["The file could not be read. Try again."] });
    } finally {
      setBusy(false);
    }
  }

  function loadSample() {
    void load("the sample night", async () =>
      validateNight((await import("@/data/night-42.json")).default),
    );
  }

  function loadFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // lets the same file be chosen again after it is fixed
    if (file) void load(file.name, async () => parseNightText(await file.text()));
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap gap-3">
        <Button size="lg" onClick={loadSample} disabled={busy}>
          <Moon aria-hidden /> Load sample night
        </Button>
        <Button
          size="lg"
          variant="outline"
          onClick={() => fileInput.current?.click()}
          disabled={busy}
        >
          <Upload aria-hidden /> Upload a night (JSON)
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          onChange={loadFile}
          className="hidden"
          aria-label="Night file"
        />
      </div>

      {failure && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-900">
          <p className="flex items-center gap-2 font-medium">
            <CircleAlert className="size-4 shrink-0" aria-hidden />
            Could not load {failure.source}
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-6 text-sm break-words">
            {failure.problems.slice(0, MAX_PROBLEMS_SHOWN).map((problem, i) => (
              <li key={i}>{problem}</li>
            ))}
          </ul>
          {failure.problems.length > MAX_PROBLEMS_SHOWN && (
            <p className="mt-2 text-sm">
              …and {failure.problems.length - MAX_PROBLEMS_SHOWN} more problems.
            </p>
          )}
          {night && <p className="mt-2 text-sm">Night {night.night} is still loaded.</p>}
        </div>
      )}

      {night && <NightSummary night={night} />}
    </div>
  );
}

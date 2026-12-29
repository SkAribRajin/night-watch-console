"use client";

export const eventRowId = (seq: number) => `event-${seq}`;

/** Scrolls to an event's row on this page and flashes it. */
function showEvent(seq: number) {
  const row = document.getElementById(eventRowId(seq));
  if (!row) return;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  row.focus({ preventScroll: true });
  row.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "center" });
  row.animate([{ backgroundColor: "#fde047" }, { backgroundColor: "#fde047", offset: 0.5 }, {}], {
    duration: 1600,
  });
}

/** A clickable event number: the proof behind a statement. missing: there is no such event here. */
export function SeqChip({ seq, missing = false }: { seq: number; missing?: boolean }) {
  if (missing) {
    return (
      <span className="rounded border border-amber-500 bg-amber-100 px-1.5 py-0.5 font-mono text-xs text-amber-900">
        #{seq} not found
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={() => showEvent(seq)}
      aria-label={`Show event ${seq}`}
      className="cursor-pointer rounded border bg-background px-1.5 py-0.5 font-mono text-xs text-blue-700 hover:border-blue-700 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-blue-700"
    >
      #{seq}
    </button>
  );
}

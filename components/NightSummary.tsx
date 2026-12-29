import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { formatNightRange } from "@/lib/format";
import { countEventsByType } from "@/lib/night";
import type { Night } from "@/lib/types";
import { eventName } from "@/lib/words";

export function NightSummary({ night }: { night: Night }) {
  const stats = [
    { label: "Held cases", value: night.held.length },
    { label: "Events", value: night.events.length },
    { label: "Customers", value: night.customers.length },
  ];

  return (
    <section aria-labelledby="night-title" className="space-y-6">
      <div>
        <h2 id="night-title" className="text-lg font-semibold">
          {night.night} · {formatNightRange(night)}
        </h2>
        {night.description && <p className="text-muted-foreground">{night.description}</p>}
      </div>

      <dl className="grid max-w-2xl gap-3 sm:grid-cols-3">
        {stats.map(({ label, value }) => (
          <div key={label} className="rounded-lg border bg-card p-4">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="max-w-2xl">
        <h3 className="mb-2 font-medium">Events by type</h3>
        <ul className="grid gap-x-8 sm:grid-cols-2">
          {countEventsByType(night).map(([type, count]) => (
            <li key={type} className="flex justify-between border-b py-1.5 text-sm">
              <span>{eventName(type)}</span>
              <span className="font-medium tabular-nums">{count}</span>
            </li>
          ))}
        </ul>
      </div>

      <Link href="/queue" className={buttonVariants({ size: "lg" })}>
        Start reviewing <ArrowRight aria-hidden />
      </Link>
    </section>
  );
}

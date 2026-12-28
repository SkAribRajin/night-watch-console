"use client";

import Link from "next/link";
import { useSyncExternalStore, type ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";
import { useNightStore } from "@/lib/store";
import type { Night } from "@/lib/types";

const noSubscription = () => () => {};

/** Shows its content once a night is loaded, and otherwise says how to load one. */
export function RequireNight({ children }: { children: (night: Night) => ReactNode }) {
  const night = useNightStore((state) => state.night);
  // The saved night is only known in the browser. Until then, show nothing rather than a false
  // "no night loaded".
  const inBrowser = useSyncExternalStore(noSubscription, () => true, () => false);

  if (night) return children(night);
  if (!inBrowser) return null;
  return (
    <div>
      <p className="mb-4 text-muted-foreground">No night is loaded yet.</p>
      <Link href="/" className={buttonVariants()}>
        Load a night
      </Link>
    </div>
  );
}

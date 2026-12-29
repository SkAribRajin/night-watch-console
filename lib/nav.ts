/** Top-bar links, in display order. */
export const NAV_LINKS = [
  { href: "/queue", label: "Queue" },
  { href: "/network", label: "Network" },
  { href: "/rules", label: "Rule lab" },
  { href: "/audit", label: "Audit" },
] as const;

/** In the top bar only while the evaluation is shown. */
export const SCORECARD_LINK = { href: "/scorecard", label: "Scorecard" } as const;

/** The list of missed payments, on the network page. */
export const MISSED_ID = "missed";
export const MISSED_HREF = `/network#${MISSED_ID}`;

/** The network page, opened on one case or one chain, or on the whole night. */
export function networkHref(show: { caseId?: string; chainId?: string } = {}): string {
  if (show.caseId !== undefined) return `/network?case=${encodeURIComponent(show.caseId)}`;
  if (show.chainId !== undefined) return `/network?chain=${encodeURIComponent(show.chainId)}`;
  return "/network";
}

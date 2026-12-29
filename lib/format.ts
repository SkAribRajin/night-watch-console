import type { Night } from "./types";

const TIME_ZONE = "Asia/Dhaka";
const day = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, day: "numeric", month: "short" });
const time = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" });

/** "31 Dec, 21:00–23:00", or both dates when the night crosses midnight. */
export function formatNightRange({ night_start, night_end }: Night): string {
  const start = new Date(night_start);
  const end = new Date(night_end);
  const endDay = day.format(end) === day.format(start) ? "" : `${day.format(end)}, `;
  return `${day.format(start)}, ${time.format(start)}–${endDay}${time.format(end)}`;
}

const wholeNumber = new Intl.NumberFormat("en-US");

/** "95,000 Taka" */
export function formatTaka(amount: number): string {
  return `${wholeNumber.format(amount)} Taka`;
}

const timeWithSeconds = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, timeStyle: "medium" });

/** "21:46:30" in Dhaka time. */
export function formatTime(ts: string): string {
  return timeWithSeconds.format(new Date(ts));
}

/** "1,500" */
export function formatNumber(value: number): string {
  return wholeNumber.format(value);
}

/** "Rahim Uddin" becomes "R•••• U••••". The length is hidden too. */
export function maskName(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => `${Array.from(word)[0]}••••`)
    .join(" ");
}

/** "1 day", "1,500 days" */
export function formatCount(n: number, noun: string): string {
  return `${wholeNumber.format(n)} ${noun}${n === 1 ? "" : "s"}`;
}

/** "30 s", "4 min", "1 h 5 min": the time between two events. */
export function formatGap(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
}

const dateAndTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
});

/** "29 Dec, 01:15" in Dhaka time. */
export function formatDateTime(iso: string): string {
  return dateAndTime.format(new Date(iso));
}

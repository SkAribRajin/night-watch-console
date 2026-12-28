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

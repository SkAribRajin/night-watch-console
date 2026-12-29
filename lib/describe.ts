import { formatTaka } from "./format";
import type { NightEvent } from "./types";
import { plainWords, readable } from "./words";

const byEntry = (mode: string) =>
  mode === "POS" ? "in the shop" : plainWords(mode).toLowerCase();

/** The ways of sending money and of proving who you are, when their code names say little. */
const byRail = (rail: string) => (rail === "INTERNAL" ? "inside this bank" : `by ${rail}`);
const byMethod = (method: string) => `by ${readable(method)}`;

/**
 * One event in plain English, using only its own fields. `accountId` is the account of the case
 * being read, so that a transfer into it reads as money received.
 */
export function describeEvent(event: NightEvent, accountId?: string): string {
  switch (event.type) {
    case "LOGIN":
      return `${event.success ? "Logged in" : "Failed login"} on ${event.device_id} in ${event.geo}`;
    case "SIM_SWAP":
      return "SIM card swapped";
    case "DEVICE_CHANGE":
      return `Device changed from ${event.old_device_id} to ${event.new_device_id}`;
    case "PASSWORD_RESET":
      return `Password reset ${byMethod(event.method)} on ${event.device_id}`;
    case "BENEFICIARY_ADD": {
      const { name, account_id, bank } = event.beneficiary;
      return `Added payee ${name} (${account_id}, ${bank})`;
    }
    case "TRANSFER": {
      const { name, account_id, bank } = event.counterparty;
      const amount = formatTaka(event.amount);
      if (account_id === accountId && event.account_id !== accountId) {
        return `Received ${amount} from ${event.account_id} ${byRail(event.rail)}`;
      }
      return `Sent ${amount} to ${name} (${account_id}, ${bank}) ${byRail(event.rail)} on ${event.device_id} in ${event.geo}`;
    }
    case "MFS_CASHOUT":
      return `Cashed out ${formatTaka(event.amount)} at agent ${event.agent_id} in ${event.geo}`;
    case "CARD_TXN": {
      const { id, category, country } = event.merchant;
      return `Paid ${formatTaka(event.amount)} by card ${event.card_id} to ${id} (${plainWords(category).toLowerCase()}, ${country}), ${byEntry(event.entry_mode)}`;
    }
    case "SALARY_CREDIT":
      return `Received salary of ${formatTaka(event.amount)} from ${event.source}`;
    case "REMITTANCE_IN":
      return `Received remittance of ${formatTaka(event.amount)} from ${event.source_country}`;
  }
}

/** The memo written on an event, or null when it has none. */
export function memoOf(event: NightEvent): string | null {
  return ("memo" in event && event.memo?.trim()) || null;
}

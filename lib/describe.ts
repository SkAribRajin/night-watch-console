import { formatTaka } from "./format";
import type { NightEvent } from "./types";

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
      return `Password reset by ${event.method} on ${event.device_id}`;
    case "BENEFICIARY_ADD": {
      const { name, account_id, bank } = event.beneficiary;
      return `Added payee ${name} (${account_id}, ${bank})`;
    }
    case "TRANSFER": {
      const { name, account_id, bank } = event.counterparty;
      const amount = formatTaka(event.amount);
      if (account_id === accountId && event.account_id !== accountId) {
        return `Received ${amount} from ${event.account_id} by ${event.rail}`;
      }
      return `Sent ${amount} to ${name} (${account_id}, ${bank}) by ${event.rail} on ${event.device_id} in ${event.geo}`;
    }
    case "MFS_CASHOUT":
      return `Cashed out ${formatTaka(event.amount)} at agent ${event.agent_id} in ${event.geo}`;
    case "CARD_TXN": {
      const { id, category, country } = event.merchant;
      return `Paid ${formatTaka(event.amount)} by card ${event.card_id} to ${id} (${category}, ${country}), ${event.entry_mode}`;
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

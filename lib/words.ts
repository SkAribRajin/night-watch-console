import type { Brief, EventType } from "./types";

/*
 * Plain words for what the data and the AI call by code names. For the screen only: the AI and the
 * claim checker keep the original wording.
 */

const EVENT_NAMES: Record<EventType, string> = {
  LOGIN: "Login",
  SIM_SWAP: "SIM swap",
  DEVICE_CHANGE: "Device change",
  PASSWORD_RESET: "Password reset",
  BENEFICIARY_ADD: "New payee added",
  TRANSFER: "Transfer",
  MFS_CASHOUT: "Cash-out at an agent",
  CARD_TXN: "Card payment",
  SALARY_CREDIT: "Salary received",
  REMITTANCE_IN: "Money from abroad",
};

export const eventName = (type: EventType): string => EVENT_NAMES[type];

/** "EXPAT_FAMILY" becomes "Expat family". Works for any code name a night may use. */
export function plainWords(code: string): string {
  const text = code.replaceAll("_", " ").trim().toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A sentence with its code names in plain words: "by SMS_OTP" becomes "by SMS code". */
export const readable = (text: string): string =>
  text.replace(/\b[A-Z]{2,}(?:_[A-Z]+)+\b/g, (code) =>
    code === "SMS_OTP" ? "SMS code" : plainWords(code).toLowerCase(),
  );

export const FAMILY_MEANING: Record<Exclude<Brief["family"], "NONE">, string> = {
  ACCOUNT_TAKEOVER: "Someone else has got into the customer's account and is sending the money.",
  MULE_ACTIVITY: "The account is used to receive money and quickly pass it on, to hide where it came from.",
  SOCIAL_ENGINEERING_SCAM: "The real customer is being tricked into sending the money.",
  CARD_TESTING: "A stolen card is tried with tiny payments before a large one.",
  DORMANT_REACTIVATION: "An account nobody used for a long time is suddenly emptied.",
};

/** Why a signal matters, by signal id: one sentence for someone new to fraud work. */
export const SIGNAL_MEANING: Record<string, string> = {
  sim_swap_recent: "A stolen phone number lets a fraudster receive the customer's security codes.",
  failed_logins_60m: "Several failed logins can mean that someone is guessing the password.",
  password_reset_recent: "Fraudsters reset the password to lock the real customer out.",
  device_change_recent: "The account is now used from another device, perhaps by someone else.",
  beneficiary_added_recent: "Fraudsters add their own account as a payee just before sending money to it.",
  location: "Compares the city of this payment with the customer's home city.",
  payee_status: "Money sent to someone never paid before is harder to trust than to a long-known payee.",
  amount_vs_average: "Compares this payment with what the customer usually spends in a whole month.",
  pass_through: "Money that arrives and leaves again within an hour is typical of a mule account.",
  mfs_agents_90m: "Using several cash agents in a short time is a way to turn stolen money into cash.",
  small_card_tests_10m: "Fraudsters try a stolen card with tiny payments before a large one.",
  foreign_merchant: "The shop is in another country than the customer's bank.",
  dormant: "An account nobody watches is a good target: its owner may not notice.",
  young_account: "Mule accounts are often opened shortly before they are used.",
  elderly: "Scammers on the phone often choose elderly customers.",
  shared_payee: "Different customers paying the same new account may be victims of the same fraudster.",
  other_cases_same_customer: "Look at this customer's cases together: they may be one story.",
};

const RULE_NAME_LENGTH = 44;
/** The usual long way of saying it, after another condition. */
const NEW_PAYEE = /,? and (?:it(?:'s| is) )?(?:a transfer )?to a payee (?:\w+ ){1,3}(?:has|have) never paid before\b/i;

/**
 * A short name for a rule, taken from its own text: the kind of fraud it names, or else its
 * condition. Null when the night has no text for it.
 */
export function ruleName(text: string | null): string | null {
  if (!text?.trim()) return null;
  const kind = /\b(?:hold|block)\b.*?\bas (?:an? )?(.+?)(?= and (?:keep|stop)\b|[.,;]|$)/i.exec(text)?.[1];
  const condition = /^\s*(?:if|when)\s+(?:the\s+)?(.+?)(?:,\s*(?:hold|block|approve|let)\b|$)/i.exec(text)?.[1];
  const name = (kind ?? condition ?? text)
    .trim()
    .replace(NEW_PAYEE, ", new payee")
    .replace(/(?<![\d.,-])\d{4,}(?![\d-])/g, (digits) => Number(digits).toLocaleString("en-US"));
  const short =
    name.length <= RULE_NAME_LENGTH
      ? name
      : `${name.slice(0, RULE_NAME_LENGTH).replace(/\s+\S*$/, "")}…`;
  return short.charAt(0).toUpperCase() + short.slice(1);
}

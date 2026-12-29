import { escapeRegExp } from "./highlight";
import type { Night } from "./types";

/*
 * Hides who the customers are before anything is sent to the AI (hard rule 6), and puts the real
 * values back for display. One mapping per night, so a token means the same thing in every call.
 *
 * Hidden everywhere: customer names and ids, account numbers, card and device ids (a device id can
 * contain the account number, and its form suggests whose it is). Hidden in memos only: single words of a customer's name ("Rahim er taka") and phone or other long numbers.
 * Kept on purpose: outside payee names, because "Prize Claim Office" is itself evidence.
 */

export type Mask = {
  /** Replaces real values in every string of `value`. */
  hide: <T>(value: T) => T;
  /** Replaces tokens in every string of `value` with the real values. */
  restore: <T>(value: T) => T;
};

/** Memos, what the AI wrote about them, and analysts' notes. */
const MEMO_KEYS = new Set(["memo", "phrase", "english_meaning", "explanation", "what_would_confirm", "note"]);
const ID_KEYS = new Set(["id", "account_id", "customer_id", "card_id", "device_id", "old_device_id", "new_device_id"]);

const LETTER_OR_DIGIT = "[\\p{L}\\p{M}\\p{N}]";
const NOT_AFTER_WORD = `(?<!${LETTER_OR_DIGIT})`;
/** A name ends here, or carries a Bangla ending: "Rahimer" is "Rahim's", "রহিমকে" is "to Rahim". */
const NAME_END = `(?=(?:er|r|ke|re|e|ের|র|কে|রে)?(?!${LETTER_OR_DIGIT}))`;
const PHONE_OR_LONG_NUMBER = /(?<!\p{N})(?:\+?(?:88|৮৮)?[0০][1১]\p{Nd}{3}[- ]?\p{Nd}{6}|\+?\p{Nd}{10,})(?!\p{N})/gu;
/** Words of a company's name are ordinary words ("medical"), so only its full name is hidden. */
const COMPANY = /\b(traders?|trading|enterprises?|stores?|shop|ltd|limited|company|co|group|industries|textiles?|agency|pharmacy|medical|hospital|school|college|bank)\b/i;

/** Loaded nights are never modified, so a mask stays valid for as long as its night exists. */
const masks = new WeakMap<Night, Mask>();

export function getMask(night: Night): Mask {
  let mask = masks.get(night);
  if (!mask) masks.set(night, (mask = buildMask(night)));
  return mask;
}

/** Two spellings of the same name: "rahim  uddin" is "Rahim Uddin". */
const normal = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();

function buildMask(night: Night): Mask {
  const nightText = JSON.stringify(night).toUpperCase();
  const realByToken = new Map<string, string>();
  const tokenById = new Map<string, string>();
  const tokenByText = new Map<string, string>();
  const tokenByMemoText = new Map<string, string>();
  /** The customer's own name token, by customer id and by account, for customers who share a name. */
  const nameByOwner = new Map<string, { name: string; token: string }>();

  /** The next number for which none of these tokens already occurs in the night itself. */
  const used = new Map<string, number>();
  const nextNumber = (group: string, prefixes: string[]) => {
    let n = used.get(group) ?? 0;
    do n++;
    while (prefixes.some((prefix) => nightText.includes(`${prefix}-${n}`)));
    used.set(group, n);
    return n;
  };
  const link = (map: Map<string, string>, key: string, real: string, token: string) => {
    if (!key.trim() || map.has(key)) return;
    map.set(key, token);
    realByToken.set(token, real);
  };
  /** Numbers of customers and of accounts at this bank come from one series, so they line up. */
  const nextParty = () => nextNumber("party", ["CUSTOMER", "CUST", "ACC"]);

  for (const { id, name, account_id } of night.customers) {
    const n = nextParty();
    link(tokenById, id, id, `CUST-${n}`);
    link(tokenById, account_id, account_id, `ACC-${n}`);
    link(tokenByText, normal(name), name.trim(), `CUSTOMER-${n}`);
    if (!name.trim()) continue;
    const token = `CUSTOMER-${n}`;
    realByToken.set(token, name.trim());
    for (const owner of [id, account_id]) {
      if (!nameByOwner.has(owner)) nameByOwner.set(owner, { name: normal(name), token });
    }
  }

  const hideId = (id: string, token: () => string) => {
    if (!tokenById.has(id)) link(tokenById, id, id, token());
  };
  for (const event of night.events) {
    hideId(event.customer.id, () => `CUST-${nextParty()}`);
    if ("account_id" in event) hideId(event.account_id, () => `ACC-${nextParty()}`);
    if ("card_id" in event) hideId(event.card_id, () => `CARD-${nextNumber("card", ["CARD"])}`);
    const devices = [
      "old_device_id" in event && event.old_device_id,
      "new_device_id" in event && event.new_device_id,
      "device_id" in event && event.device_id,
    ];
    for (const device of devices) {
      if (device) hideId(device, () => `DEV-${nextNumber("device", ["DEV"])}`);
    }
  }
  // Payees come last: by now every account that belongs to this bank is known.
  for (const event of night.events) {
    const payee =
      event.type === "TRANSFER"
        ? event.counterparty
        : event.type === "BENEFICIARY_ADD"
          ? event.beneficiary
          : null;
    if (!payee) continue;
    const isOurs =
      /^A-/i.test(payee.account_id) || (event.type === "TRANSFER" && event.rail === "INTERNAL");
    hideId(payee.account_id, () =>
      isOurs ? `ACC-${nextParty()}` : `EXT-${nextNumber("ext", ["EXT"])}`,
    );
  }

  const words = night.customers
    .filter(({ name }) => !COMPANY.test(name))
    .flatMap(({ name }) => name.split(/[\s.]+/))
    .filter((word) => Array.from(word).length >= 3);
  for (const word of words) {
    if (tokenByMemoText.has(normal(word))) continue;
    link(tokenByMemoText, normal(word), word, `PERSON-${nextNumber("person", ["PERSON"])}`);
  }
  const numbers = night.events.flatMap((event) =>
    "memo" in event ? (event.memo?.match(PHONE_OR_LONG_NUMBER) ?? []) : [],
  );
  for (const number of numbers) {
    if (tokenByMemoText.has(normal(number))) continue;
    link(tokenByMemoText, normal(number), number, `NUMBER-${nextNumber("number", ["NUMBER"])}`);
  }

  // An id such as "5" would also match times and amounts, so inside a text only clear ids count.
  const idsInText = [...tokenById.keys()].filter((id) => /\p{L}/u.test(id) || id.length >= 6);
  for (const id of idsInText) {
    if (!tokenByText.has(normal(id))) tokenByText.set(normal(id), tokenById.get(id)!);
  }
  const isId = new Set(idsInText.map(normal));
  const source = (text: string) => {
    const end = isId.has(text) ? "(?!\\p{N})" : /^[+\p{N}]/u.test(text) ? "(?!\\p{N})" : NAME_END;
    return `${NOT_AFTER_WORD}${text.split(" ").map(escapeRegExp).join("\\s+")}${end}`;
  };
  const matcher = (texts: string[]) =>
    texts.length === 0
      ? null
      : new RegExp(texts.sort((a, b) => b.length - a.length).map(source).join("|"), "giu");
  const anywhere = matcher([...tokenByText.keys()]);
  const inMemos = matcher([...new Set([...tokenByText.keys(), ...tokenByMemoText.keys()])]);
  const tokens = [...realByToken.keys()].map(escapeRegExp).join("|");
  const anyToken = tokens && new RegExp(`${NOT_AFTER_WORD}(?:${tokens})(?!\\p{N})`, "giu");

  const hideText = (text: string, key: string) => {
    const pattern = MEMO_KEYS.has(key) ? inMemos : anywhere;
    const hidden = pattern
      ? text.replace(pattern, (found) => {
          const known = normal(found);
          return tokenByText.get(known) ?? tokenByMemoText.get(known) ?? "HIDDEN";
        })
      : text;
    // A number an analyst typed in a note is not in the night, so it has no token to restore.
    return key === "note" ? hidden.replace(PHONE_OR_LONG_NUMBER, "HIDDEN-NUMBER") : hidden;
  };

  return {
    hide: (value) =>
      mapStrings(value, (text, key, parent) => {
        const byId = ID_KEYS.has(key) && tokenById.get(text);
        if (byId) return byId;
        if (key === "name") {
          const owner = nameByOwner.get(String(parent.account_id ?? parent.id));
          if (owner?.name === normal(text)) return owner.token;
        }
        return hideText(text, key);
      }),
    restore: (value) =>
      mapStrings(value, (text) =>
        anyToken ? text.replace(anyToken, (token) => realByToken.get(token.toUpperCase())!) : text,
      ),
  };
}

type Parent = Record<string, unknown>;

/** Copies plain data, changing every string in it. The items of a list keep the list's key. */
function mapStrings<T>(value: T, change: (text: string, key: string, parent: Parent) => string): T {
  const walk = (at: unknown, key: string, parent: Parent): unknown => {
    if (typeof at === "string") return change(at, key, parent);
    if (Array.isArray(at)) return at.map((item) => walk(item, key, parent));
    if (typeof at !== "object" || at === null) return at;
    return Object.fromEntries(
      Object.entries(at).map(([name, item]) => [name, walk(item, name, at as Parent)]),
    );
  };
  return walk(value, "", {}) as T;
}

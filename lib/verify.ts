import type { BriefInput } from "./ai/input";
import { formatCount, formatTime } from "./format";
import type { Brief } from "./types";

/*
 * The claim checker (spec section 8). It compares a brief with the exact input the AI was given,
 * both still masked. It checks what code can check: event numbers, ids, figures, times, counts,
 * device claims and contradictions. Whether a sentence argues well is left to the analyst.
 */

/** where: "summary", "reasons.0", "next_action", or "verdict". text: the sentence to underline. */
export type Issue = { where: string; text: string; problem: string };
export type Verification = { status: "verified" | "warnings"; issues: Issue[] };

export function verifyBrief(brief: Brief, input: BriefInput): Verification {
  const evidence = collectEvidence(input, eventsOf(input));
  const issues: Issue[] = [];
  const add = (where: string, text: string, problem: string) => {
    const isKnown = issues.some(
      (issue) => issue.where === where && issue.text === text && issue.problem === problem,
    );
    if (!isKnown) issues.push({ where, text, problem });
  };
  const check = (where: string, text: string, isClaim: boolean) => {
    for (const sentence of splitSentences(text)) {
      for (const problem of checkSentence(sentence, evidence, isClaim)) add(where, sentence, problem);
    }
  };

  check("summary", brief.summary, true);
  for (const list of ["reasons", "counter_evidence"] as const) {
    brief[list].forEach(({ text, seqs }, i) => {
      const where = `${list}.${i}`;
      check(where, text, true);
      if (seqs.length === 0) add(where, text, "cites no event");
      for (const seq of seqs) {
        if (!evidence.seqs.has(seq)) add(where, text, `cites event ${seq}, which is not in this case`);
      }
    });
  }
  // Advice and open questions are not claims, but they must not name things that do not exist.
  brief.unknowns.forEach((text, i) => check(`unknowns.${i}`, text, false));
  check("next_action", brief.next_action, false);

  if (brief.reasons.length === 0) add("verdict", "", "The verdict comes without a reason");
  if (brief.verdict === "FRAUD" && brief.family === "NONE") {
    add("verdict", "", "The verdict is FRAUD, but no kind of fraud is named");
  }
  if (brief.verdict === "LEGIT") {
    if (brief.family !== "NONE") {
      const family = brief.family.replaceAll("_", " ");
      add("verdict", "", `The verdict is LEGIT, but the brief names ${family}`);
    }
    const said = [...brief.reasons, ...brief.counter_evidence].map(({ text }) => text).join("\n");
    for (const { id, severity, label } of input.signals) {
      if (severity === "high" && !mentions(said, id)) {
        add("verdict", "", `High signal not addressed: ${label}`);
      }
    }
  }

  const { signals = [] } = input.memo_reading ?? {};
  const memo = plain(String(input.held_event.memo ?? ""));
  for (const { phrase } of signals) {
    if (!memo.includes(plain(phrase))) {
      add("verdict", "", `The flagged phrase “${phrase}” is not in the memo`);
    }
  }
  return { status: issues.length === 0 ? "verified" : "warnings", issues };
}

/** Amounts and ids in a text, such as a call script, that the input does not contain. */
export function findInvented(text: string, input: BriefInput): string[] {
  return findProblems(text, input, eventsOf(input), false);
}

/** Checks a text against any masked input. isClaim: also check figures other than money. */
export function findProblems(
  text: string,
  input: object,
  events: EvidenceEvent[],
  isClaim: boolean,
): string[] {
  const evidence = collectEvidence(input, events);
  return [
    ...new Set(splitSentences(text).flatMap((sentence) => checkSentence(sentence, evidence, isClaim))),
  ];
}

/** The event numbers a brief may cite: every one of them has a row on the case page. */
export function knownSeqs(input: BriefInput): Set<number> {
  return new Set(eventsOf(input).map(({ seq }) => seq));
}

/** An event as the AI receives it. */
type EvidenceEvent = { seq: number; type: string; ts: string; [field: string]: unknown };

const eventsOf = ({ held_event, timeline, related_events }: BriefInput): EvidenceEvent[] => [
  ...new Map(
    [...timeline, ...related_events, held_event].map((event) => [event.seq, event]),
  ).values(),
];

export function splitSentences(text: string): string[] {
  return text.split(/(?<=[.!?।])\s+/).filter((sentence) => sentence.trim() !== "");
}

const plain = (text: string) => text.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

/** Words that show a high signal was dealt with, by signal id. */
export const SIGNAL_WORDS: Record<string, RegExp> = {
  sim_swap_recent: /\bsim\b/i,
  failed_logins_60m: /fail\w*[\s\S]*log-?\s?in|log-?\s?in[\s\S]*fail/i,
  password_reset_recent: /password/i,
  device_change_recent: /device/i,
  beneficiary_added_recent: /beneficiary|payee[\s\S]*\badded|\badded[\s\S]*payee/i,
  amount_vs_average: /average|\d\s?%|percent|\b(?:usual|typical|normal|monthly)\b/i,
  pass_through: /pass(?:ed|es|ing)?[\s-]*(?:through|on)|forward|receiv|incoming|remittance|sent out/i,
  mfs_agents_90m: /agents?\b/i,
  small_card_tests_10m: /small|card (?:payment|charge|transaction|test)|\btest/i,
  dormant: /dormant|inactiv|not (?:been )?(?:used|active)/i,
  shared_payee: /shared|same payee|(?:other|another|different) customers?|also paid/i,
};

function mentions(text: string, signalId: string): boolean {
  return text.includes(signalId) || (SIGNAL_WORDS[signalId]?.test(text) ?? false);
}

/* ---- Reading figures out of a text ---- */

type Unit = "taka" | "percent" | "second" | "minute" | "hour" | "day" | "month" | "year" | "times";
type Figure = { value: number; unit: Unit | null; shown: string; isWord: boolean; after: string };

const UNITS: [Unit, RegExp][] = [
  ["taka", /^(?:taka|tk|bdt)\b|^৳|^টাকা/i],
  ["percent", /^%|^(?:percent|per cent)\b/i],
  ["second", /^(?:seconds?|secs?)\b/i],
  ["minute", /^(?:minutes?|mins?)\b/i],
  ["hour", /^(?:hours?|hrs?)\b/i],
  ["day", /^days?\b/i],
  ["month", /^months?\b/i],
  ["year", /^(?:years?|yrs?)\b/i],
  ["times", /^(?:times|x|fold)\b/i],
];
const SCALES: [RegExp, number][] = [
  [/^k\b/i, 1e3],
  [/^\s?thousand\b/i, 1e3],
  [/^\s?(?:lakhs?|lacs?)\b/i, 1e5],
  [/^\s?million\b/i, 1e6],
  [/^\s?crores?\b/i, 1e7],
];
const NUMBER_WORDS = "two three four five six seven eight nine ten eleven twelve".split(" ");
const NUMBER = new RegExp(`\\d[\\d,]*(?:\\.\\d+)?|\\b(?:${NUMBER_WORDS.join("|")})\\b`, "gi");
/** 95,000 and the South Asian 1,50,000. Anything else with commas is a list, such as 5,6,8. */
const GROUPED = /^\d{1,3}(?:,\d{2,3})*,\d{3}(?:\.\d+)?$/;

function readFigures(text: string): Figure[] {
  return [...text.matchAll(NUMBER)].flatMap((match): Figure[] => {
    const raw = match[0].replace(/,+$/, "");
    let after = text.slice(match.index + raw.length);
    if (raw.includes(",") && !GROUPED.test(raw)) {
      return raw.split(",").filter(Boolean).map((part) => ({
        value: Number(part), unit: null, shown: part, isWord: false, after: "",
      }));
    }
    const word = NUMBER_WORDS.indexOf(raw.toLowerCase());
    let value = word >= 0 ? word + 2 : Number(raw.replaceAll(",", ""));
    let shown = raw;
    const scale = SCALES.find(([pattern]) => pattern.test(after));
    if (scale) {
      const [name] = scale[0].exec(after)!;
      value = Math.round(value * scale[1] * 100) / 100;
      shown += name;
      after = after.slice(name.length);
    }
    const rest = after.replace(/^[\s-]+/, "");
    let unit = UNITS.find(([, pattern]) => pattern.test(rest));
    if (unit) shown += after.slice(0, after.length - rest.length) + unit[1].exec(rest)![0];
    // "BDT 95,000", but not the Taka of "68,000 Taka 3 minutes later".
    else if (/(?<!\d\s?)(?:\b(?:taka|tk|bdt)\.?|৳)\s?$/i.test(text.slice(0, match.index))) unit = UNITS[0];
    return [{ value, unit: unit?.[0] ?? null, shown, isWord: word >= 0, after: rest }];
  });
}

/** Western digits, and "2026-12-31T21:18:00+06:00" as a separate date and time. */
function tidy(text: string): string {
  return text
    .replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6))
    .replace(/[\u2010-\u2012]/g, "-")
    .replace(
      /(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2})?)(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?/g,
      "$1 $2",
    );
}

/** Words such as AG-17, D-x91 or failed_logins_60m. */
const ID = /(?<![\p{L}\p{M}\p{N}])\p{L}[\p{L}\p{M}\p{N}]*(?:[-_][\p{L}\p{M}\p{N}]+)+/gu;
const hasDigit = (text: string) => /\d/.test(text);

/* ---- The evidence: every value found in the input ---- */

type Counted = "failed login" | "cash-out" | "agent" | "transfer" | "card payment";

type Evidence = {
  seqs: Set<number>;
  ids: Set<string>;
  dates: Set<string>;
  /** "21:18" and "21:18:00" */
  times: Set<string>;
  numbers: Set<number>;
  byUnit: Record<Unit, Set<number>>;
  counts: Record<Counted, number>;
  hasDeviceChange: boolean;
};

function collectEvidence(input: object, events: EvidenceEvent[]): Evidence {
  const evidence: Evidence = {
    seqs: new Set(events.map(({ seq }) => seq)),
    ids: new Set(),
    dates: new Set(),
    times: new Set(),
    numbers: new Set(),
    byUnit: {
      taka: new Set(), percent: new Set(), second: new Set(), minute: new Set(), hour: new Set(),
      day: new Set(), month: new Set(), year: new Set(), times: new Set(),
    },
    counts: { "failed login": 0, "cash-out": 0, agent: 0, transfer: 0, "card payment": 0 },
    hasDeviceChange: false,
  };
  const { numbers, byUnit, counts } = evidence;

  const readText = (text: string) => {
    let rest = tidy(text).replace(ID, (id) => {
      if (!hasDigit(id)) return id;
      evidence.ids.add(id.toLowerCase());
      return " ";
    });
    rest = rest.replace(ISO_DATE, (date) => {
      evidence.dates.add(date);
      for (const part of date.split("-")) numbers.add(Number(part));
      return " ";
    });
    rest = rest.replace(CLOCK, (time, hour, minute, second) => {
      evidence.times.add(`${hour.padStart(2, "0")}:${minute}`);
      evidence.times.add(`${hour.padStart(2, "0")}:${minute}:${second ?? "00"}`);
      for (const part of [hour, minute, second ?? 0]) numbers.add(Number(part));
      return " ";
    });
    for (const { value, unit, isWord } of readFigures(rest)) {
      if (isWord && !unit) continue;
      numbers.add(value);
      if (unit) byUnit[unit].add(value);
    }
  };
  const walk = (value: unknown, key: string) => {
    // Corrections describe other cases: their figures prove nothing about this one.
    if (key === "analyst_corrections") return;
    if (typeof value === "string") {
      readText(value);
      // The page shows Dhaka time, whatever offset the file uses.
      if (key === "ts") readText(formatTime(value));
    } else if (typeof value === "number") {
      numbers.add(value);
      if (/^(?:amount|avg_monthly_out|money_in|money_out)$/.test(key)) byUnit.taka.add(value);
      if (key.endsWith("_days")) byUnit.day.add(value);
    } else if (typeof value === "object" && value !== null) {
      for (const [name, item] of Object.entries(value)) walk(item, Array.isArray(value) ? key : name);
    }
  };
  walk(input, "");

  const agents = new Set<unknown>();
  for (const event of events) {
    if (event.type === "LOGIN" && event.success === false) counts["failed login"]++;
    if (event.type === "MFS_CASHOUT") {
      counts["cash-out"]++;
      agents.add(event.agent_id);
    }
    if (event.type === "TRANSFER") counts.transfer++;
    if (event.type === "CARD_TXN") counts["card payment"]++;
    if (event.type === "DEVICE_CHANGE") evidence.hasDeviceChange = true;
  }
  counts.agent = agents.size;

  // Durations the AI may state although no signal does: the time between two events it was given,
  // an account's age in months or years, and "3 times the average" for 316%.
  const addRounded = (unit: Unit, value: number) => {
    byUnit[unit].add(Math.floor(value));
    byUnit[unit].add(Math.round(value));
  };
  const moments = events.map(({ ts }) => Date.parse(ts));
  for (const a of moments) {
    for (const b of moments) {
      if (b <= a) continue;
      byUnit.second.add((b - a) / 1000);
      addRounded("minute", (b - a) / 60_000);
      addRounded("hour", (b - a) / 3_600_000);
    }
  }
  for (const minutes of [...byUnit.minute]) if (minutes % 60 === 0) byUnit.hour.add(minutes / 60);
  for (const days of byUnit.day) {
    addRounded("month", days / 30.4);
    addRounded("year", days / 365.25);
    byUnit.year.add(Math.round(days / 36.525) / 10);
  }
  for (const percent of byUnit.percent) {
    addRounded("times", percent / 100);
    byUnit.times.add(Math.round(percent / 10) / 10);
    byUnit.times.add(Math.floor(percent / 10) / 10);
  }
  return evidence;
}

/* ---- Checking one sentence ---- */

const ISO_DATE = /\b\d{4}-\d{2}-\d{2}\b/g;
const CLOCK = /(?<!\d)(\d{1,2}):(\d{2})(?::(\d{2}))?(?!\d)(?:\s?([ap])\.?m\b\.?)?/gi;
const HOUR_ONLY = /(?<![\d,.])(\d{1,2})\s?([ap])\.?m\b\.?/gi;
/** "seq 5", "seqs 5, 6 and 8", "events 5-8", "#5" */
const EVENT_NUMBERS =
  /(\bseqs?\b\.?|\bevents?\b|#)(\s*#?\d+(?:(?:\s*(?:,|&|-|–|\band\b|\bto\b)\s*)+#?\d+(?![\d,]*\d*\s*(?:%|taka|minutes?|days?)))*)/gi;
const ADJECTIVES =
  "(?:(?:recent|prior|previous|earlier|consecutive|successive|separate|different|distinct|other|more|rapid|quick|small|mfs|online)[\\s-]+)*";
const COUNTED: [Counted, RegExp][] = [
  ["failed login", new RegExp(`^${ADJECTIVES}(?:failed\\s+(?:log|sign)-?\\s?ins?|(?:log|sign)-?\\s?in failures?)`, "i")],
  ["cash-out", new RegExp(`^${ADJECTIVES}cash-?\\s?outs?\\b`, "i")],
  ["agent", new RegExp(`^${ADJECTIVES}agents?\\b`, "i")],
  ["transfer", new RegExp(`^${ADJECTIVES}transfers?\\b`, "i")],
  ["card payment", new RegExp(`^${ADJECTIVES}card (?:payment|charge|transaction)s?\\b`, "i")],
];
/** Nothing in a night says which devices a customer used before it. */
const DEVICE_HISTORY =
  /\b(?:usual|known|regular|trusted|familiar|recogni[sz]ed|registered|normal|home|own|established|long-used) device\b/i;
const NEW_DEVICE =
  /(?<!\b(?:no|any|a possible|whether the) )\b(?:new|unknown|unfamiliar|unrecogni[sz]ed|unusual|different|unregistered) device\b(?! history)/i;

/** isClaim is false for advice and open questions, where only ids and money are checked. */
function checkSentence(sentence: string, evidence: Evidence, isClaim: boolean): string[] {
  const { seqs, ids, dates, times, numbers, byUnit, counts } = evidence;
  const problems: string[] = [];
  /** Stands for a part that has been checked, and keeps its neighbours apart. */
  const DONE = " ; ";

  let rest = tidy(sentence).replace(ID, (id) => {
    if (!hasDigit(id)) return id;
    if (ids.has(id.toLowerCase())) return DONE;
    if (!/^[A-Z]+-[A-Za-z]{0,3}\d+[a-z]?$/.test(id)) return id; // "mid-2024" is a date, not an id
    problems.push(`${id} is not in the data`);
    return DONE;
  });
  rest = rest.replace(ISO_DATE, (date) => {
    if (isClaim && !dates.has(date)) problems.push(`the date ${date} is not in the data`);
    return DONE;
  });
  rest = rest.replace(CLOCK, (time, hour, minute, second, half) => {
    const seconds = second ? `:${second}` : "";
    const written = [half ? to24(Number(hour), half) : Number(hour)];
    if (!half && written[0] < 12) written.push(written[0] + 12); // "9:18" in the evening
    const isKnown = written.some((h) => times.has(`${pad(h)}:${minute}${seconds}`));
    if (isClaim && !isKnown) problems.push(`the time ${time.trim()} is not in the data`);
    return DONE;
  });
  rest = rest.replace(HOUR_ONLY, (time, hour, half) => {
    const start = `${pad(to24(Number(hour), half))}:`;
    const isKnown = [...times].some((known) => known.startsWith(start));
    if (isClaim && !isKnown) problems.push(`the time ${time.trim()} is not in the data`);
    return DONE;
  });
  rest = rest.replace(EVENT_NUMBERS, (all, word: string, list: string) => {
    const isSeq = /^seq/i.test(word);
    // "event 5" and "#5" can mean other things, so an unknown one is checked as a plain number.
    const left = list.replace(/\d+/g, (number) => {
      if (seqs.has(Number(number))) return DONE;
      if (!isSeq) return number;
      problems.push(`event ${number} is not in this case`);
      return DONE;
    });
    return `${DONE}${left}`;
  });

  for (const { value, unit, shown, isWord, after } of readFigures(rest)) {
    if (!isClaim && unit !== "taka") continue;
    const counted = unit ? undefined : COUNTED.find(([, pattern]) => pattern.test(after));
    if (counted) {
      const [noun] = counted;
      if (value > counts[noun]) {
        problems.push(`says ${shown}, but the data shows ${formatCount(counts[noun], noun)}`);
      }
      continue;
    }
    if (isWord && !unit) continue; // "the two accounts" is wording, not a figure
    if (!isSupported(value, unit, after)) problems.push(`“${shown.trim()}” is not in the data`);
  }

  function isSupported(value: number, unit: Unit | null, after: string): boolean {
    if (!unit) return numbers.has(value);
    if (unit === "percent") {
      const isDifference = /^(?:%|percent|per cent)\s*(?:above|higher|more|greater|over)\b/i.test(after);
      return [...byUnit.percent].some(
        (known) =>
          Math.abs(known - value) <= 1 || (isDifference && Math.abs(known - 100 - value) <= 1),
      );
    }
    // "failed 2 times" is a count; "7 times the average" and "7x" are multiples.
    const isCount = /^times\b(?!\s+(?:the|his|her|their|its|more|higher|larger|greater|as|average|normal|usual|monthly)\b)/i;
    if (unit === "times" && isCount.test(after) && numbers.has(value)) return true;
    return byUnit[unit].has(value);
  }

  if (isClaim) {
    if (DEVICE_HISTORY.test(sentence) || (!evidence.hasDeviceChange && NEW_DEVICE.test(sentence))) {
      problems.push("devices used before tonight are not in the data, so nobody can tell whether this one is new or usual");
    }
  }
  return problems;
}

const pad = (n: number) => String(n).padStart(2, "0");
const to24 = (hour: number, half: string) => (hour % 12) + (half.toLowerCase() === "p" ? 12 : 0);

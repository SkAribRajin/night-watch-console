import { z } from "zod";
import { briefSchema, memoReadingSchema, signalSchema } from "./types";
import { splitSentences } from "./verify";

/*
 * What to say to a customer whose payment is on hold. Code, not the AI, makes sure that a script
 * warns about OTP, PIN and password, and never asks for them.
 */

/** Stands for the analyst's own name, which the AI is not told. */
export const ANALYST_TOKEN = "[NAME]";

const SECRETS = [/\botp\b|ওটিপি/i, /\bpins?\b|পিন/i, /password|পাস(?:ও|ো)/i];
/** Whole words only: "আপনার" (your) contains the letters of "না" (no). */
const NEGATION = new RegExp(
  "\\b(?:never|not|no|don't|won't|doesn't|cannot|can't)\\b" +
    "|(?<![\\p{L}\\p{M}])(?:না|নেই|নয়|কখনো|কখনও|কখনোই|কখনওই)(?![\\p{L}\\p{M}])".normalize("NFC"),
  "iu",
);
/** "Has anyone asked for your PIN?" is a good question. */
const ABOUT_OTHERS = /\b(?:anyone|anybody|someone|somebody|caller)\b|কেউ|কারো|কাউকে/i;

/** Names every secret, always as something not to share. */
function warnsAboutSecrets(text: string): boolean {
  return SECRETS.every((secret) => secret.test(text)) && neverAsksForSecrets(text);
}

function neverAsksForSecrets(text: string): boolean {
  return splitSentences(text.normalize("NFC").replaceAll("’", "'"))
    .filter((sentence) => SECRETS.some((secret) => secret.test(sentence)))
    .every((sentence) => NEGATION.test(sentence) || ABOUT_OTHERS.test(sentence));
}

export const callScriptSchema = z.object({
  script_bn: z
    .string()
    .describe("The whole call in simple Bangla, in Bangla script")
    .refine((text) => /[\u0980-\u09FF]{2}/.test(text), "not in Bangla script")
    .refine(warnsAboutSecrets, "must say the bank never asks for an OTP, PIN or password"),
  script_en: z
    .string()
    .describe("The same call in English")
    .refine(warnsAboutSecrets, "must say the bank never asks for an OTP, PIN or password"),
  questions: z
    .array(z.string().refine(neverAsksForSecrets, "asks for a secret"))
    .min(1)
    .describe("Questions for the customer, in English"),
  never_ask: z.array(z.string()).describe("What the analyst must never ask for, in English"),
});

export type CallScript = z.infer<typeof callScriptSchema>;

/** Everything the script may rely on, masked. */
export const callScriptInputSchema = z.strictObject({
  brief: briefSchema,
  signals: z.array(signalSchema),
  memo_reading: memoReadingSchema.nullable(),
});

export type CallScriptInput = z.infer<typeof callScriptInputSchema>;

/** Used when the AI is unavailable: it fits any payment on hold. */
export const STANDARD_SCRIPT: CallScript = {
  script_bn: `শুভ সন্ধ্যা। আমি বাইট সিটি ব্যাংক থেকে ${ANALYST_TOKEN} বলছি। আপনার নিরাপত্তার জন্য আপনার একটি লেনদেন আমরা কিছু সময়ের জন্য থামিয়ে রেখেছি। আপনি কোনো ভুল করেননি, আমরা শুধু নিশ্চিত হতে চাই যে সব ঠিক আছে।

এই লেনদেনটি কি আপনি নিজে করেছেন? কেউ কি আপনাকে টাকা পাঠাতে বা তুলতে বলেছে? কেউ কি আপনাকে তাড়াতাড়ি করতে বলেছে?

কেউ ফোনে টাকা চাইলে ফোনটি কেটে দিন, তারপর ব্যাংকের নম্বরে নিজে ফোন করুন। মনে রাখবেন, ব্যাংক কখনো আপনার ওটিপি, পিন বা পাসওয়ার্ড জানতে চায় না। এগুলো কাউকে বলবেন না। সময় দেওয়ার জন্য ধন্যবাদ।`,
  script_en: `Good evening. This is ${ANALYST_TOKEN} from Byte City Bank. For your safety, we have paused one of your transactions for a short time. You have done nothing wrong; we only want to be sure that everything is all right.

Did you make this transaction yourself? Did anyone tell you to send or withdraw money? Did anyone tell you to hurry?

If someone asks for money on the phone, hang up, and then call the bank's number yourself. Please remember: the bank will never ask for your OTP, PIN or password. Do not tell them to anyone. Thank you for your time.`,
  questions: [
    "Did you make this transaction yourself?",
    "Did anyone tell you to send or withdraw money?",
    "Did anyone tell you to hurry, or to keep it secret?",
  ],
  never_ask: ["OTP", "PIN", "Password"],
};

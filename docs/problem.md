# MOCK FINAL A: NIGHT WATCH CONSOLE

*Practice problem written by our team in the style of the organisers. Not the real final.*

**Time: 6 hours. Deliverables: GitHub repo, hosted live link, 5-minute live demo.**

---

## 1. The scenario

The night after Mission 01. Night Watch now enforces the risk desk's rules on every event, and it works:
hundreds of transactions are being **HELD** for the analysts. That is the new problem.

The analyst team at Byte City Bank has **three people** on the night shift and a queue that never ends.
Each held transaction comes with raw events, a customer profile, a memo written in Bangla, Banglish or
English, and the rule that held it. An analyst needs about **6 minutes** per case to read everything and
decide **FRAUD** or **LEGIT**. Fraudsters know this and time their attacks for when the queue is longest.

At the same time, the risk desk keeps rewriting rules in English, and nobody can tell what a new rule
will catch before it goes live.

Build **Night Watch Console**: a web app for the analysts and the risk desk, with AI at its core.

## 2. What you are building

### Core (must have)

1. **Case queue.** Load a night of events (`data/night-42.json`). Show every held transaction as a case,
   with customer, amount, rule that held it and current status.
2. **AI case brief.** Opening a case shows an AI-written brief in plain language:
   - what happened, in order (a short timeline built from the customer's earlier events that night);
   - which risk signals are present (for example: SIM swap 12 minutes before, new payee, memo mentions a
     prize, amount is 5x the monthly average);
   - a **suggested verdict** (FRAUD / LEGIT / NEED_MORE_INFO) with a confidence level and the reasons;
   - the brief must cite the events it used (seq numbers), so the analyst can check it.
3. **Verdict.** The analyst accepts or overrides the suggestion. Record verdict, who, when, and an
   optional note. The queue updates.
4. **Memo understanding.** Memos come in Bangla, Banglish and English. The AI must read them and say
   whether they look like social engineering (e.g. "lottery jitechen", "boss urgent", "ammu hospital").
   Show the memo, its English meaning and the flag.

### Advanced (pick at least one)

5. **Rule playground.** The risk desk types a rule in English ("hold any transfer of 20000 Taka or more
   to a new payee within 30 minutes of a SIM swap"). The app turns it into an exact, readable rule,
   shows it back for confirmation, and **backtests** it on the night: how many events it would catch,
   which of them were confirmed fraud, and how many honest customers it would stop.
6. **Mule chain view.** Detect money moving through several accounts quickly (A -> B -> C within an
   hour) and draw it as a graph, with an AI-written narrative of the chain.
7. **Shift report.** One click: an end-of-night report for management: cases handled, Taka protected,
   main attack patterns, and recommendations, written by the AI from the actual data.
8. **Ask the night.** A chat box where the analyst asks questions in English or Banglish ("aaj rate
   kotogula SIM swap er por transfer hoyeche?") and gets answers grounded in the data.

### Constraints

- The AI's numbers must come from the data. **Never invent a fact.** If the data does not say it, the
  app must say "unknown". Judges will check a brief against the raw events.
- An AI failure must not break the app: show the raw case and let the analyst decide by hand.
- Do not hard-code answers for the sample data. Judges may load a **different night** with the same
  format during the demo.

## 3. Data

`data/night-42.json` contains:

- `customers`: profile of each customer (segment, age band, home city, average monthly outgoing).
- `events`: the night's events in seq order (LOGIN, SIM_SWAP, DEVICE_CHANGE, PASSWORD_RESET,
  BENEFICIARY_ADD, TRANSFER, MFS_CASHOUT, CARD_TXN, SALARY_CREDIT, REMITTANCE_IN), same fields as
  Mission 01.
- `held`: the transactions Night Watch held, with the rule id and the rule's English text.
- `rules`: the live ruleset in English.
- `truth`: the real answer for each held case (FRAUD / LEGIT). **Hide this from your app**; use it only
  to measure how good your suggestions are (and show that score in the demo if you like).

## 4. How it will be judged (mock rubric, 100 points)

| Criterion | Points | What judges look for |
| --------- | ------ | -------------------- |
| AI at the core | 25 | AI does the real work (briefs, memo reading, rule translation), several steps, not one call |
| Correctness and trust | 20 | Briefs match the data, cite events, say "unknown" when needed; suggestions mostly right |
| Working demo | 20 | Live link works, core flow end to end, no crash, handles a new data file |
| Usefulness for analysts | 15 | Saves real time; clear UI; a case can be decided in under a minute |
| Advanced feature | 10 | At least one of 5-8 done well |
| Presentation and Q&A | 10 | Clear 5-minute story; every member can explain their part |

## 5. Submission

- New GitHub repo, commits throughout the day, README with setup, run instructions, tech stack,
  AI models and tools used, credits.
- Hosted live link.
- 5-minute live demo + 3 minutes of questions.

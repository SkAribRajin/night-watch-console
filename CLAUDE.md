# Night Watch Console

Full spec: `docs/BUILD_SPEC.md`, built one phase at a time. Problem statement: `docs/problem.md`.
"Section N" below means a section of the spec, counting its `##` headings from 1.

## Hard rules
1. NO HARD-CODED RESULTS. Every number, list and label on screen is computed from the loaded night.
   Never special-case a case id, seq, account or customer from night-42. The app must work unchanged
   on any night in the same format (we test with data/night-43.json).
2. TRUTH IS QUARANTINED. When a night loads, its `truth` field is removed from the night object and
   kept in a separate store. Only lib/eval.ts may import that store. Truth never reaches an AI prompt,
   the case pages, the queue or the network view.
3. CODE COMPUTES FACTS, AI EXPLAINS THEM. lib/signals.ts and lib/graph.ts compute every fact with
   evidence seq numbers. AI prompts receive these facts and the masked timeline, never the raw night.
   The AI may weigh, explain and judge; it may not state a fact that is not in its input.
   If something is not in the data (for example whether a device was ever used before tonight), the
   answer is "unknown".
4. EVERY AI OUTPUT IS JSON, VALIDATED. Use zod schemas. Invalid output = one retry, then fallback.
5. THE APP WORKS WITHOUT AI. Every AI call has a 20-second timeout. On failure the UI shows
   "AI unavailable: decide from the evidence", and the timeline and signals stay fully usable.
6. MASK BEFORE AI. lib/mask.ts replaces names and account ids before every AI call and restores them
   in the response before display.
7. BANGLA WORKS END TO END. UTF-8 everywhere; memos rendered with the Noto Sans Bengali font.
8. SMALL, SAFE CHANGES. Work only on the current phase. Do not rewrite files that work unless asked.
   After each phase: run `npm run build` and `npm run test`, list changed files, explain them in
   simple words, and say what to click to verify.
9. NO SECRETS IN GIT. API keys only in .env.local and in Vercel's environment variables.

## Stack and folder structure

Use one Next.js project deployed on Vercel. The browser holds the loaded night and the decisions. The server only calls the AI, so the API key never reaches the browser.

| Part | Choice |
| --- | --- |
| Framework | Next.js (App Router), TypeScript, strict mode |
| UI | Tailwind CSS, shadcn/ui, lucide-react icons, Noto Sans Bengali via `next/font` |
| AI | Vercel AI SDK (`ai` package) with `generateObject` and zod schemas; the `@ai-sdk/google` provider with Gemini 3.8 Flash (`gemini-3.8-flash`, free tier) |
| Graph | React Flow (`@xyflow/react`) |
| State | Zustand, saved to `localStorage` |
| Tests | vitest |
| Hosting | Vercel, deployed from GitHub on every push |

**Environment variables** (`.env.local` locally, the Vercel dashboard in production): `AI_MODEL` (the model id), `AI_FALLBACK_MODEL` (optional, the faster backup model), `GOOGLE_GENERATIVE_AI_API_KEY`, and `AI_COST_INPUT_PER_1M` and `AI_COST_OUTPUT_PER_1M` (optional, US dollars per million tokens, for the cost display). Commit a `.env.example` with placeholder values.

**Folder structure:**

```text
app/
  page.tsx                  home: load sample or upload a night, night summary
  queue/page.tsx            case queue
  case/[id]/page.tsx        case page
  network/page.tsx          money-flow graph and linked cases
  rules/page.tsx            rule lab
  audit/page.tsx            decision log
  scorecard/page.tsx        AI accuracy (behind a toggle)
  api/brief/route.ts        AI case brief
  api/memo/route.ts         AI memo reading
  api/call-script/route.ts  AI Bangla call script
  api/chain-story/route.ts  AI mule-chain story
  api/rule/route.ts         AI English rule -> JSON
  api/rule-suggest/route.ts AI rule change proposal
components/                 UI pieces (Timeline, SignalList, BriefCard, MemoCard, DecisionBar, ...)
lib/
  types.ts                  all data types and zod schemas
  night.ts                  load + validate a night, split off truth
  store.ts                  Zustand store (night, briefs, decisions), persisted
  signals.ts                fact engine (section 6)
  graph.ts                  money-flow graph, chains, shared payees (section 10)
  rules.ts                  rule evaluation + backtest (section 10)
  verify.ts                 claim checker (section 8)
  mask.ts                   masking (section 8)
  eval.ts                   scorecard maths; the only importer of the truth store
  ai/client.ts              one helper: callJSON(schemaName, system, user, zodSchema)
  ai/prompts.ts             every system prompt, in one place
data/night-42.json          the sample night (unchanged)
data/night-43.json          a second night, generated in Phase 9
tests/                      vitest tests
```

**Server function time:** set `export const maxDuration = 30` in each AI route, and check what your Vercel plan allows.

## Next.js version notes

@AGENTS.md

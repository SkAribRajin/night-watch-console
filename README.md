# Night Watch Console

A web app that helps a bank's night-shift fraud analysts decide held transactions quickly, with AI
briefs checked against the data. It also gives the risk desk a place to test English rules.

**Status:** Phase 9, scorecard. Load a night and the AI reads every held case in
the background. Names and account numbers are masked in the browser before anything is sent, and
code checks every event number, id and figure in the answer. Analysts decide with the keys A, F, L
and M; decisions stay in the browser and can be exported from the Audit page. The Network page
draws where the money went, finds mule chains and shared payees, and lists payments that the
night's own rules describe but did not hold; the queue and the case pages warn about these too.
Each case page shows the suggested verdict, its reasons and the next step first. The Scorecard, behind the "Show evaluation" switch,
measures the AI against the night's answer key. The rule lab is still to come.
Features arrive phase by phase, as planned in [docs/BUILD_SPEC.md](docs/BUILD_SPEC.md).

Two made-up nights are included: `data/night-42.json` (the sample) and `data/night-43.json` (upload
it to try a different night).

## Setup

Requires Node.js 24.15 or later.

```bash
npm install
cp .env.example .env.local   # then fill in your values
npm run dev                  # http://localhost:3000
```

Without a key the app still works: every case shows its evidence, and the AI brief says it is
unavailable.

| Variable | Purpose |
| --- | --- |
| `AI_MODEL` | Model id used for AI calls |
| `AI_FALLBACK_MODEL` | Optional: faster models, separated by commas, used in turn when the main one is busy, slow, invalid or out of free requests |
| `GOOGLE_GENERATIVE_AI_API_KEY` | API key from Google AI Studio (free tier), read only on the server |
| `AI_COST_INPUT_PER_1M`, `AI_COST_OUTPUT_PER_1M` | Optional, US dollars per million tokens, for the cost display |

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run test` | Unit tests (vitest) |
| `npm run lint` | ESLint |

## Deploy

Import the GitHub repository in Vercel and add the environment variables there. Vercel then
redeploys on every push to `main`.

## Tech stack

Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, lucide-react, Vercel AI SDK, zod,
Zustand, React Flow, vitest, Noto Sans Bengali.

Developed with Claude in VS Code.

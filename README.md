# Night Watch Console

A web app that helps a bank's night-shift fraud analysts decide held transactions quickly, with AI
briefs checked against the data. It also gives the risk desk a place to test English rules.

**Status:** Phase 3 (queue and case page). You can load a night, work through its held cases and
read the evidence behind each one. The AI brief, decisions, network and rule lab are still to come.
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

The app does not call an AI model yet, so it runs without any keys for now.

| Variable | Purpose |
| --- | --- |
| `AI_MODEL` | Model id used for AI calls |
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

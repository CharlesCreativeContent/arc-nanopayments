# Arc × Replicate: Pay-per-call AI Models for Agents

[![CI](https://github.com/CharlesCreativeContent/arc-nanopayments/actions/workflows/ci.yml/badge.svg)](https://github.com/CharlesCreativeContent/arc-nanopayments/actions/workflows/ci.yml)

This demo lets an AI agent pay for and use [Replicate](https://replicate.com) text, image and voice models one call at a time. Payments are gasless USDC nanopayments on [Arc](https://arc.circle.com/), made through [Circle Nanopayments](https://www.circle.com/nanopayments).

Each model sits behind an [x402](https://www.x402.org/) `402 Payment Required` paywall. For each request, the agent signs an offchain USDC authorization and gets the model output back. It needs no Replicate account, API key or subscription. Circle Gateway batches the signed authorizations into a single onchain settlement, which is what makes a $0.001 call economical.

<img alt="Landing page hero: robots at trading desks under the headline &quot;Let your agent pay for AI models, one call at a time.&quot;" src="public/landing.png" />

The app has two sides:

| Side | What it is |
| --- | --- |
| **Seller** (Next.js app) | A landing page and a free model catalog (`GET /api/models`). Paid Replicate endpoints (`POST /api/replicate/<model>`). A seller dashboard to watch payments arrive and withdraw earnings. |
| **Buyer** (`npm run agent:replicate`) | An agent script. It reads the catalog, tops up its Circle Gateway balance, and pays for each model call. |

## Table of Contents

- [Quick Look (No Accounts Needed)](#quick-look-no-accounts-needed)
- [Prerequisites](#prerequisites)
- [Getting Started](#getting-started)
- [How It Works](#how-it-works)
- [Replicate Model Endpoints](#replicate-model-endpoints)
- [Design Decisions](#design-decisions)
- [Other Paywalled Endpoints](#other-paywalled-endpoints)
- [Seller Dashboard](#seller-dashboard)
- [Project Structure](#project-structure)
- [Testing & CI](#testing--ci)
- [Environment Variables](#environment-variables)
- [Limitations & Next Steps](#limitations--next-steps)
- [Demo Credentials](#demo-credentials)
- [Credits](#credits)

## Quick Look (No Accounts Needed)

You can see the catalog and the paywall without wallets, Supabase or Replicate:

```bash
npm install
cp .env.example .env.local
npm run dev
```

Then open `http://localhost:3000`, or use curl:

```bash
# Free: list models, prices and endpoints
curl http://localhost:3000/api/models

# Paid: without a payment you get 402 plus a PAYMENT-REQUIRED header (base64 JSON)
curl -i -X POST http://localhost:3000/api/replicate/flux-schnell \
  -H "Content-Type: application/json" \
  -d '{"prompt":"an isometric city made of USDC coins"}'
```

To make real payments, follow [Getting Started](#getting-started).

## Prerequisites

- **Node.js v22+**: install via [nvm](https://github.com/nvm-sh/nvm).
- **Supabase CLI**: install with `npm install -g supabase`, or see the [Supabase CLI docs](https://supabase.com/docs/guides/cli/getting-started).
- **Docker Desktop**, only if you use the local Supabase path: [install Docker Desktop](https://www.docker.com/products/docker-desktop/).
- *(Optional)* A **[Replicate API token](https://replicate.com/account/api-tokens)** for real model outputs. Without one, the Replicate endpoints still take payments but return mock outputs.

## Getting Started

1. Clone the repository and install dependencies:

   ```bash
   git clone https://github.com/CharlesCreativeContent/arc-nanopayments.git
   cd arc-nanopayments
   npm install
   ```

2. Set up environment variables:

   ```bash
   cp .env.example .env.local
   ```

   Then edit `.env.local` and fill in the required values. See [Environment Variables](#environment-variables).

3. Generate seller and buyer wallets:

   ```bash
   npm run generate-wallets
   ```

   This creates two EVM wallets (seller and buyer) and writes their addresses and private keys to `.env.local`. Follow the on-screen instructions to fund the buyer wallet with testnet USDC from the [Circle faucet](https://faucet.circle.com/).

4. Set up the database. Choose one of the two paths below:

   <details>
   <summary><strong>Path 1: Local Supabase (Docker)</strong></summary>

   Requires Docker Desktop installed and running.

   ```bash
   npx supabase start
   npx supabase migration up
   ```

   The output of `npx supabase start` shows the Supabase URL and API keys for your `.env.local`.

   </details>

   <details>
   <summary><strong>Path 2: Remote Supabase (Cloud)</strong></summary>

   Requires a [Supabase](https://supabase.com/) account and project.

   ```bash
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push
   ```

   Find your project URL and API keys in the Supabase dashboard under **Settings > API**.

   </details>

5. *(Optional)* Add `REPLICATE_API_TOKEN` to `.env.local` for real model outputs.

6. Start the development server:

   ```bash
   npm run dev
   ```

   The landing page is at `http://localhost:3000`. The seller dashboard is at `http://localhost:3000/dashboard` (sign in with the [demo credentials](#demo-credentials)).

7. In a second terminal, have your agent pay for Replicate models:

   ```bash
   # List models and prices
   npm run agent:replicate -- --list

   # Pay for one call (defaults to llama-3-8b when --model is omitted)
   npm run agent:replicate -- --model flux-schnell "an isometric city made of USDC coins"

   # Call every model once with the same prompt
   npm run agent:replicate -- --all "what is a nanopayment?"
   ```

   The agent signs with `BUYER_PRIVATE_KEY`. If its Gateway balance can't cover the calls, it first deposits `DEPOSIT_AMOUNT` USDC (default `1`) into Circle Gateway. That deposit is the only onchain transaction the buyer makes. Each call after that is a signed x402 authorization, and payments appear live on the seller dashboard.

8. *(Optional)* Run the load-generator agent against the [other paywalled endpoints](#other-paywalled-endpoints):

   ```bash
   npm run agent

   # Stop at a USDC spending limit and ask for more allowance
   npm run agent -- --limit 0.5
   ```

   This agent creates a throwaway wallet and funds it from the buyer wallet. It then makes one payment per second, rotating through the four `/api/premium/*` endpoints, and tops up Gateway automatically when the balance drops below 0.5 USDC. It's useful for watching the dashboard under steady traffic.

## How It Works

```
Agent                                      Seller (Next.js)                       Replicate
  │  GET /api/models ────────────────────▶ catalog + prices (free)
  │  POST /api/replicate/flux-schnell ───▶ validate input (400 if bad)
  │                                        402 + PAYMENT-REQUIRED header
  │  sign USDC authorization (offchain)
  │  POST + PAYMENT-SIGNATURE header ────▶ verify with Circle Gateway
  │                                        run prediction ──────────────────────▶ model
  │                                        settle only if it succeeded ◀────────── output
  │  ◀───────────────────────── 200 output + PAYMENT-RESPONSE header
```

- [Next.js](https://nextjs.org/) App Router. A shared wrapper, `withGateway` in [`lib/x402.ts`](lib/x402.ts), turns any route handler into an x402-paid endpoint.
- [Circle's x402 batching SDK](https://www.npmjs.com/package/@circle-fin/x402-batching): `BatchFacilitatorClient` on the seller and `GatewayClient` on the buyer.
- The [Replicate HTTP API](https://replicate.com/docs/reference/http), called with `fetch` and no SDK. See [`lib/replicate.ts`](lib/replicate.ts).
- [Supabase](https://supabase.com/) Postgres with realtime subscriptions, which store payments and withdrawals for the dashboard.
- [Tailwind CSS](https://tailwindcss.com) and [shadcn/ui](https://ui.shadcn.com/).

## Replicate Model Endpoints

| Endpoint | Method | Price (USDC) | Replicate model | Output |
| --- | --- | --- | --- | --- |
| `/api/models` | GET | Free | — | Catalog: models, prices, endpoints, inputs, example bodies |
| `/api/replicate/llama-3-8b` | POST | $0.001 | [`meta/meta-llama-3-8b-instruct`](https://replicate.com/meta/meta-llama-3-8b-instruct) | Text |
| `/api/replicate/llama-3-70b` | POST | $0.005 | [`meta/meta-llama-3-70b-instruct`](https://replicate.com/meta/meta-llama-3-70b-instruct) | Text |
| `/api/replicate/flux-schnell` | POST | $0.005 | [`black-forest-labs/flux-schnell`](https://replicate.com/black-forest-labs/flux-schnell) | Image URLs |
| `/api/replicate/flux-dev` | POST | $0.03 | [`black-forest-labs/flux-dev`](https://replicate.com/black-forest-labs/flux-dev) | Image URLs |
| `/api/replicate/flux-1.1-pro` | POST | $0.04 | [`black-forest-labs/flux-1.1-pro`](https://replicate.com/black-forest-labs/flux-1.1-pro) | Image URLs |
| `/api/replicate/speech-02-turbo` | POST | $0.06 | [`minimax/speech-02-turbo`](https://replicate.com/minimax/speech-02-turbo) | Audio URLs (text-to-speech) |

### Request body

The body is a JSON object, validated with [zod](https://zod.dev). Any key not listed below is rejected. Every model takes `prompt`, so an agent can call any model the same way. For the speech model, `prompt` is the text to speak and is sent to Replicate as its `text` input.

| Field | Models | Rule |
| --- | --- | --- |
| `prompt` | all | **Required.** A string of 1–4000 characters (1–1000 for speech). |
| `system_prompt` | text | A string of up to 4000 characters. |
| `max_tokens` | text | An integer from 1 to 2048. Default 512. |
| `temperature` | text | A number from 0 to 2. Default 0.7. |
| `top_p` | text | A number from 0 to 1. |
| `aspect_ratio` | image | One of `1:1` (default), `16:9`, `9:16`, `4:3`, `3:4`, `3:2`, `2:3`. |
| `output_format` | image | `webp` (default), `png` or `jpg`. |
| `seed` | image | An integer ≥ 0. |
| `guidance` | `flux-dev` | A number from 0 to 10. |
| `prompt_upsampling` | `flux-1.1-pro` | A boolean. |
| `voice_id` | speech | One of `Wise_Woman` (default), `Friendly_Person`, `Deep_Voice_Man`, `Calm_Woman`, `Casual_Guy`, `Lively_Girl`, `Patient_Man`. |
| `speed` | speech | A number from 0.5 to 2. Default 1. |
| `emotion` | speech | One of `auto` (default), `neutral`, `happy`, `sad`, `angry`, `fearful`, `disgusted`, `surprised`. |

### Response

```json
{
  "model": "black-forest-labs/flux-schnell",
  "slug": "flux-schnell",
  "kind": "image",
  "prediction_id": "abc123",
  "status": "succeeded",
  "output": ["https://replicate.delivery/.../out-0.webp"],
  "metrics": { "predict_time": 0.62 },
  "mock": false,
  "timestamp": "2026-12-11T12:00:00.000Z"
}
```

`output` is a string for text models and an array of file URLs for image and speech models. Without `REPLICATE_API_TOKEN`, `mock` is `true`, a `note` field explains why, and `output` is a placeholder: sample text, a placeholder image URL, or `null` for speech.

### Status codes

| Status | Meaning | Is the buyer charged? |
| --- | --- | --- |
| `200` | Model output | Yes |
| `400` | Invalid body (the message names the field) | No: rejected before payment is requested |
| `402` | Payment required, or the payment failed verification or settlement | No |
| `404` | Unknown model slug | No: rejected before payment is requested |
| `502` | Replicate rejected the request or the prediction failed | No: the payment is not settled |
| `504` | The prediction didn't finish within 50s (it is then cancelled) | No: the payment is not settled |

### Adding a model

Add an entry to `MODELS` in [`lib/replicate.ts`](lib/replicate.ts) with a slug, the Replicate `owner/name`, a price, defaults and an input schema. If Replicate names the main input something other than `prompt`, add an `inputMap`, as the speech model does. The model then shows up automatically on the landing page, in `/api/models` and at `/api/replicate/<slug>`. Only [official models](https://replicate.com/collections/official), which run without a pinned version, work without code changes.

## Design Decisions

- **Buyers are only charged for successful calls.** The original `withGateway` flow is verify → settle → run the handler. That's fine for static content, but a model call can fail or time out. The Replicate routes pass `settleOnSuccess: true`, so the flow becomes verify → run the model → settle *only if the response is 2xx*. Verifying first still proves the buyer signed a valid authorization with enough Gateway balance before any compute runs.
- **Input is checked before payment is requested.** The route validates the body before it returns a 402, so an agent never pays for a request that can't succeed.
- **One catalog drives everything.** Prices, input schemas, the landing page, `/api/models` and the routes all come from one `MODELS` array. One dynamic route, `app/api/replicate/[model]`, serves every model, each at its own price.
- **Fits a serverless time limit.** `runModel` uses Replicate's `Prefer: wait` header so fast models return in one round trip. Slower ones are polled, all within a 50s budget that fits the route's 60s `maxDuration`. A prediction that runs out of time is cancelled so it stops using Replicate credit.
- **Mock mode.** Without a Replicate token, the full payment flow still works end to end, so the demo runs with nothing but testnet USDC.
- **The seller holds the Replicate key.** Buyers never see it. They only need a wallet.

## Other Paywalled Endpoints

The seller also exposes the original sample's endpoints, which the load-generator agent (`npm run agent`) uses:

| Endpoint | Method | Price (USDC) | Description |
| --- | --- | --- | --- |
| `/api/premium/quote` | GET | $0.001 | Returns a premium inspirational quote |
| `/api/premium/dataset` | GET | $0.01 | Returns a small JSON analytics dataset |
| `/api/premium/compute` | POST | $0.0003 | Performs text analysis on submitted content |
| `/api/premium/agent-task` | GET | $0.03 | Returns a clue for a treasure hunt task |

## Seller Dashboard

The dashboard at `/dashboard` (sign in at `/login`) shows every payment, Replicate calls included:

- **Gateway Balance:** a top-bar badge showing the seller's available Gateway balance. A detail dialog shows the total, withdrawing, withdrawable and wallet USDC balances.
- **Payments Table:** a real-time list of incoming nanopayments with filtering and sorting, linked to the [Arc Testnet Explorer](https://testnet.arcscan.app).
- **Withdraw Dialog:** withdraws available USDC from Gateway to a wallet address on any supported testnet chain: Arc Testnet, Base Sepolia, Ethereum Sepolia, Arbitrum Sepolia, Optimism Sepolia, Avalanche Fuji or Polygon Amoy.

<img alt="Seller dashboard" src="public/screenshot.png" />

## Project Structure

```
app/
  page.tsx                      Landing page (hero, model catalog, how it works, quickstart)
  login/page.tsx                Sign-in for the seller dashboard
  dashboard/                    Seller dashboard (payments, balance, withdrawals)
  api/models/route.ts           Free model catalog
  api/replicate/[model]/route.ts  Paid Replicate endpoint (one route for every model)
  api/premium/*                 Other paid sample endpoints
  api/gateway/*                 Seller Gateway balance and withdrawals
lib/
  replicate.ts                  Model catalog, input schemas, Replicate client
  x402.ts                       withGateway(): x402 paywall with Circle Gateway
  *.test.ts                     Unit tests
replicate-agent.mts             Buyer agent for Replicate models
agent.mts                       Load-generator buyer agent
generate-wallets.mts            Creates the seller and buyer wallets
supabase/migrations/            payment_events and withdrawals tables
```

## Testing & CI

```bash
npm test            # Vitest unit tests
npm run typecheck   # tsc --noEmit
npm run lint        # ESLint
```

The tests mock Circle Gateway, Supabase and Replicate, so they need no network access or secrets. They cover:

- **`lib/replicate.test.ts`:**
  - the catalog is consistent, and every model's example body passes validation
  - input validation: missing, empty or oversized prompts, wrong types, out-of-range values, unknown keys, and options that only one model accepts
  - the speech model's `prompt` → `text` mapping and its own limits
  - output normalization
  - mock mode for every model kind
  - the Replicate client: immediate success, success after polling, an audio result, upstream errors, timeout with cancellation
- **`lib/x402.test.ts`:**
  - the 402 response and its decodable payment requirements, including the atomic USDC amount
  - failed verification
  - the default settle-then-run order
  - with `settleOnSuccess`, the order is run-then-settle, and a failed handler means nothing is settled or recorded

[GitHub Actions](.github/workflows/ci.yml) runs lint, typecheck, tests and a production build on every push and pull request.

## Environment Variables

Copy `.env.example` to `.env.local` and fill in the values:

| Variable | Scope | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Supabase project URL. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public | Supabase anonymous / publishable key. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side | Supabase service-role key, used to record payments and withdrawals. |
| `SELLER_ADDRESS` | Server-side | EVM address that receives USDC payments. |
| `SELLER_PRIVATE_KEY` | Server-side | Seller private key, used for Gateway balance queries and withdrawals. |
| `REPLICATE_API_TOKEN` | Server-side | *(Optional)* Replicate token the seller uses to run models. Without it, `/api/replicate/*` returns mock outputs. |
| `BUYER_ADDRESS` | Agent | Buyer wallet address. |
| `BUYER_PRIVATE_KEY` | Agent | Buyer private key, used to sign payment authorizations. |
| `BASE_URL` | Agent | *(Optional)* Seller URL the agents call. Default `http://localhost:3000`. |
| `DEPOSIT_AMOUNT` | Agent | *(Optional)* USDC deposited into Gateway when the balance is low. Default `1`. |

> **Tip:** `npm run generate-wallets` fills in `SELLER_ADDRESS`, `SELLER_PRIVATE_KEY`, `BUYER_ADDRESS` and `BUYER_PRIVATE_KEY` for you.

## Limitations & Next Steps

This is a testnet demo. Before production you would want to address the following:

- **Settlement after the work is done.** With `settleOnSuccess`, a buyer could spend the same Gateway balance elsewhere between verification and settlement. The model would then have run unpaid, and the endpoint returns 402. Holding the funds in escrow, or settling first and refunding on failure, would close that gap.
- **No rate limiting or abuse protection** on the free and pre-payment validation paths.
- **Fixed prices.** Prices are set per call, not metered on tokens, image size or Replicate's actual cost.
- **Hard-coded catalog** in code rather than a database.
- **Demo authentication.** The dashboard uses a single hard-coded login and a cookie flag.

## Demo Credentials

The dashboard uses a hard-coded demo account for local development:

| Email | Password |
| --- | --- |
| `admin@example.com` | `123456` |

## Credits

The landing page's hero image is a stock photo loaded from `aistockshub.com`. It isn't stored in this repository.

This project builds on Circle's Arc Nanopayments sample application, licensed under [Apache-2.0](LICENSE). The Replicate integration, landing page, buyer agent, tests and CI were added on top of it. Files from the original sample keep their Circle copyright headers.

## Security & Usage Model

This sample application:
- Assumes testnet usage only
- Handles secrets via environment variables
- Is not intended for production use without modification

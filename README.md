# Arc × Replicate: Pay-per-call AI Models for Agents

Let an AI agent pay for and use [Replicate](https://replicate.com) models one call at a time, using gasless USDC nanopayments from [Circle Nanopayments](https://www.circle.com/nanopayments) on Arc. Each model sits behind an [x402](https://www.x402.org/) `402 Payment Required` paywall. The agent signs an offchain USDC authorization for each request and gets the model output back. It needs no Replicate account, API key, or subscription.

- **Seller:** a Next.js app with a landing page, a free model catalog (`GET /api/models`), x402-protected Replicate endpoints (`POST /api/replicate/<model>`), and a seller dashboard to watch payments arrive and withdraw earnings.
- **Buyer:** an agent script (`npm run agent:replicate`) that discovers the catalog, funds its Circle Gateway balance, and pays per call to run models.

Circle Gateway batches many signed offchain authorizations into a single onchain settlement, enabling economically viable sub-cent payments.

<img alt="Arc Nanopayments Demo dashboard" src="public/screenshot.png" />

## Table of Contents

- [Prerequisites](#prerequisites)
- [Getting Started](#getting-started)
- [How It Works](#how-it-works)
- [Replicate Model Endpoints](#replicate-model-endpoints)
- [Paywalled Endpoints](#paywalled-endpoints)
- [Seller Dashboard](#seller-dashboard)
- [Environment Variables](#environment-variables)
- [Demo Credentials](#demo-credentials)

## Prerequisites

- **Node.js v22+** — Install via [nvm](https://github.com/nvm-sh/nvm)
- **Supabase CLI** — Install via `npm install -g supabase` or see [Supabase CLI docs](https://supabase.com/docs/guides/cli/getting-started)
- **Docker Desktop** (only if using the local Supabase path) — [Install Docker Desktop](https://www.docker.com/products/docker-desktop/)
- *(Optional)* A **[Replicate API token](https://replicate.com/account/api-tokens)**. It enables real model outputs. Without it, the Replicate endpoints still take payments but return mock outputs.
- *(Optional)* An **[OpenAI API key](https://platform.openai.com/api-keys)** — enables the LLM-driven payment agent. Without it, the agent runs in mock mode with scripted tool calls.

## Getting Started

1. Clone the repository and install dependencies:

   ```bash
   git clone https://github.com/charlescreativecontent/arc-nanopayments.git
   cd arc-nanopayments
   npm install
   ```

2. Set up environment variables:

   ```bash
   cp .env.example .env.local
   ```

   Then edit `.env.local` and fill in all required values (see [Environment Variables](#environment-variables) section below).

3. Generate seller and buyer wallets:

   ```bash
   npm run generate-wallets
   ```

   This creates two EVM wallets (seller and buyer) and writes the addresses and private keys to `.env.local`. Follow the on-screen instructions to fund the buyer wallet with testnet USDC via the [Circle faucet](https://faucet.circle.com/).

4. Set up the database — Choose one of the two paths below:

   <details>
   <summary><strong>Path 1: Local Supabase (Docker)</strong></summary>

   Requires Docker Desktop installed and running.

   ```bash
   npx supabase start
   npx supabase migration up
   ```

   The output of `npx supabase start` will display the Supabase URL and API keys needed for your `.env.local`.

   </details>

   <details>
   <summary><strong>Path 2: Remote Supabase (Cloud)</strong></summary>

   Requires a [Supabase](https://supabase.com/) account and project.

   ```bash
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push
   ```

   Retrieve your project URL and API keys from the Supabase dashboard under **Settings > API**.

   </details>

5. Start the development server:

   ```bash
   npm run dev
   ```

   The landing page will be available at `http://localhost:3000`, and the seller dashboard at `http://localhost:3000/dashboard`.

6. Have your agent pay for Replicate models:

   ```bash
   # List models and prices
   npm run agent:replicate -- --list

   # Pay for one call to a model (defaults to llama-3-8b)
   npm run agent:replicate -- --model flux-schnell "an isometric city made of USDC coins"

   # Call every model once with the same prompt
   npm run agent:replicate -- --all "what is a nanopayment?"
   ```

   The agent uses `BUYER_PRIVATE_KEY`. It deposits `DEPOSIT_AMOUNT` (default `1`) USDC into Circle Gateway if its balance is too low, then pays for each call with a signed x402 authorization. Payments show up live on the seller dashboard.

7. *(Optional)* Run the load-generating payment agent against the original demo endpoints:

   ```bash
   npm run agent
   ```

   The agent uses the buyer wallet to purchase resources from the x402-protected premium endpoints, paying with USDC on the Arc Testnet. If `OPENAI_API_KEY` is set, the agent uses the LLM to decide which tools to call; otherwise it falls back to a scripted mock run. You can optionally pass a custom query:

   ```bash
   npm run agent -- "Buy me a quote at http://localhost:3000/api/premium/quote"
   ```

   To set a USDC spending limit, use the `--limit` flag. The agent will pause when the limit is reached and prompt for additional allowance:

   ```bash
   npm run agent -- --limit 0.5
   ```

## How It Works

```
Agent                                     Seller (Next.js)                   Replicate
  │  GET /api/models ───────────────────▶ catalog + prices (free)
  │  POST /api/replicate/flux-schnell ──▶ 402 + PAYMENT-REQUIRED header
  │  sign USDC authorization (offchain)
  │  POST + PAYMENT-SIGNATURE header ───▶ verify via Circle Gateway
  │                                       run model ─────────────────────▶ prediction
  │                                       settle payment only on success ◀─ output
  │  ◀──────────────────────── model output + PAYMENT-RESPONSE header
```

- Built with [Next.js](https://nextjs.org/) App Router and [Supabase](https://supabase.com/)
- Uses the [x402 protocol](https://www.x402.org/) for HTTP 402 nanopayments with USDC on the [Arc Network](https://arc.circle.com/)
- Uses [Circle's x402 batching SDK](https://www.npmjs.com/package/@circle-fin/x402-batching) (`GatewayClient`) for gasless payment facilitation
- Landing page at `/` that lists the Replicate model catalog with prices, plus quickstart snippets
- Proxies [Replicate](https://replicate.com/docs/reference/http) predictions through x402-protected routes. The seller holds the Replicate token, and buyers pay per call in USDC
- Includes an AI payment agent built with [LangChain](https://js.langchain.com/) and [Deep Agents](https://www.npmjs.com/package/deepagents) that can check balances, deposit USDC into Gateway, verify endpoint support, and autonomously pay for x402-protected resources
- Seller dashboard with real-time payment monitoring, Gateway balance display, and cross-chain withdrawal support
- Payment events and withdrawals are persisted to Supabase with real-time subscriptions
- Styled with [Tailwind CSS](https://tailwindcss.com) and components from [shadcn/ui](https://ui.shadcn.com/)

## Replicate Model Endpoints

| Endpoint | Method | Price (USDC) | Replicate model | Output |
| --- | --- | --- | --- | --- |
| `/api/models` | GET | Free | — | Catalog of models, prices, endpoints and example bodies |
| `/api/replicate/llama-3-8b` | POST | $0.001 | `meta/meta-llama-3-8b-instruct` | Text |
| `/api/replicate/llama-3-70b` | POST | $0.005 | `meta/meta-llama-3-70b-instruct` | Text |
| `/api/replicate/flux-schnell` | POST | $0.005 | `black-forest-labs/flux-schnell` | Image URL(s) |
| `/api/replicate/flux-dev` | POST | $0.03 | `black-forest-labs/flux-dev` | Image URL(s) |

**Request body:** a JSON object with a required `prompt` of up to 4000 characters. Text models also accept `system_prompt`, `max_tokens`, `temperature` and `top_p`. Image models accept `aspect_ratio`, `output_format` and `seed`; `flux-dev` also accepts `guidance`. Any other key is dropped.

**Response:**

```json
{
  "model": "black-forest-labs/flux-schnell",
  "slug": "flux-schnell",
  "kind": "image",
  "prediction_id": "abc123",
  "status": "succeeded",
  "output": ["https://replicate.delivery/.../out-0.webp"],
  "mock": false,
  "timestamp": "2026-12-11T12:00:00.000Z"
}
```

`output` is a string for text models and an array of URLs for image models.

**Behavior:**

- An unknown model returns `404`, and a missing or invalid `prompt` returns `400`. Both are checked *before* payment is requested, so the agent never pays for a bad request.
- Payment is **verified first, then the model runs, and the payment settles only if the model call succeeds**. If Replicate fails, the endpoint returns `502` and the buyer is not charged.
- Without `REPLICATE_API_TOKEN`, responses carry `"mock": true` with placeholder output. You can demo the full payment flow without a Replicate account.

**Adding a model:** add an entry to `MODELS` in [`lib/replicate.ts`](lib/replicate.ts) with a slug, the Replicate `owner/name`, a price, defaults and allowed inputs. It then shows up automatically on the landing page, in `/api/models`, and at `/api/replicate/<slug>`. Only [official models](https://replicate.com/collections/official), which can run without a version pin, work as they are.

## Paywalled Endpoints

The seller also exposes the original demo's x402-protected API routes at different price points:

| Endpoint | Method | Price (USDC) | Description |
| --- | --- | --- | --- |
| `/api/premium/quote` | GET | $0.001 | Returns a premium inspirational quote |
| `/api/premium/dataset` | GET | $0.01 | Returns a small JSON analytics dataset |
| `/api/premium/compute` | POST | $0.0003 | Performs text analysis on submitted content |
| `/api/premium/agent-task` | GET | $0.03 | Returns a clue/step for a treasure hunt task |

Each endpoint returns `402 Payment Required` for unpaid requests. The buyer agent automatically signs the authorization and retries with the payment signature to receive the content.

## Seller Dashboard

The dashboard at `/dashboard` (sign in at `/login`) shows every payment, Replicate calls included, and provides:

- **Gateway Balance** — Top-bar badge showing the seller's available Gateway balance, with a detail dialog for total, withdrawing, withdrawable, and wallet USDC balances
- **Payments Table** — Real-time list of incoming nanopayments with filtering and sorting, linked to [Arc Testnet Explorer](https://testnet.arcscan.app)
- **Withdraw Dialog** — Withdraw available USDC from Gateway to a wallet address on any supported testnet chain (Arc Testnet, Base Sepolia, Ethereum Sepolia, Arbitrum Sepolia, Optimism Sepolia, Avalanche Fuji, Polygon Amoy)

## Environment Variables

Copy `.env.example` to `.env.local` and fill in the required values:

```bash
# Supabase
NEXT_PUBLIC_SUPABASE_URL=your-project-url
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-or-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key

# x402 / Circle Nanopayments
SELLER_ADDRESS=0xYourWalletAddress
SELLER_PRIVATE_KEY=0xYourSellerPrivateKey

# Buyer wallet (for the payment agent)
BUYER_ADDRESS=0xYourBuyerWalletAddress
BUYER_PRIVATE_KEY=0xYourBuyerPrivateKey

# AI Payment Agent (optional — omit to run in mock mode)
# OPENAI_API_KEY=your-openai-api-key

# Replicate (optional — omit to return mock model outputs)
# REPLICATE_API_TOKEN=your-replicate-api-token
```

| Variable | Scope | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Supabase project URL. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public | Supabase anonymous / publishable key. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side | Supabase service-role key, used to record payment events and withdrawals. |
| `SELLER_ADDRESS` | Server-side | EVM wallet address for receiving USDC payments. |
| `SELLER_PRIVATE_KEY` | Server-side | Seller wallet private key, used for Gateway balance queries and withdrawals. |
| `BUYER_ADDRESS` | Agent | Buyer wallet address for making payments. |
| `BUYER_PRIVATE_KEY` | Agent | Buyer wallet private key for signing payment authorizations. |
| `REPLICATE_API_TOKEN` | Server-side | *(Optional)* Replicate API token used by the seller to run models. If omitted, `/api/replicate/*` returns mock outputs. |
| `BASE_URL` | Agent | *(Optional)* Seller URL the agents call. Defaults to `http://localhost:3000`. |
| `DEPOSIT_AMOUNT` | Agent | *(Optional)* USDC to deposit into Gateway when the balance is low. Defaults to `1`. |
| `OPENAI_API_KEY` | Agent | *(Optional)* OpenAI API key. If omitted, the agent runs in mock mode with scripted tool calls. |

> **Tip:** Run `npm run generate-wallets` to auto-generate the `SELLER_ADDRESS`, `SELLER_PRIVATE_KEY`, `BUYER_ADDRESS`, and `BUYER_PRIVATE_KEY` values.

## Demo Credentials

The app uses a hardcoded demo account for local development:

| Email | Password |
| --- | --- |
| `admin@example.com` | `123456` |

## Security & Usage Model

This sample application:
- Assumes testnet usage only
- Handles secrets via environment variables
- Is not intended for production use without modification

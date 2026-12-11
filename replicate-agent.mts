// SPDX-License-Identifier: Apache-2.0

/**
 * Replicate buyer agent.
 *
 * Discovers the model catalog, makes sure the buyer has a Circle Gateway
 * balance on Arc Testnet, then pays per call (x402) to run Replicate models.
 *
 *   npm run agent:replicate -- --list
 *   npm run agent:replicate -- --model flux-schnell "a neon fox in the rain"
 *   npm run agent:replicate -- --all "what is a nanopayment?"
 */
import { GatewayClient } from "@circle-fin/x402-batching/client";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const DEPOSIT_AMOUNT = process.env.DEPOSIT_AMOUNT ?? "1";

interface CatalogModel {
  slug: string;
  name: string;
  kind: "text" | "image" | "audio";
  price: string;
  endpoint: string;
  example_body: { prompt: string };
}

interface ModelResult {
  output: string | string[] | null;
  mock: boolean;
  note?: string;
  prediction_id: string | null;
}

function parseArgs() {
  const args = process.argv.slice(2);
  let model: string | null = null;
  let all = false;
  let list = false;
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--model" && args[i + 1]) model = args[++i];
    else if (args[i] === "--all") all = true;
    else if (args[i] === "--list") list = true;
    else rest.push(args[i]);
  }
  return { model, all, list, prompt: rest.join(" ").trim() || null };
}

const { model, all, list, prompt } = parseArgs();

// --- Discover models (free endpoint) ---
const catalogRes = await fetch(`${BASE_URL}/api/models`).catch((err) => {
  console.error(`Could not reach ${BASE_URL}. Is \`npm run dev\` running?`);
  throw err;
});
const catalog = (await catalogRes.json()) as { live: boolean; models: CatalogModel[] };

console.log(`Catalog from ${BASE_URL}/api/models (Replicate ${catalog.live ? "live" : "mock"} mode):`);
for (const m of catalog.models) {
  console.log(`  ${m.slug.padEnd(16)} ${m.price.padStart(7)} USDC  ${m.kind.padEnd(5)}  ${m.name}`);
}
if (list) process.exit(0);

let targets: CatalogModel[];
if (all) {
  targets = catalog.models;
} else {
  const slug = model ?? "llama-3-8b";
  const found = catalog.models.find((m) => m.slug === slug);
  if (!found) {
    console.error(`\nUnknown model "${slug}". Use --list to see available models.`);
    process.exit(1);
  }
  targets = [found];
}

// --- Buyer wallet + Gateway balance ---
const buyerKey = process.env.BUYER_PRIVATE_KEY as `0x${string}` | undefined;
if (!buyerKey) {
  console.error("\nMissing BUYER_PRIVATE_KEY. Run `npm run generate-wallets` first.");
  process.exit(1);
}

const gateway = new GatewayClient({ chain: "arcTestnet", privateKey: buyerKey });

const needed = targets.reduce(
  (sum, m) => sum + BigInt(Math.round(parseFloat(m.price.replace("$", "")) * 1e6)),
  0n,
);
const balances = await gateway.getBalances();
console.log(`\nGateway balance: ${balances.gateway.formattedAvailable} USDC`);
if (balances.gateway.available < needed) {
  console.log(`Depositing ${DEPOSIT_AMOUNT} USDC into Gateway (one-time onchain tx)...`);
  const dep = await gateway.deposit(DEPOSIT_AMOUNT);
  console.log(`  Deposit TX: ${dep.depositTxHash}`);
}

// --- Pay for and run each model ---
let totalSpent = 0;
for (const m of targets) {
  const body = { prompt: prompt ?? m.example_body.prompt };
  console.log(`\n→ ${m.name} (${m.price} USDC): "${body.prompt}"`);
  const start = Date.now();
  try {
    const result = await gateway.pay<ModelResult>(m.endpoint, { method: "POST", body });
    totalSpent += parseFloat(result.formattedAmount);
    const out = result.data.output;
    console.log(`  paid ${result.formattedAmount} USDC in ${Date.now() - start}ms${result.data.mock ? " [mock output]" : ""}`);
    if (Array.isArray(out)) out.forEach((url) => console.log(`  ${m.kind}: ${url}`));
    else if (out != null) console.log(`  ${String(out).trim().split("\n").join("\n  ")}`);
    if (result.data.note) console.log(`  (${result.data.note})`);
  } catch (err) {
    console.error(`  FAILED: ${(err as Error).message}`);
  }
}

console.log(`\nTotal spent: ${totalSpent.toFixed(6)} USDC`);

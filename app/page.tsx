// SPDX-License-Identifier: Apache-2.0

import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import {
  ArrowRight,
  AudioLines,
  Bot,
  Coins,
  ImageIcon,
  LayoutDashboard,
  MessageSquareText,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MODELS, inputKeys } from "@/lib/replicate";

const HERO_IMAGE =
  "https://aistockshub.com/wp-content/uploads/2025/11/AdobeStock_1784743515-1-1024x574.jpeg";

const KIND_ICON = {
  text: MessageSquareText,
  image: ImageIcon,
  audio: AudioLines,
} as const;

const steps = [
  {
    icon: Bot,
    title: "Agent discovers models",
    body: "GET /api/models returns every Replicate model on offer, its price in USDC, and the endpoint to call.",
  },
  {
    icon: ShieldCheck,
    title: "Server replies 402",
    body: "The first call returns HTTP 402 Payment Required with x402 payment requirements for Arc Testnet.",
  },
  {
    icon: Coins,
    title: "Agent signs a nanopayment",
    body: "The agent signs an offchain USDC authorization against its Circle Gateway balance. No gas, no wallet popup.",
  },
  {
    icon: Zap,
    title: "Model runs, payment settles",
    body: "The server verifies the payment, runs the model on Replicate, and settles only if the call succeeds.",
  },
];

const curlExample = `# 1. Discover models and prices (free)
curl http://localhost:3000/api/models

# 2. Call a model without paying -> 402 Payment Required
curl -i -X POST http://localhost:3000/api/replicate/flux-schnell \\
  -H "Content-Type: application/json" \\
  -d '{"prompt":"an isometric city made of USDC coins"}'`;

const agentExample = `import { GatewayClient } from "@circle-fin/x402-batching/client";

type ModelResult = { output: string | string[] | null };

const gateway = new GatewayClient({
  chain: "arcTestnet",
  privateKey: process.env.BUYER_PRIVATE_KEY,
});

// Signs the x402 payment and retries automatically
const { data, formattedAmount } = await gateway.pay<ModelResult>(
  "http://localhost:3000/api/replicate/llama-3-8b",
  { method: "POST", body: { prompt: "Explain nanopayments." } },
);

console.log(data.output, \`paid \${formattedAmount} USDC\`);`;

function CodeBlock({ title, code }: { title: string; code: string }) {
  return (
    <div className="overflow-hidden rounded-lg border bg-zinc-950 text-zinc-100 shadow-sm">
      <div className="border-b border-zinc-800 px-4 py-2 text-xs text-zinc-400">
        {title}
      </div>
      <pre className="overflow-x-auto p-4 text-[13px] leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

/**
 * Reads REPLICATE_API_TOKEN per request (not at build time). With
 * `cacheComponents` on, `connection()` keeps this small piece dynamic
 * while the rest of the page is prerendered.
 */
async function ReplicateModeBadge() {
  await connection();
  const live = Boolean(process.env.REPLICATE_API_TOKEN);
  return (
    <span className={live ? "text-green-600" : "text-amber-600"}>
      {live
        ? "live (REPLICATE_API_TOKEN set)"
        : "mock (set REPLICATE_API_TOKEN for real outputs)"}
    </span>
  );
}

export default function Home() {
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3">
          <Link href="/" className="font-semibold tracking-tight">
            Arc <span className="text-muted-foreground">×</span> Replicate
          </Link>
          <nav className="flex items-center gap-1 text-sm">
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="hidden sm:inline-flex"
            >
              <a href="#how-it-works">How it works</a>
            </Button>
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="hidden sm:inline-flex"
            >
              <a href="#models">Models</a>
            </Button>
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="hidden sm:inline-flex"
            >
              <a href="#quickstart">Quickstart</a>
            </Button>
            <Button asChild size="sm" className="sm:ml-2">
              <Link href="/dashboard">
                <LayoutDashboard size={14} />
                Seller dashboard
              </Link>
            </Button>
          </nav>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="border-b bg-gradient-to-b from-secondary to-background">
          <div className="mx-auto max-w-6xl px-6 py-16 sm:py-24">
            <div>
              <Badge variant="secondary" className="mb-6">
                x402 · Circle Gateway · Arc Testnet
              </Badge>
              <h1 className="max-w-3xl text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
                Let your agent pay for AI models, one call at a time.
              </h1>
              {/* Remote stock image; a plain <img> keeps it out of the Next image optimizer. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={HERO_IMAGE}
                alt="Humanoid robots working at office desks, with stock-market charts on their monitors"
                width={1024}
                height={574}
                className="mt-10 aspect-[1024/574] w-full max-w-4xl rounded-xl border object-cover shadow-lg"
              />
              <p className="mt-10 max-w-2xl text-lg text-muted-foreground">
                Text, image and voice models from Replicate, each behind an HTTP
                402 paywall. Agents pay per request in USDC nanopayments on Arc,
                with no API keys, subscriptions or prepaid credits. Circle
                Gateway batches thousands of signed authorizations into a single
                onchain settlement, so a $0.001 call makes economic sense.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Button asChild size="lg">
                  <a href="#models">
                    Browse models <ArrowRight size={16} />
                  </a>
                </Button>
                <Button asChild size="lg" variant="outline">
                  <a href="/api/models">GET /api/models</a>
                </Button>
              </div>
              <p className="mt-6 text-xs text-muted-foreground">
                Replicate mode:{" "}
                <Suspense fallback={<span>checking…</span>}>
                  <ReplicateModeBadge />
                </Suspense>
              </p>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="mx-auto max-w-6xl px-6 py-20">
          <h2 className="text-2xl font-semibold tracking-tight">
            How it works
          </h2>
          <p className="mt-2 text-muted-foreground">
            Standard HTTP and the x402 protocol, with no SDK lock-in on the
            seller side.
          </p>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((s, i) => (
              <Card key={s.title}>
                <CardHeader>
                  <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-md bg-secondary text-primary">
                    <s.icon size={18} />
                  </div>
                  <CardTitle className="text-base">
                    {i + 1}. {s.title}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground">
                  {s.body}
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* Models */}
        <section id="models" className="border-y bg-muted/40">
          <div className="mx-auto max-w-6xl px-6 py-20">
            <h2 className="text-2xl font-semibold tracking-tight">Models</h2>
            <p className="mt-2 text-muted-foreground">
              Each model is a <code className="text-sm">POST</code> endpoint
              with its own price per call.
            </p>
            <div className="mt-10 grid gap-4 sm:grid-cols-2">
              {MODELS.map((m) => {
                const Icon = KIND_ICON[m.kind];
                return (
                  <Card key={m.slug} className="flex flex-col">
                    <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
                      <div>
                        <CardTitle className="flex items-center gap-2 text-base">
                          <Icon size={16} className="text-primary" />
                          {m.name}
                        </CardTitle>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {m.provider} · {m.model}
                        </p>
                        <p className="mt-3 text-sm text-muted-foreground">
                          {m.description}
                        </p>
                      </div>
                      <div className="text-right">
                        <div className="font-mono text-lg font-semibold text-foreground">
                          {m.price}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          USDC / call
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3 text-sm">
                      <div className="rounded-md border bg-background px-3 py-2 font-mono text-xs">
                        POST /api/replicate/{m.slug}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        <Badge variant="outline">{m.kind}</Badge>
                        {inputKeys(m).map((k) => (
                          <Badge
                            key={k}
                            variant="secondary"
                            className="font-mono"
                          >
                            {k}
                          </Badge>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        </section>

        {/* Quickstart */}
        <section id="quickstart" className="mx-auto max-w-6xl px-6 py-20">
          <h2 className="text-2xl font-semibold tracking-tight">Quickstart</h2>
          <p className="mt-2 text-muted-foreground">
            Try the paywall with curl, then let an agent pay for you. Run{" "}
            <code className="text-sm">npm run agent:replicate</code> for a
            ready-made buyer agent.
          </p>
          <div className="mt-10 grid gap-6 lg:grid-cols-2">
            <CodeBlock title="Terminal" code={curlExample} />
            <CodeBlock title="agent.ts" code={agentExample} />
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-6 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <span>Testnet demo. Not for production use.</span>
          <div className="flex gap-4">
            <a
              className="hover:text-foreground"
              href="https://www.circle.com/nanopayments"
            >
              Circle Nanopayments
            </a>
            <a
              className="hover:text-foreground"
              href="https://replicate.com/docs"
            >
              Replicate docs
            </a>
            <a className="hover:text-foreground" href="https://www.x402.org/">
              x402
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}

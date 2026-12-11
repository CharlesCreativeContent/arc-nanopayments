// SPDX-License-Identifier: Apache-2.0

import { NextRequest, NextResponse } from "next/server";
import { withGateway } from "@/lib/x402";
import {
  buildInput,
  getModel,
  ModelError,
  runModel,
  type ReplicateModel,
} from "@/lib/replicate";

// Model calls can take a while; allow up to 60s on serverless hosts.
// `runModel` uses a 50s budget so it finishes (or fails cleanly) first.
export const maxDuration = 60;

function makeHandler(m: ReplicateModel) {
  return async (req: NextRequest) => {
    const parsed = buildInput(m, await req.json().catch(() => null));
    if ("error" in parsed) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }
    try {
      return NextResponse.json(await runModel(m, parsed.input));
    } catch (error) {
      const status = error instanceof ModelError ? error.status : 502;
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[replicate] ${m.model} failed (${status}):`, message);
      // Non-2xx means `withGateway` skips settlement: the buyer is not charged.
      return NextResponse.json(
        {
          error: status === 504 ? "Model timed out" : "Model call failed",
          message,
          charged: false,
        },
        { status },
      );
    }
  };
}

// One x402-wrapped handler per model, each with its own price.
const paidHandlers = new Map<string, ReturnType<typeof withGateway>>();

function paidHandlerFor(m: ReplicateModel) {
  let h = paidHandlers.get(m.slug);
  if (!h) {
    h = withGateway(makeHandler(m), m.price, `/api/replicate/${m.slug}`, {
      description: `${m.name} on Replicate (${m.price} USDC per call)`,
      settleOnSuccess: true,
    });
    paidHandlers.set(m.slug, h);
  }
  return h;
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ model: string }> },
) {
  const { model: slug } = await params;
  const m = getModel(slug);
  if (!m) {
    return NextResponse.json(
      { error: `Unknown model "${slug}". See GET /api/models.` },
      { status: 404 },
    );
  }

  // Reject bad input before asking the buyer to pay.
  const check = buildInput(
    m,
    await req
      .clone()
      .json()
      .catch(() => null),
  );
  if ("error" in check) {
    return NextResponse.json({ error: check.error }, { status: 400 });
  }

  return paidHandlerFor(m)(req);
}

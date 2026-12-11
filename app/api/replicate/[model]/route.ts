/**
 * Copyright 2026 Circle Internet Group, Inc.  All rights reserved.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { NextRequest, NextResponse } from "next/server";
import { withGateway } from "@/lib/x402";
import {
  buildInput,
  getModel,
  runModel,
  type ReplicateModel,
} from "@/lib/replicate";

// Image models can take a while; allow up to 60s on serverless hosts.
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
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[replicate] ${m.model} failed:`, message);
      return NextResponse.json(
        { error: "Model call failed", message },
        { status: 502 },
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
  const check = buildInput(m, await req.clone().json().catch(() => null));
  if ("error" in check) {
    return NextResponse.json({ error: check.error }, { status: 400 });
  }

  return paidHandlerFor(m)(req);
}

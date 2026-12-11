// SPDX-License-Identifier: Apache-2.0

import { NextRequest, NextResponse } from "next/server";
import { MODELS, describeModel } from "@/lib/replicate";

/**
 * Free discovery endpoint: lists every Replicate model an agent can pay for,
 * with its price and the x402-protected endpoint to call.
 */
export async function GET(req: NextRequest) {
  const baseUrl = req.nextUrl.origin;
  return NextResponse.json({
    payment: {
      protocol: "x402",
      scheme: "exact (Circle Gateway batched)",
      network: "Arc Testnet (eip155:5042002)",
      asset: "USDC",
    },
    live: Boolean(process.env.REPLICATE_API_TOKEN),
    models: MODELS.map((m) => describeModel(m, baseUrl)),
  });
}

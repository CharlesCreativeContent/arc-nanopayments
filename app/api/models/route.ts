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

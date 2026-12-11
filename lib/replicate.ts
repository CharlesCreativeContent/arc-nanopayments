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

/**
 * Replicate model catalog + a thin client for the Replicate HTTP API.
 *
 * Each catalog entry is exposed as an x402-protected endpoint at
 * `/api/replicate/<slug>`. Agents discover models (and prices) via the free
 * `GET /api/models` endpoint, then pay per call in USDC on Arc.
 */

export type ModelKind = "text" | "image";

export interface ReplicateModel {
  /** URL-safe identifier used in `/api/replicate/<slug>` */
  slug: string;
  /** Replicate model reference, `owner/name` (official models, no version pin) */
  model: string;
  name: string;
  provider: string;
  kind: ModelKind;
  /** Price per call in USDC, formatted as "$0.001" */
  price: string;
  description: string;
  /** Default Replicate input, merged under the caller's input */
  defaults: Record<string, unknown>;
  /** Input keys callers may set (everything else is dropped) */
  allowedInputs: string[];
  example: Record<string, unknown>;
}

export const MODELS: ReplicateModel[] = [
  {
    slug: "llama-3-8b",
    model: "meta/meta-llama-3-8b-instruct",
    name: "Llama 3 8B Instruct",
    provider: "Meta",
    kind: "text",
    price: "$0.001",
    description: "Fast, low-cost chat and instruction following.",
    defaults: { max_tokens: 512, temperature: 0.7 },
    allowedInputs: ["prompt", "system_prompt", "max_tokens", "temperature", "top_p"],
    example: { prompt: "Explain nanopayments in one sentence." },
  },
  {
    slug: "llama-3-70b",
    model: "meta/meta-llama-3-70b-instruct",
    name: "Llama 3 70B Instruct",
    provider: "Meta",
    kind: "text",
    price: "$0.005",
    description: "Larger model for reasoning-heavy prompts.",
    defaults: { max_tokens: 512, temperature: 0.7 },
    allowedInputs: ["prompt", "system_prompt", "max_tokens", "temperature", "top_p"],
    example: { prompt: "Give three use cases for pay-per-call AI APIs." },
  },
  {
    slug: "flux-schnell",
    model: "black-forest-labs/flux-schnell",
    name: "FLUX.1 [schnell]",
    provider: "Black Forest Labs",
    kind: "image",
    price: "$0.005",
    description: "Text-to-image in about a second.",
    defaults: { num_outputs: 1, aspect_ratio: "1:1", output_format: "webp" },
    allowedInputs: ["prompt", "aspect_ratio", "output_format", "seed"],
    example: { prompt: "An isometric city made of glowing USDC coins" },
  },
  {
    slug: "flux-dev",
    model: "black-forest-labs/flux-dev",
    name: "FLUX.1 [dev]",
    provider: "Black Forest Labs",
    kind: "image",
    price: "$0.03",
    description: "Higher-quality text-to-image generation.",
    defaults: { num_outputs: 1, aspect_ratio: "1:1", output_format: "webp" },
    allowedInputs: ["prompt", "aspect_ratio", "output_format", "seed", "guidance"],
    example: { prompt: "A robot paying for coffee with a tap of its wrist" },
  },
];

export function getModel(slug: string): ReplicateModel | undefined {
  return MODELS.find((m) => m.slug === slug);
}

/** Catalog entry as returned by `GET /api/models` */
export function describeModel(m: ReplicateModel, baseUrl = "") {
  return {
    slug: m.slug,
    name: m.name,
    provider: m.provider,
    replicate_model: m.model,
    kind: m.kind,
    price: m.price,
    currency: "USDC",
    network: "Arc Testnet",
    endpoint: `${baseUrl}/api/replicate/${m.slug}`,
    method: "POST",
    description: m.description,
    inputs: m.allowedInputs,
    example_body: m.example,
  };
}

/** Validates caller input; returns an error string or the sanitized input. */
export function buildInput(
  m: ReplicateModel,
  body: unknown,
): { input: Record<string, unknown> } | { error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Request body must be a JSON object." };
  }
  const raw = body as Record<string, unknown>;
  const prompt = raw.prompt;
  if (typeof prompt !== "string" || prompt.trim().length === 0) {
    return { error: "`prompt` is required and must be a non-empty string." };
  }
  if (prompt.length > 4000) {
    return { error: "`prompt` must be 4000 characters or fewer." };
  }
  const input: Record<string, unknown> = { ...m.defaults };
  for (const key of m.allowedInputs) {
    if (raw[key] !== undefined) input[key] = raw[key];
  }
  return { input };
}

interface Prediction {
  id: string;
  status: "starting" | "processing" | "succeeded" | "failed" | "canceled";
  output: unknown;
  error: unknown;
  metrics?: Record<string, unknown>;
  urls?: { get?: string };
}

export interface ModelResult {
  model: string;
  slug: string;
  kind: ModelKind;
  prediction_id: string | null;
  status: string;
  output: string | string[] | null;
  metrics?: Record<string, unknown>;
  mock: boolean;
  timestamp: string;
}

const REPLICATE_API = "https://api.replicate.com/v1";
const POLL_TIMEOUT_MS = 55_000;

function normalizeOutput(kind: ModelKind, output: unknown): string | string[] | null {
  if (output == null) return null;
  // Language models stream tokens as an array of strings
  if (kind === "text") {
    return Array.isArray(output) ? output.join("") : String(output);
  }
  // Image models return a URL or an array of URLs
  return Array.isArray(output) ? output.map(String) : [String(output)];
}

function mockResult(m: ReplicateModel, input: Record<string, unknown>): ModelResult {
  const prompt = String(input.prompt);
  return {
    model: m.model,
    slug: m.slug,
    kind: m.kind,
    prediction_id: null,
    status: "succeeded",
    output:
      m.kind === "text"
        ? `[mock ${m.name}] Set REPLICATE_API_TOKEN to get a real completion for: "${prompt}"`
        : [`https://placehold.co/768x768/png?text=${encodeURIComponent(m.name)}`],
    mock: true,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Runs a prediction on Replicate and waits for it to finish.
 * Without `REPLICATE_API_TOKEN` a mock response is returned so the payment
 * flow can be demoed without a Replicate account.
 */
export async function runModel(
  m: ReplicateModel,
  input: Record<string, unknown>,
): Promise<ModelResult> {
  const token = process.env.REPLICATE_API_TOKEN;
  if (!token) return mockResult(m, input);

  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };

  const res = await fetch(`${REPLICATE_API}/models/${m.model}/predictions`, {
    method: "POST",
    headers: { ...headers, Prefer: "wait=55" },
    body: JSON.stringify({ input }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Replicate returned ${res.status}: ${detail.slice(0, 500)}`);
  }
  let prediction = (await res.json()) as Prediction;

  // `Prefer: wait` may return before completion; poll until done.
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  while (
    (prediction.status === "starting" || prediction.status === "processing") &&
    prediction.urls?.get &&
    Date.now() < deadline
  ) {
    await new Promise((r) => setTimeout(r, 1000));
    const poll = await fetch(prediction.urls.get, { headers });
    if (!poll.ok) break;
    prediction = (await poll.json()) as Prediction;
  }

  if (prediction.status === "failed" || prediction.status === "canceled") {
    throw new Error(`Prediction ${prediction.status}: ${String(prediction.error ?? "")}`);
  }

  return {
    model: m.model,
    slug: m.slug,
    kind: m.kind,
    prediction_id: prediction.id,
    status: prediction.status,
    output: normalizeOutput(m.kind, prediction.output),
    metrics: prediction.metrics,
    mock: false,
    timestamp: new Date().toISOString(),
  };
}

// SPDX-License-Identifier: Apache-2.0

/**
 * Replicate model catalog + a thin client for the Replicate HTTP API.
 *
 * Each catalog entry is exposed as an x402-protected endpoint at
 * `/api/replicate/<slug>`. Agents discover models (and prices) via the free
 * `GET /api/models` endpoint, then pay per call in USDC on Arc.
 */

import { z } from "zod";

export type ModelKind = "text" | "image" | "audio";

const promptField = (max: number) =>
  z
    .string({ required_error: "is required" })
    .trim()
    .min(1, "must not be empty")
    .max(max, `must be ${max} characters or fewer`);

const prompt = promptField(4000);

const textInput = z
  .object({
    prompt,
    system_prompt: z.string().max(4000).optional(),
    max_tokens: z.number().int().min(1).max(2048).optional(),
    temperature: z.number().min(0).max(2).optional(),
    top_p: z.number().min(0).max(1).optional(),
  })
  .strict();

const imageInput = z
  .object({
    prompt,
    aspect_ratio: z
      .enum(["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"])
      .optional(),
    output_format: z.enum(["webp", "png", "jpg"]).optional(),
    seed: z.number().int().min(0).optional(),
  })
  .strict();

const fluxDevInput = imageInput
  .extend({ guidance: z.number().min(0).max(10).optional() })
  .strict();

const fluxProInput = imageInput
  .extend({ prompt_upsampling: z.boolean().optional() })
  .strict();

/** Preset voices offered for text-to-speech (a subset of MiniMax's system voices). */
export const VOICES = [
  "Wise_Woman",
  "Friendly_Person",
  "Deep_Voice_Man",
  "Calm_Woman",
  "Casual_Guy",
  "Lively_Girl",
  "Patient_Man",
] as const;

// Speech is billed by input length, so the prompt cap is lower.
const speechInput = z
  .object({
    prompt: promptField(1000),
    voice_id: z.enum(VOICES).optional(),
    speed: z.number().min(0.5).max(2).optional(),
    emotion: z
      .enum([
        "auto",
        "neutral",
        "happy",
        "sad",
        "angry",
        "fearful",
        "disgusted",
        "surprised",
      ])
      .optional(),
  })
  .strict();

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
  /** Schema for the caller's request body */
  schema: z.AnyZodObject;
  /**
   * Renames from this API's field names to Replicate's. Every model takes
   * `prompt` here, so agents can call any model the same way; speech models
   * receive it as Replicate's `text` input.
   */
  inputMap?: Record<string, string>;
  example: { prompt: string };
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
    schema: textInput,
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
    schema: textInput,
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
    schema: imageInput,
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
    schema: fluxDevInput,
    example: { prompt: "A robot paying for coffee with a tap of its wrist" },
  },
  {
    slug: "flux-1.1-pro",
    model: "black-forest-labs/flux-1.1-pro",
    name: "FLUX1.1 [pro]",
    provider: "Black Forest Labs",
    kind: "image",
    price: "$0.04",
    description: "Top-tier image quality and prompt adherence.",
    defaults: { aspect_ratio: "1:1", output_format: "webp" },
    schema: fluxProInput,
    example: {
      prompt: "A product photo of a hardware wallet on a marble desk",
    },
  },
  {
    slug: "speech-02-turbo",
    model: "minimax/speech-02-turbo",
    name: "Speech-02 Turbo",
    provider: "MiniMax",
    kind: "audio",
    price: "$0.06",
    description: "Text-to-speech with preset voices and emotion control.",
    defaults: { voice_id: "Wise_Woman", speed: 1, emotion: "auto" },
    schema: speechInput,
    inputMap: { prompt: "text" },
    example: {
      prompt: "Your payment of one tenth of a cent has been received.",
    },
  },
];

export function getModel(slug: string): ReplicateModel | undefined {
  return MODELS.find((m) => m.slug === slug);
}

/** Input keys a caller may send for this model (derived from its schema). */
export function inputKeys(m: ReplicateModel): string[] {
  return Object.keys(m.schema.shape);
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
    inputs: inputKeys(m),
    example_body: m.example,
  };
}

/** Validates the caller's body; returns an error message or the Replicate input. */
export function buildInput(
  m: ReplicateModel,
  body: unknown,
): { input: Record<string, unknown> } | { error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Request body must be a JSON object." };
  }
  const parsed = m.schema.safeParse(body);
  if (!parsed.success) {
    const error = parsed.error.issues
      .map((i) =>
        i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message,
      )
      .join("; ");
    return { error };
  }
  const input: Record<string, unknown> = { ...m.defaults };
  for (const [key, value] of Object.entries(parsed.data)) {
    input[m.inputMap?.[key] ?? key] = value;
  }
  return { input };
}

/** Thrown when Replicate fails or does not finish in time. */
export class ModelError extends Error {
  constructor(
    message: string,
    /** HTTP status to return to the caller: 502 upstream failure, 504 timeout */
    readonly status: 502 | 504,
  ) {
    super(message);
    this.name = "ModelError";
  }
}

interface Prediction {
  id: string;
  status: "starting" | "processing" | "succeeded" | "failed" | "canceled";
  output: unknown;
  error: unknown;
  metrics?: Record<string, unknown>;
  urls?: { get?: string; cancel?: string };
}

export interface ModelResult {
  model: string;
  slug: string;
  kind: ModelKind;
  prediction_id: string | null;
  status: "succeeded";
  output: string | string[] | null;
  metrics?: Record<string, unknown>;
  mock: boolean;
  /** Present on mock results only */
  note?: string;
  timestamp: string;
}

const REPLICATE_API = "https://api.replicate.com/v1";
/** Total time budget per call; stays under the route's 60s `maxDuration`. */
export const DEFAULT_TIMEOUT_MS = 50_000;
const POLL_INTERVAL_MS = 1000;

export function normalizeOutput(
  kind: ModelKind,
  output: unknown,
): string | string[] | null {
  if (output == null) return null;
  // Language models stream tokens as an array of strings
  if (kind === "text") {
    return Array.isArray(output) ? output.join("") : String(output);
  }
  // Image and audio models return a file URL or an array of them
  return Array.isArray(output) ? output.map(String) : [String(output)];
}

const MOCK_OUTPUT: Record<
  ModelKind,
  (m: ReplicateModel, prompt: string) => ModelResult["output"]
> = {
  text: (m, prompt) =>
    `[mock ${m.name}] A real completion for "${prompt}" would appear here.`,
  image: (m) => [
    `https://placehold.co/768x768/png?text=${encodeURIComponent(m.name)}`,
  ],
  audio: () => null,
};

function mockResult(
  m: ReplicateModel,
  input: Record<string, unknown>,
): ModelResult {
  const promptText = String(input.prompt ?? input.text ?? "");
  return {
    model: m.model,
    slug: m.slug,
    kind: m.kind,
    prediction_id: null,
    status: "succeeded",
    output: MOCK_OUTPUT[m.kind](m, promptText),
    mock: true,
    note: "Mock output: set REPLICATE_API_TOKEN on the server for real model results.",
    timestamp: new Date().toISOString(),
  };
}

/**
 * Runs a prediction on Replicate and waits for it to finish.
 *
 * Resolves only with a `succeeded` prediction; anything else throws a
 * `ModelError`, so the x402 wrapper does not settle the buyer's payment.
 * Without `REPLICATE_API_TOKEN` a mock result is returned, so the payment
 * flow can be demoed without a Replicate account.
 */
export async function runModel(
  m: ReplicateModel,
  input: Record<string, unknown>,
  { timeoutMs = DEFAULT_TIMEOUT_MS }: { timeoutMs?: number } = {},
): Promise<ModelResult> {
  const token = process.env.REPLICATE_API_TOKEN;
  if (!token) return mockResult(m, input);

  const deadline = Date.now() + timeoutMs;
  const secondsLeft = () =>
    Math.max(1, Math.floor((deadline - Date.now()) / 1000));
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };

  // `Prefer: wait` holds the connection open until the prediction finishes
  // (max 60s), which avoids polling for fast models.
  const res = await fetch(`${REPLICATE_API}/models/${m.model}/predictions`, {
    method: "POST",
    headers: { ...headers, Prefer: `wait=${Math.min(60, secondsLeft())}` },
    body: JSON.stringify({ input }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new ModelError(
      `Replicate returned ${res.status}: ${detail.slice(0, 500)}`,
      502,
    );
  }
  let prediction = (await res.json()) as Prediction;

  const pending = () =>
    prediction.status === "starting" || prediction.status === "processing";

  while (pending() && prediction.urls?.get && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    const poll = await fetch(prediction.urls.get, { headers });
    if (!poll.ok) {
      throw new ModelError(
        `Polling prediction failed with ${poll.status}`,
        502,
      );
    }
    prediction = (await poll.json()) as Prediction;
  }

  if (pending()) {
    // Out of time: cancel so the prediction stops consuming Replicate credit.
    if (prediction.urls?.cancel) {
      await fetch(prediction.urls.cancel, { method: "POST", headers }).catch(
        () => {},
      );
    }
    throw new ModelError(
      `Prediction ${prediction.id} did not finish within ${Math.round(timeoutMs / 1000)}s`,
      504,
    );
  }

  if (prediction.status !== "succeeded") {
    throw new ModelError(
      `Prediction ${prediction.status}: ${String(prediction.error ?? "unknown error")}`,
      502,
    );
  }

  return {
    model: m.model,
    slug: m.slug,
    kind: m.kind,
    prediction_id: prediction.id,
    status: "succeeded",
    output: normalizeOutput(m.kind, prediction.output),
    metrics: prediction.metrics,
    mock: false,
    timestamp: new Date().toISOString(),
  };
}

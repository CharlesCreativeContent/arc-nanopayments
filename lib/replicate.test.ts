// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildInput,
  describeModel,
  getModel,
  inputKeys,
  MODELS,
  ModelError,
  normalizeOutput,
  runModel,
} from "./replicate";

const llama = getModel("llama-3-8b")!;
const flux = getModel("flux-schnell")!;
const fluxDev = getModel("flux-dev")!;
const fluxPro = getModel("flux-1.1-pro")!;
const speech = getModel("speech-02-turbo")!;

describe("catalog", () => {
  it("has unique slugs and valid prices", () => {
    const slugs = MODELS.map((m) => m.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const m of MODELS) {
      expect(m.price).toMatch(/^\$\d+(\.\d+)?$/);
      expect(m.model).toMatch(/^[\w-]+\/[\w.-]+$/);
      // The example body shown to agents must itself be valid
      expect(buildInput(m, m.example)).toHaveProperty("input");
    }
  });

  it("describes a model with its endpoint and inputs", () => {
    const d = describeModel(flux, "https://example.test");
    expect(d.endpoint).toBe("https://example.test/api/replicate/flux-schnell");
    expect(d.inputs).toEqual(inputKeys(flux));
    expect(d.inputs).toContain("aspect_ratio");
    expect(inputKeys(fluxDev)).toContain("guidance");
    expect(inputKeys(flux)).not.toContain("guidance");
  });

  it("offers text, image and voice models", () => {
    expect(new Set(MODELS.map((m) => m.kind))).toEqual(
      new Set(["text", "image", "audio"]),
    );
  });

  it("returns undefined for unknown slugs", () => {
    expect(getModel("nope")).toBeUndefined();
  });
});

describe("buildInput", () => {
  it("merges defaults under the caller's input", () => {
    const r = buildInput(llama, { prompt: "hi", temperature: 0.1 });
    expect(r).toEqual({
      input: { max_tokens: 512, temperature: 0.1, prompt: "hi" },
    });
  });

  it.each([
    [null, "JSON object"],
    [[], "JSON object"],
    ["prompt", "JSON object"],
    [{}, "prompt"],
    [{ prompt: "   " }, "must not be empty"],
    [{ prompt: "x".repeat(4001) }, "4000"],
    [{ prompt: 42 }, "prompt"],
  ])("rejects %j", (body, message) => {
    const r = buildInput(llama, body);
    expect(r).toHaveProperty("error");
    expect((r as { error: string }).error).toContain(message);
  });

  it("rejects out-of-range and wrongly typed options", () => {
    expect(
      buildInput(llama, { prompt: "hi", max_tokens: "lots" }),
    ).toHaveProperty("error");
    expect(
      buildInput(llama, { prompt: "hi", max_tokens: 99999 }),
    ).toHaveProperty("error");
    expect(buildInput(llama, { prompt: "hi", temperature: 5 })).toHaveProperty(
      "error",
    );
    expect(
      buildInput(flux, { prompt: "hi", aspect_ratio: "banana" }),
    ).toHaveProperty("error");
    expect(buildInput(flux, { prompt: "hi", seed: 1.5 })).toHaveProperty(
      "error",
    );
  });

  it("sends a speech model's prompt as Replicate's `text` input", () => {
    const r = buildInput(speech, {
      prompt: "Payment received.",
      voice_id: "Calm_Woman",
      speed: 1.2,
    });
    expect(r).toEqual({
      input: {
        text: "Payment received.",
        voice_id: "Calm_Woman",
        speed: 1.2,
        emotion: "auto",
      },
    });
  });

  it("applies the speech model's own limits", () => {
    expect(buildInput(speech, { prompt: "x".repeat(1001) })).toHaveProperty(
      "error",
    );
    expect(
      buildInput(speech, { prompt: "hi", voice_id: "Nobody" }),
    ).toHaveProperty("error");
    expect(buildInput(speech, { prompt: "hi", speed: 3 })).toHaveProperty(
      "error",
    );
    expect(
      buildInput(speech, { prompt: "hi", emotion: "happy" }),
    ).toHaveProperty("input");
  });

  it("accepts model-specific options only on that model", () => {
    expect(
      buildInput(fluxPro, { prompt: "hi", prompt_upsampling: true }),
    ).toHaveProperty("input");
    expect(
      buildInput(flux, { prompt: "hi", prompt_upsampling: true }),
    ).toHaveProperty("error");
    expect(
      buildInput(fluxPro, { prompt: "hi", prompt_upsampling: "yes" }),
    ).toHaveProperty("error");
  });

  it("rejects unknown keys and names them", () => {
    const r = buildInput(flux, { prompt: "hi", guidance: 3 });
    expect((r as { error: string }).error).toContain("guidance");
    expect(buildInput(fluxDev, { prompt: "hi", guidance: 3 })).toHaveProperty(
      "input",
    );
  });
});

describe("normalizeOutput", () => {
  it("joins streamed text tokens", () => {
    expect(normalizeOutput("text", ["Hel", "lo"])).toBe("Hello");
    expect(normalizeOutput("text", "Hello")).toBe("Hello");
  });

  it("always returns an array of image URLs", () => {
    expect(normalizeOutput("image", "https://a/1.webp")).toEqual([
      "https://a/1.webp",
    ]);
    expect(normalizeOutput("image", ["https://a/1.webp"])).toEqual([
      "https://a/1.webp",
    ]);
  });

  it("returns audio as an array of file URLs", () => {
    expect(normalizeOutput("audio", "https://a/speech.mp3")).toEqual([
      "https://a/speech.mp3",
    ]);
  });

  it("passes through null", () => {
    expect(normalizeOutput("text", null)).toBeNull();
  });
});

describe("runModel", () => {
  const fetchMock = vi.fn();

  function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), { status });
  }

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("REPLICATE_API_TOKEN", "r8_test");
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("returns a mock result without a token, without calling Replicate", async () => {
    vi.stubEnv("REPLICATE_API_TOKEN", "");
    const r = await runModel(llama, { prompt: "hi" });
    expect(r.mock).toBe(true);
    expect(r.status).toBe("succeeded");
    expect(r.output).toContain("hi");
    expect(r.note).toMatch(/REPLICATE_API_TOKEN/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns mock output for every model kind", async () => {
    vi.stubEnv("REPLICATE_API_TOKEN", "");
    expect((await runModel(flux, { prompt: "x" })).output).toEqual([
      expect.stringContaining("placehold.co"),
    ]);
    const audio = await runModel(speech, { text: "x" });
    expect(audio).toMatchObject({
      mock: true,
      output: null,
      status: "succeeded",
    });
  });

  it("returns an audio file URL from a speech model", async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        id: "p5",
        status: "succeeded",
        output: "https://replicate.delivery/speech.mp3",
      }),
    );
    const r = await runModel(speech, { text: "hi", voice_id: "Wise_Woman" });
    expect(r.output).toEqual(["https://replicate.delivery/speech.mp3"]);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://api.replicate.com/v1/models/minimax/speech-02-turbo/predictions",
    );
  });

  it("returns output when Replicate finishes within the wait window", async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        id: "p1",
        status: "succeeded",
        output: ["A", "B"],
        metrics: { predict_time: 0.4 },
      }),
    );
    const r = await runModel(llama, { prompt: "hi" });

    expect(r).toMatchObject({ prediction_id: "p1", output: "AB", mock: false });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "https://api.replicate.com/v1/models/meta/meta-llama-3-8b-instruct/predictions",
    );
    expect(init.headers.Authorization).toBe("Bearer r8_test");
    expect(init.headers.Prefer).toMatch(/^wait=\d+$/);
    expect(JSON.parse(init.body)).toEqual({ input: { prompt: "hi" } });
  });

  it("polls until the prediction succeeds", async () => {
    const urls = { get: "https://api.replicate.com/v1/predictions/p2" };
    fetchMock
      .mockResolvedValueOnce(
        json({ id: "p2", status: "processing", output: null, urls }),
      )
      .mockResolvedValueOnce(
        json({
          id: "p2",
          status: "succeeded",
          output: "https://img/1.webp",
          urls,
        }),
      );
    const r = await runModel(flux, { prompt: "fox" });

    expect(r.output).toEqual(["https://img/1.webp"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe(urls.get);
  });

  it("throws a 502 ModelError when the prediction fails", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ id: "p3", status: "failed", error: "NSFW", output: null }),
    );
    const err = await runModel(flux, { prompt: "x" }).catch((e) => e);
    expect(err).toBeInstanceOf(ModelError);
    expect(err.status).toBe(502);
    expect(err.message).toContain("NSFW");
  });

  it("throws a 502 ModelError when Replicate rejects the request", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("invalid token", { status: 401 }),
    );
    const err = await runModel(flux, { prompt: "x" }).catch((e) => e);
    expect(err).toBeInstanceOf(ModelError);
    expect(err.status).toBe(502);
    expect(err.message).toContain("401");
  });

  it("cancels the prediction and throws a 504 ModelError on timeout", async () => {
    const urls = {
      get: "https://api.replicate.com/v1/predictions/p4",
      cancel: "https://api.replicate.com/v1/predictions/p4/cancel",
    };
    fetchMock.mockImplementation(async (url: string) =>
      url === urls.cancel
        ? json({ id: "p4", status: "canceled" })
        : json({ id: "p4", status: "processing", output: null, urls }),
    );
    const err = await runModel(
      flux,
      { prompt: "x" },
      { timeoutMs: 1500 },
    ).catch((e) => e);

    expect(err).toBeInstanceOf(ModelError);
    expect(err.status).toBe(504);
    const lastCall = fetchMock.mock.calls.at(-1)!;
    expect(lastCall[0]).toBe(urls.cancel);
    expect(lastCall[1].method).toBe("POST");
  });
});

// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const { verify, settle, insert } = vi.hoisted(() => ({
  verify: vi.fn(),
  settle: vi.fn(),
  insert: vi.fn(),
}));

vi.mock("@circle-fin/x402-batching/server", () => ({
  BatchFacilitatorClient: class {
    verify = verify;
    settle = settle;
  },
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ from: () => ({ insert }) }),
}));

vi.stubEnv("SELLER_ADDRESS", "0x000000000000000000000000000000000000dEaD");

const { withGateway } = await import("./x402");

const PAYER = "0x1111111111111111111111111111111111111111";
const signature = Buffer.from(
  JSON.stringify({ x402Version: 2, payload: { signature: "0xabc" } }),
).toString("base64");

function request(paid: boolean) {
  return new NextRequest("http://localhost/api/test", {
    method: "POST",
    headers: paid ? { "payment-signature": signature } : {},
    body: JSON.stringify({ prompt: "hi" }),
  });
}

function decode(header: string | null) {
  return JSON.parse(Buffer.from(header!, "base64").toString("utf-8"));
}

beforeEach(() => {
  vi.clearAllMocks();
  verify.mockResolvedValue({ isValid: true, payer: PAYER });
  settle.mockResolvedValue({ success: true, transaction: "tx-1", payer: PAYER });
  insert.mockResolvedValue({ error: null });
});

describe("withGateway", () => {
  it("returns 402 with decodable payment requirements when unpaid", async () => {
    const handler = vi.fn();
    const route = withGateway(handler, "$0.005", "/api/test", { description: "Test model" });
    const res = await route(request(false));

    expect(res.status).toBe(402);
    expect(handler).not.toHaveBeenCalled();
    const required = decode(res.headers.get("PAYMENT-REQUIRED"));
    expect(required.x402Version).toBe(2);
    expect(required.resource).toMatchObject({ url: "/api/test", description: "Test model" });
    expect(required.accepts[0]).toMatchObject({
      scheme: "exact",
      network: "eip155:5042002",
      amount: "5000", // $0.005 in 6-decimal USDC units
      payTo: "0x000000000000000000000000000000000000dEaD",
    });
  });

  it("returns 402 and does not run the handler when verification fails", async () => {
    verify.mockResolvedValue({ isValid: false, invalidReason: "insufficient_balance" });
    const handler = vi.fn();
    const res = await withGateway(handler, "$0.001", "/api/test")(request(true));

    expect(res.status).toBe(402);
    expect(await res.json()).toMatchObject({ reason: "insufficient_balance" });
    expect(handler).not.toHaveBeenCalled();
    expect(settle).not.toHaveBeenCalled();
  });

  it("settles, records the payment, then runs the handler by default", async () => {
    const order: string[] = [];
    settle.mockImplementation(async () => {
      order.push("settle");
      return { success: true, transaction: "tx-1", payer: PAYER };
    });
    const handler = vi.fn(async () => {
      order.push("handler");
      return NextResponse.json({ ok: true });
    });
    const res = await withGateway(handler, "$0.001", "/api/test")(request(true));

    expect(res.status).toBe(200);
    expect(order).toEqual(["settle", "handler"]);
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: "/api/test", payer: PAYER, amount_usdc: "0.001" }),
    );
    expect(decode(res.headers.get("PAYMENT-RESPONSE"))).toMatchObject({
      success: true,
      transaction: "tx-1",
      payer: PAYER,
    });
  });

  describe("with settleOnSuccess", () => {
    it("does not settle or record a payment when the handler fails", async () => {
      const handler = vi.fn(async () =>
        NextResponse.json({ error: "Model call failed" }, { status: 502 }),
      );
      const res = await withGateway(handler, "$0.005", "/api/test", {
        settleOnSuccess: true,
      })(request(true));

      expect(res.status).toBe(502);
      expect(verify).toHaveBeenCalledOnce();
      expect(settle).not.toHaveBeenCalled();
      expect(insert).not.toHaveBeenCalled();
      expect(res.headers.get("PAYMENT-RESPONSE")).toBeNull();
    });

    it("runs the handler once, then settles, when the handler succeeds", async () => {
      const order: string[] = [];
      settle.mockImplementation(async () => {
        order.push("settle");
        return { success: true, transaction: "tx-2", payer: PAYER };
      });
      const handler = vi.fn(async () => {
        order.push("handler");
        return NextResponse.json({ output: "hello" });
      });
      const res = await withGateway(handler, "$0.005", "/api/test", {
        settleOnSuccess: true,
      })(request(true));

      expect(res.status).toBe(200);
      expect(order).toEqual(["handler", "settle"]);
      expect(handler).toHaveBeenCalledOnce();
      expect(await res.json()).toEqual({ output: "hello" });
      expect(decode(res.headers.get("PAYMENT-RESPONSE")).transaction).toBe("tx-2");
    });

    it("returns 402 when settlement fails after the work is done", async () => {
      settle.mockResolvedValue({ success: false, errorReason: "nonce_used" });
      const handler = vi.fn(async () => NextResponse.json({ output: "hello" }));
      const res = await withGateway(handler, "$0.005", "/api/test", {
        settleOnSuccess: true,
      })(request(true));

      expect(res.status).toBe(402);
      expect(await res.json()).toMatchObject({ reason: "nonce_used" });
      expect(insert).not.toHaveBeenCalled();
    });
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import type { CredentialBinding } from "@clawnify/connections";
import { buyReturnLabel } from "../src/server/adapters/carriers.js";
import { lookupOrderByNumber } from "../src/server/adapters/shopify.js";

/** A workspace whose broker holds `connected` and answers every call with `answer`. */
function broker(connected: string[], answer: () => Promise<unknown>): CredentialBinding {
  return {
    listConnected: async () => connected,
    proxyRequest: answer,
    getToken: async () => null,
    executeTool: async () => ({ data: null, error: "unused", successful: false }),
    searchActions: async () => [],
  } as unknown as CredentialBinding;
}

const address = { name: "A", street1: "1 Main St", city: "Austin", state: "TX", zip: "78704", country: "US" };
const label = { reference: "#1-R1", warehouse: address, customer: address };

afterEach(() => vi.restoreAllMocks());

describe("a connected integration is final", () => {
  it("reports EasyPost's own error and never retries with a leftover EASYPOST_API_KEY", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const env = {
      CLAWNIFY_ORG_ID: "org_1",
      // The broker's shape for a provider error: its status and body in `error`.
      CREDENTIALS: broker(["easypost"], async () => ({
        successful: false,
        status: 422,
        data: null,
        error: 'easypost 422: {"error":{"code":"ADDRESS.VERIFY.FAILURE","message":"Address is invalid"}}',
      })),
      EASYPOST_API_KEY: "EZAK_leftover",
    };
    await expect(buyReturnLabel(env, "easypost", label)).rejects.toThrow("Address is invalid");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reports a failed Shopify call and never retries against the SHOPIFY_SHOP_DOMAIN store", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const env = {
      CLAWNIFY_ORG_ID: "org_1",
      CREDENTIALS: broker(["shopify"], async () => {
        throw new Error("connection expired: reconnect Shopify");
      }),
      SHOPIFY_SHOP_DOMAIN: "other-store.myshopify.com",
      SHOPIFY_ADMIN_TOKEN: "shpat_leftover",
    };
    await expect(lookupOrderByNumber(env, "#1001")).rejects.toThrow("reconnect Shopify");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("does not fall back to an env key when the broker cannot say what is connected", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const env = {
      CLAWNIFY_ORG_ID: "org_1",
      CREDENTIALS: {
        ...broker([], async () => ({})),
        listConnected: async () => {
          throw new Error("broker unavailable");
        },
      } as CredentialBinding,
      SHIPPO_API_KEY: "shippo_leftover",
    };
    await expect(buyReturnLabel(env, "shippo", label)).rejects.toThrow("broker unavailable");
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("no integration connected", () => {
  it("on Clawnify, points to Integrations rather than an env variable", async () => {
    const env = { CLAWNIFY_ORG_ID: "org_1", CREDENTIALS: broker([], async () => ({})) };
    await expect(buyReturnLabel(env, "easypost", label)).rejects.toThrow(
      "Connect EasyPost in Settings → Integrations.",
    );
    await expect(lookupOrderByNumber(env, "#1001")).rejects.toThrow("Connect Shopify in Settings → Integrations.");
  });

  it("outside Clawnify, names the env variable to set", async () => {
    await expect(buyReturnLabel({}, "shippo", label)).rejects.toThrow("Set SHIPPO_API_KEY.");
    await expect(lookupOrderByNumber({}, "#1001")).rejects.toThrow(
      "Set SHOPIFY_SHOP_DOMAIN and SHOPIFY_ADMIN_TOKEN.",
    );
  });
});

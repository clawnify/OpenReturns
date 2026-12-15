import { describe, expect, it } from "vitest";
import { verifyShopifyWebhookHmac } from "./adapters/shopify.js";

describe("verifyShopifyWebhookHmac", () => {
  it("accepts a valid HMAC-SHA256 base64 signature and rejects tampered payloads", async () => {
    const secret = "shpss_test_webhook_secret_123";
    const body = JSON.stringify({ id: 901, status: "requested" });
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      enc.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(body)));
    let bin = "";
    for (const b of sig) bin += String.fromCharCode(b);
    const header = btoa(bin);

    expect(await verifyShopifyWebhookHmac(body, header, secret)).toBe(true);
    expect(await verifyShopifyWebhookHmac(`${body} `, header, secret)).toBe(false);
    expect(await verifyShopifyWebhookHmac(body, "bad-sig", secret)).toBe(false);
    expect(await verifyShopifyWebhookHmac(body, undefined, secret)).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { evaluateReturnPolicy } from "./policy.js";
import type { PolicyConfig } from "./types.js";

function basePolicy(over: Partial<PolicyConfig> = {}): PolicyConfig {
  return {
    merchant_name: "Northlight Supply",
    currency: "USD",
    return_window_days: 30,
    eu_withdrawal_floor_days: 14,
    store_credit_bonus_pct: 10,
    return_shipping_fee_cents: 700,
    restocking_fee_pct: 0,
    auto_approve_max_cents: 15_000,
    keep_item_max_cents: 2_500,
    repeat_returner_limit_90d: 3,
    require_photo_reasons: ["damaged", "defective", "wrong_item"],
    excluded_tags: ["final-sale", "gift-card"],
    free_shipping_resolutions: ["exchange", "store_credit"],
    portal_headline: "Start a return",
    portal_instructions: "Enter order and email",
    warehouse_name: "Northlight Returns",
    warehouse_street1: "410 Industrial Way",
    warehouse_city: "Austin",
    warehouse_state: "TX",
    warehouse_zip: "78704",
    warehouse_country: "US",
    carrier_provider: "easypost",
    refund_policy_url: "https://example.com/returns",
    ...over,
  };
}

describe("evaluateReturnPolicy", () => {
  it("auto-approves an exchange inside the window with free shipping", () => {
    const res = evaluateReturnPolicy(basePolicy(), {
      itemsSubtotalCents: 12_000,
      daysSinceDelivery: 10,
      reason: "too_small",
      resolution: "exchange",
      itemTags: ["apparel"],
      hasPhoto: false,
      priorReturns90d: 0,
    });
    expect(res.verdict).toBe("auto_approve");
    expect(res.shippingFeeCents).toBe(0);
    expect(res.requiresHumanApproval).toBe(false);
    expect(res.netPayoutCents).toBe(12_000);
  });

  it("awards store credit bonus percentage and waives shipping", () => {
    const res = evaluateReturnPolicy(basePolicy(), {
      itemsSubtotalCents: 10_000,
      daysSinceDelivery: 8,
      reason: "changed_mind",
      resolution: "store_credit",
      itemTags: [],
      hasPhoto: false,
      priorReturns90d: 0,
    });
    expect(res.verdict).toBe("auto_approve");
    expect(res.bonusCreditCents).toBe(1_000);
    expect(res.shippingFeeCents).toBe(0);
    expect(res.netPayoutCents).toBe(11_000);
  });

  it("deducts shipping and restocking fees on buyer-remorse cash refunds", () => {
    const res = evaluateReturnPolicy(basePolicy({ restocking_fee_pct: 5 }), {
      itemsSubtotalCents: 10_000,
      daysSinceDelivery: 12,
      reason: "changed_mind",
      resolution: "refund",
      itemTags: [],
      hasPhoto: false,
      priorReturns90d: 0,
    });
    expect(res.verdict).toBe("auto_approve");
    expect(res.shippingFeeCents).toBe(700);
    expect(res.restockingFeeCents).toBe(500);
    expect(res.netPayoutCents).toBe(8_800);
  });

  it("holds high-value cash refunds for human approval", () => {
    const res = evaluateReturnPolicy(basePolicy(), {
      itemsSubtotalCents: 24_000,
      daysSinceDelivery: 6,
      reason: "changed_mind",
      resolution: "refund",
      itemTags: [],
      hasPhoto: false,
      priorReturns90d: 0,
    });
    expect(res.verdict).toBe("hold_for_review");
    expect(res.requiresHumanApproval).toBe(true);
  });

  it("declines buyer-remorse returns outside window and final-sale tagged items", () => {
    const late = evaluateReturnPolicy(basePolicy(), {
      itemsSubtotalCents: 8_000,
      daysSinceDelivery: 42,
      reason: "changed_mind",
      resolution: "refund",
      itemTags: [],
      hasPhoto: false,
      priorReturns90d: 0,
    });
    expect(late.verdict).toBe("decline");
    expect(late.netPayoutCents).toBe(0);

    const finalSale = evaluateReturnPolicy(basePolicy(), {
      itemsSubtotalCents: 8_000,
      daysSinceDelivery: 4,
      reason: "too_small",
      resolution: "exchange",
      itemTags: ["Final-Sale"],
      hasPhoto: false,
      priorReturns90d: 0,
    });
    expect(finalSale.verdict).toBe("decline");
  });

  it("holds damaged final-sale items for human review instead of auto-declining", () => {
    const res = evaluateReturnPolicy(basePolicy(), {
      itemsSubtotalCents: 9_500,
      daysSinceDelivery: 3,
      reason: "damaged",
      resolution: "refund",
      itemTags: ["final-sale"],
      hasPhoto: true,
      priorReturns90d: 0,
    });
    expect(res.verdict).toBe("hold_for_review");
    expect(res.requiresHumanApproval).toBe(true);
    expect(res.shippingFeeCents).toBe(0);
  });

  it("flags repeat returners at or above the 90-day threshold", () => {
    const res = evaluateReturnPolicy(basePolicy(), {
      itemsSubtotalCents: 7_500,
      daysSinceDelivery: 5,
      reason: "changed_mind",
      resolution: "store_credit",
      itemTags: [],
      hasPhoto: false,
      priorReturns90d: 3,
    });
    expect(res.fraudFlag).toBe(true);
    expect(res.verdict).toBe("hold_for_review");
    expect(res.requiresHumanApproval).toBe(true);
  });

  it("approves low-value items as keep_item without shipping fees", () => {
    const res = evaluateReturnPolicy(basePolicy(), {
      itemsSubtotalCents: 1_900,
      daysSinceDelivery: 4,
      reason: "changed_mind",
      resolution: "refund",
      itemTags: [],
      hasPhoto: false,
      priorReturns90d: 0,
    });
    expect(res.verdict).toBe("keep_item");
    expect(res.shippingFeeCents).toBe(0);
    expect(res.netPayoutCents).toBe(1_900);
  });

  it("respects EU 14-day statutory withdrawal floor even if merchant sets shorter window", () => {
    const res = evaluateReturnPolicy(basePolicy({ return_window_days: 7, eu_withdrawal_floor_days: 14 }), {
      itemsSubtotalCents: 6_000,
      daysSinceDelivery: 12,
      reason: "changed_mind",
      resolution: "store_credit",
      itemTags: [],
      hasPhoto: false,
      priorReturns90d: 0,
      isEuOrder: true,
    });
    expect(res.verdict).toBe("auto_approve");
  });
});

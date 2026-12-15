import type { PolicyConfig, PolicyVerdict, ReturnReason, ReturnResolution } from "./types.js";

export interface PolicyEvalInput {
  itemsSubtotalCents: number;
  daysSinceDelivery: number;
  reason: ReturnReason;
  resolution: ReturnResolution;
  itemTags: string[];
  hasPhoto: boolean;
  priorReturns90d: number;
  isEuOrder?: boolean;
}

export interface PolicyEvalResult {
  verdict: PolicyVerdict;
  effectiveWindowDays: number;
  requiresHumanApproval: boolean;
  fraudFlag: boolean;
  fraudReason: string;
  shippingFeeCents: number;
  restockingFeeCents: number;
  bonusCreditCents: number;
  netPayoutCents: number;
  reasons: string[];
}

const MERCHANT_FAULT_REASONS: ReadonlySet<ReturnReason> = new Set([
  "damaged",
  "defective",
  "wrong_item",
  "not_as_described",
]);

/**
 * Evaluate a return request deterministically before calling Shopify.
 *
 * Shopify locks return reasons, shipping fees, and restocking fees once
 * `returnCreate` or `returnRequest` is executed, so every policy rule,
 * fee calculation, and human-approval threshold runs here first.
 */
export function evaluateReturnPolicy(
  policy: PolicyConfig,
  input: PolicyEvalInput,
): PolicyEvalResult {
  const reasons: string[] = [];
  let verdict: PolicyVerdict = "auto_approve";
  let requiresHumanApproval = false;
  let fraudFlag = false;
  let fraudReason = "";

  const normalizedExcluded = new Set(policy.excluded_tags.map((t) => t.trim().toLowerCase()));
  const matchedExcluded = input.itemTags
    .map((t) => t.trim().toLowerCase())
    .filter((t) => normalizedExcluded.has(t));

  const isMerchantFault = MERCHANT_FAULT_REASONS.has(input.reason);
  const effectiveWindow = input.isEuOrder
    ? Math.max(policy.return_window_days, policy.eu_withdrawal_floor_days)
    : policy.return_window_days;

  // 1. Excluded tags (final sale, gift cards, intimate goods)
  // Merchant fault (damaged/wrong item) still escalates to a human instead of auto-declining.
  if (matchedExcluded.length > 0) {
    if (isMerchantFault) {
      verdict = "hold_for_review";
      requiresHumanApproval = true;
      reasons.push(
        `Item carries excluded tag (${matchedExcluded.join(", ")}) but reported as ${input.reason}; held for human review.`,
      );
    } else {
      verdict = "decline";
      reasons.push(
        `Item is excluded from returns by policy tag: ${matchedExcluded.join(", ")}.`,
      );
    }
  }

  // 2. Return window check (respecting EU withdrawal floor when applicable)
  if (input.daysSinceDelivery > effectiveWindow) {
    if (verdict !== "decline") {
      if (isMerchantFault) {
        verdict = "hold_for_review";
        requiresHumanApproval = true;
        reasons.push(
          `Delivered ${input.daysSinceDelivery} days ago (window is ${effectiveWindow} days), held for warranty/fault review.`,
        );
      } else {
        verdict = "decline";
        reasons.push(
          `Delivered ${input.daysSinceDelivery} days ago, outside the ${effectiveWindow}-day return window.`,
        );
      }
    }
  } else if (input.isEuOrder && input.daysSinceDelivery <= policy.eu_withdrawal_floor_days) {
    reasons.push(
      `Within the ${policy.eu_withdrawal_floor_days}-day EU statutory withdrawal window.`,
    );
  }

  // 3. Repeat-returner / abuse screening
  if (
    policy.repeat_returner_limit_90d > 0 &&
    input.priorReturns90d >= policy.repeat_returner_limit_90d
  ) {
    fraudFlag = true;
    fraudReason = `Customer has ${input.priorReturns90d} prior returns in the last 90 days (threshold: ${policy.repeat_returner_limit_90d}).`;
    reasons.push(fraudReason);
    if (verdict !== "decline") {
      verdict = "hold_for_review";
      requiresHumanApproval = true;
    }
  }

  // 4. Photo proof check for damaged / defective / wrong-item claims
  const needsPhoto = policy.require_photo_reasons.includes(input.reason);
  if (needsPhoto && verdict !== "decline") {
    if (!input.hasPhoto) {
      verdict = "hold_for_review";
      requiresHumanApproval = true;
      reasons.push(`Photo proof is required for "${input.reason}" before approving.`);
    } else {
      verdict = "hold_for_review";
      requiresHumanApproval = true;
      reasons.push(`Customer uploaded photo proof for "${input.reason}"; staged for visual check.`);
    }
  }

  // 5. Fees and retention incentives
  const freeShippingForResolution = policy.free_shipping_resolutions.includes(input.resolution);
  const waiveFees = isMerchantFault || input.resolution === "keep_item";

  const shippingFeeCents =
    verdict === "decline" || waiveFees || freeShippingForResolution
      ? 0
      : Math.max(0, policy.return_shipping_fee_cents);

  const restockingFeeCents =
    verdict === "decline" || waiveFees || input.resolution !== "refund"
      ? 0
      : Math.round((input.itemsSubtotalCents * Math.max(0, policy.restocking_fee_pct)) / 100);

  const bonusCreditCents =
    verdict !== "decline" && input.resolution === "store_credit" && policy.store_credit_bonus_pct > 0
      ? Math.round((input.itemsSubtotalCents * policy.store_credit_bonus_pct) / 100)
      : 0;

  // 6. Keep-item rule for low-value items where return shipping destroys margin
  if (
    verdict === "auto_approve" &&
    !fraudFlag &&
    policy.keep_item_max_cents > 0 &&
    input.itemsSubtotalCents > 0 &&
    input.itemsSubtotalCents <= policy.keep_item_max_cents &&
    input.resolution !== "exchange"
  ) {
    verdict = "keep_item";
    reasons.push(
      `Order value is at or below keep-item threshold; approve without return shipment to save postage.`,
    );
  }

  // 7. High-value refund guardrail (requires human sign-off above threshold)
  if (
    verdict !== "decline" &&
    input.resolution === "refund" &&
    policy.auto_approve_max_cents > 0 &&
    input.itemsSubtotalCents > policy.auto_approve_max_cents
  ) {
    verdict = "hold_for_review";
    requiresHumanApproval = true;
    reasons.push(
      `Cash refund exceeds auto-approve cap; held for human sign-off.`,
    );
  }

  const netPayoutCents =
    verdict === "decline"
      ? 0
      : Math.max(
          0,
          input.itemsSubtotalCents + bonusCreditCents - shippingFeeCents - restockingFeeCents,
        );

  if (reasons.length === 0) {
    reasons.push("Meets return window, tag eligibility, and auto-approval rules.");
  }

  return {
    verdict,
    effectiveWindowDays: effectiveWindow,
    requiresHumanApproval,
    fraudFlag,
    fraudReason,
    shippingFeeCents: verdict === "keep_item" ? 0 : shippingFeeCents,
    restockingFeeCents: verdict === "keep_item" ? 0 : restockingFeeCents,
    bonusCreditCents,
    netPayoutCents:
      verdict === "keep_item"
        ? input.itemsSubtotalCents + bonusCreditCents
        : netPayoutCents,
    reasons,
  };
}

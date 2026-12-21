import { describe, expect, it } from "vitest";
import { fatalErrors } from "../src/server/adapters/shopify.js";

describe("fatalErrors", () => {
  it("leaves out a redacted protected customer field, so the rest of the answer is used", () => {
    expect(
      fatalErrors([
        { message: "This app is not approved to use the email field. See https://shopify.dev/docs/apps/launch/protected-customer-data for more details." },
        { message: "This app is not approved to use the displayName field." },
      ]),
    ).toEqual([]);
  });

  it("keeps a denied object and any other error", () => {
    const denied = { message: "This app is not approved to access the Customer object." };
    const throttled = { message: "Throttled" };
    expect(fatalErrors([denied, throttled])).toEqual([denied, throttled]);
  });

  it("has nothing to report for an answer without errors", () => {
    expect(fatalErrors(undefined)).toEqual([]);
  });
});

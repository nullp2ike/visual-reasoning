import { describe, expect, it } from "vitest";
import {
  isBillingError,
  isFatalForProvider,
  isTransient,
} from "../../../bench/assertion/src/failures.js";
import {
  VisualAIAuthError,
  VisualAIConfigError,
  VisualAIProviderError,
  VisualAIRateLimitError,
  VisualAIResponseParseError,
} from "../../../src/errors.js";

describe("isBillingError", () => {
  it("recognises an exhausted account from each provider's wording", () => {
    const messages = [
      '400 {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}',
      '{"error":{"code":402,"message":"Your prepayment credits are depleted.","status":"RESOURCE_EXHAUSTED"}}',
      "429 You exceeded your current quota, please check your plan and billing details.",
      '{"error":{"code":"insufficient_quota"}}',
    ];
    for (const message of messages) {
      expect(isBillingError(new VisualAIProviderError(message, 400))).toBe(true);
    }
    expect(isBillingError(new VisualAIRateLimitError("exceeded your current quota"))).toBe(true);
  });

  it("does not mistake an ordinary provider failure for one", () => {
    expect(isBillingError(new VisualAIProviderError("503 overloaded", 503))).toBe(false);
    expect(isBillingError(new VisualAIRateLimitError("429 too many requests"))).toBe(false);
    expect(isBillingError(new Error("credit balance is too low"))).toBe(false);
  });
});

describe("isFatalForProvider and isTransient", () => {
  const billing = new VisualAIProviderError("Your credit balance is too low", 400);

  it("stops a provider on auth, config and billing errors", () => {
    for (const error of [
      new VisualAIAuthError("bad key"),
      new VisualAIConfigError("no sdk"),
      billing,
    ]) {
      expect(isFatalForProvider(error)).toBe(true);
      expect(isTransient(error)).toBe(false);
    }
  });

  it("retries rate limits, provider errors and network failures", () => {
    for (const error of [
      new VisualAIRateLimitError("429 too many requests"),
      new VisualAIProviderError("503 overloaded", 503),
      new Error("socket hang up"),
    ]) {
      expect(isFatalForProvider(error)).toBe(false);
      expect(isTransient(error)).toBe(true);
    }
  });

  it("retries a response that failed to parse: the next attempt may be well-formed", () => {
    expect(isTransient(new VisualAIResponseParseError("not json", "{"))).toBe(true);
  });

  it("does not retry programming errors or non-errors", () => {
    expect(isTransient(new TypeError("x is not a function"))).toBe(false);
    expect(isTransient("boom")).toBe(false);
  });
});

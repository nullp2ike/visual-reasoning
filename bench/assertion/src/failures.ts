import {
  VisualAIAuthError,
  VisualAIConfigError,
  VisualAIProviderError,
  VisualAIRateLimitError,
} from "../../../src/errors.js";

/**
 * Provider messages that mean the account cannot pay for the call. Providers
 * report this as an ordinary 400, 402 or 429, so it has to be read from the text.
 */
const BILLING_PATTERN =
  /credit balance is too low|credits are depleted|insufficient[_ ]quota|exceeded your current quota|billing/i;

/** The account behind the key is out of credit: no call to this provider can succeed. */
export function isBillingError(error: unknown): boolean {
  return (
    (error instanceof VisualAIProviderError || error instanceof VisualAIRateLimitError) &&
    BILLING_PATTERN.test(error.message)
  );
}

/**
 * Errors that doom every remaining call to the same provider. A sweep stops
 * that provider at the first one instead of failing thousands of calls one by
 * one, each after its full round of retries.
 */
export function isFatalForProvider(error: unknown): boolean {
  return (
    error instanceof VisualAIAuthError ||
    error instanceof VisualAIConfigError ||
    isBillingError(error)
  );
}

/** Worth another attempt: rate limits, provider hiccups and network failures. */
export function isTransient(error: unknown): boolean {
  if (isFatalForProvider(error)) return false;
  if (error instanceof VisualAIRateLimitError) return true;
  if (error instanceof VisualAIProviderError) return true;
  // Generic network failures (fetch/undici/socket errors) are worth retrying.
  return error instanceof Error && !(error instanceof TypeError);
}

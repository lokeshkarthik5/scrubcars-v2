/**
 * What to say when something failed. The API's and the app's own messages are
 * written for people; what fetch throws when the phone can't reach anything
 * ("fetch failed: Could not connect to the server") is not.
 */
const NETWORK = /fetch failed|network request failed|could not connect|timed out|internet connection/i;

export function errorText(error: unknown, fallback: string): string {
  if (!(error instanceof Error) || error instanceof TypeError || NETWORK.test(error.message)) return fallback;
  return error.message;
}

/**
 * D-04: the session isn't a customer's (403 CUSTOMER_REQUIRED). A phone first
 * signed in as garage staff or an owner can still hold one; signing in again
 * fixes it, so Home offers that rather than "check your connection".
 */
export function needsCustomerSignIn(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { status?: unknown }).status === 403 &&
    (error as { code?: unknown }).code === 'CUSTOMER_REQUIRED'
  );
}

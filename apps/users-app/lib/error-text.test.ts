/// <reference types="bun" />
import { expect, test } from 'bun:test';

import { ApiError } from '@repo/core/api/client';

import { errorText, needsCustomerSignIn } from './error-text';

test("a message written for people is kept", () => {
  expect(errorText(new Error("That code doesn't match."), 'x')).toBe("That code doesn't match.");
});

test('what fetch throws, or anything else, says the fallback', () => {
  expect(errorText(new TypeError('Network request failed'), 'Upload failed')).toBe('Upload failed');
  expect(errorText(new Error('fetch failed: Could not connect to the server.'), 'Upload failed')).toBe('Upload failed');
  expect(errorText('nope', 'Upload failed')).toBe('Upload failed');
});

test('a session that is not a customer’s asks for a new sign-in (D-04)', () => {
  expect(needsCustomerSignIn(new ApiError(403, 'Customer access required', 'CUSTOMER_REQUIRED'))).toBe(true);
  expect(needsCustomerSignIn(new ApiError(403, 'Forbidden', 'FORBIDDEN'))).toBe(false);
  expect(needsCustomerSignIn(new ApiError(500, 'Oops', 'CUSTOMER_REQUIRED'))).toBe(false);
  expect(needsCustomerSignIn(new TypeError('fetch failed'))).toBe(false);
  expect(needsCustomerSignIn(null)).toBe(false);
});

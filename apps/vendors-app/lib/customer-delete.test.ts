import { describe, expect, test } from 'bun:test';
import { ApiError } from '@repo/core/api/client';

import { canDeleteCustomer, deleteCustomerError } from './customer-delete';

describe('deleting a customer (P-11)', () => {
  test("only the owner, only the garage's own customers", () => {
    expect(canDeleteCustomer({ id: 'own:1', viaDetlio: false }, true)).toBe(true);
    expect(canDeleteCustomer({ id: 'own:1', viaDetlio: false }, false)).toBe(false);
    expect(canDeleteCustomer({ id: 'detlio:9', viaDetlio: true }, true)).toBe(false);
  });

  test('each refusal in plain words, with their first name', () => {
    expect(deleteCustomerError(new ApiError(409, 'x', 'CUSTOMER_OWES'), 'Ravi Kumar')).toBe(
      'Ravi still owes you money. Mark it paid first, then delete them.'
    );
    expect(deleteCustomerError(new ApiError(409, 'x', 'CUSTOMER_HAS_PLAN'), 'Ravi Kumar')).toBe(
      'Ravi has a monthly plan running. You can delete them once it ends.'
    );
    expect(deleteCustomerError(new ApiError(400, 'x', 'DETLIO_CUSTOMER'), 'Meena')).toBe('Detlio customers come from bookings, so they can’t be deleted.');
  });

  test("anything else: the API's words, or a plain line when the phone is offline", () => {
    expect(deleteCustomerError(new ApiError(404, 'Customer not found.', 'NOT_FOUND'), 'Ravi')).toBe('Customer not found.');
    expect(deleteCustomerError(new TypeError('Network request failed'), 'Ravi')).toBe('Couldn’t delete them. Check your signal and try again.');
  });
});

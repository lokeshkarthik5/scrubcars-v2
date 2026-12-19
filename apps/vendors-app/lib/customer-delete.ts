import { ApiError } from '@repo/core/api/client';
import { t } from '@repo/core/i18n';

import { errorText } from './error-text';

/**
 * Deleting one of the garage's own customers (P-11, DELETE /vendors/me/book/customers/:id):
 * who may be, and the API's refusals in plain words. Old jobs, bills and reminders keep
 * their name; the server never deletes a Detlio customer, one who owes money, or one with a
 * monthly plan running.
 */
export function canDeleteCustomer(row: { id: string; viaDetlio: boolean }, isOwner: boolean): boolean {
  return isOwner && !row.viaDetlio && row.id.startsWith('own:');
}

/** Why it didn't work, for the confirm sheet: the refusals by code, else the API's words. */
export function deleteCustomerError(error: unknown, name: string): string {
  const first = name.trim().split(/\s+/)[0] || name;
  if (error instanceof ApiError) {
    if (error.code === 'CUSTOMER_OWES') return t('{name} still owes you money. Mark it paid first, then delete them.', { name: first });
    if (error.code === 'CUSTOMER_HAS_PLAN') return t('{name} has a monthly plan running. You can delete them once it ends.', { name: first });
    if (error.code === 'DETLIO_CUSTOMER') return t('Detlio customers come from bookings, so they can’t be deleted.');
  }
  return errorText(error, t('Couldn’t delete them. Check your signal and try again.'));
}

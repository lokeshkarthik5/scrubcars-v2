/** The garage list's sorts (GET /vendors `sort`). */
export type VendorSort =
  | 'distance'
  | 'rating'
  | 'price_asc'
  | 'price_desc'
  | 'relevance'
  // "Soonest available": by each garage's first bookable time in the mode
  // asked for; each card then carries that time (Vendor.nextFree).
  | 'soonest'

/** Every sort the list takes. */
export const VENDOR_SORTS: readonly VendorSort[] = ['distance', 'rating', 'price_asc', 'price_desc', 'relevance', 'soonest']

/**
 * A sort named in a link (the list's `?sort=`, so Back keeps the customer's
 * choice), or null for none or one this app does not know.
 */
export function parseVendorSort(raw: string | readonly string[] | null | undefined): VendorSort | null {
  const value = typeof raw === 'string' ? raw : raw?.[0]
  return VENDOR_SORTS.find((sort) => sort === value) ?? null
}

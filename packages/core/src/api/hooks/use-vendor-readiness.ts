import { useQuery } from '@tanstack/react-query'
import { getVendorReadiness } from '../readiness'

/** Every readiness read starts with this, so a settings save can refresh it: invalidateQueries({ queryKey: READINESS_KEY }). */
export const READINESS_KEY = ['vendor-readiness'] as const

/**
 * The garage's "x of y" setup checklist (P-08), for the owner seat only:
 * pass `enabled: false` for staff, who would get a 403. Words and the screen
 * to open for each item: garageReadinessRow (@repo/core/garage-readiness).
 */
export function useVendorReadiness(enabled = true) {
  return useQuery({
    queryKey: READINESS_KEY,
    queryFn: getVendorReadiness,
    enabled,
    staleTime: 30_000,
  })
}

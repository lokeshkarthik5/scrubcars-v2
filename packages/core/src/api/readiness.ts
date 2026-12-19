import { apiClient } from './client'

/**
 * The garage's own setup checklist (P-08): GET /vendors/me/readiness, owner
 * seat only (staff get 403). Built on the server from the same facts as
 * admin's garage checklist (apps/server/src/lib/vendor-readiness.ts
 * garageChecklist). Words and screens for each key: ../garage-readiness.ts.
 */
export type GarageReadinessKey =
  | 'services'
  | 'booking_type'
  | 'address'
  | 'hours'
  | 'pin'
  | 'descriptions'
  | 'bays'
  | 'pickup_terms'
  | 'photos'
  | 'logo'
  | 'car_types'
  | 'doorstep_radius'
  | 'pickup_radius'
  | 'durations'
  | 'documents'

export type GarageReadinessLevel = 'blocking' | 'fix' | 'optional'

export interface GarageReadinessItem {
  /** A key a newer server adds is still a string: show what you know, skip the rest. */
  key: GarageReadinessKey | (string & {})
  /** blocking: customers can't book yet. fix: works, but put it right. optional: nice to have. */
  level: GarageReadinessLevel
  done: boolean
  /** Whether it counts toward doneCount / totalCount ("7 of 9 done"). */
  counted: boolean
}

export interface GarageReadiness {
  /** Blocking first, then fix, then optional. Counted items are always listed; the rest only while not done. */
  items: GarageReadinessItem[]
  doneCount: number
  totalCount: number
}

/** GET /vendors/me/readiness */
export async function getVendorReadiness(): Promise<GarageReadiness> {
  return apiClient<GarageReadiness>('/vendors/me/readiness')
}

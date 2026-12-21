import type { GarageReadiness, GarageReadinessItem, GarageReadinessKey } from './api/readiness'
import { msg } from './i18n/translate'

/**
 * The garage's setup checklist in its own words (P-08), with the garage
 * app's screen that puts each item right (apps/vendors-app routes: the
 * Settings sections are `?section=` of app/(tabs)/settings/index.tsx,
 * lib/settings-logic.ts SETTINGS_SECTIONS). English here, marked with msg():
 * show it as t(row.label).
 *
 * `route` null: nothing in the app changes it (car types are set by Detlio
 * after onboarding), so the row says who to ask instead of opening a screen.
 */
export interface GarageReadinessWords {
  label: string
  route: string | null
}

export const GARAGE_READINESS_WORDS: Record<GarageReadinessKey, GarageReadinessWords> = {
  services: { label: msg('Add your services'), route: '/services' },
  booking_type: { label: msg('Choose how customers book: at your garage or doorstep'), route: '/settings?section=job-types' },
  address: { label: msg('Add your garage address and pincode'), route: '/settings?section=location' },
  hours: { label: msg('Set your opening hours'), route: '/settings?section=hours' },
  pin: { label: msg('Pin your garage on the map'), route: '/settings?section=location' },
  descriptions: { label: msg('Describe your services'), route: '/services' },
  bays: { label: msg('Say how many cars you can take at once'), route: '/settings?section=capacity' },
  pickup_terms: { label: msg('Accept the pickup & drop terms'), route: '/settings?section=pickup' },
  photos: { label: msg('Add photos of your garage'), route: '/photos' },
  logo: { label: msg('Add your logo'), route: '/photos' },
  car_types: { label: msg('Ask Detlio to set the car sizes you take'), route: null },
  doorstep_radius: { label: msg('Set how far you travel for doorstep jobs'), route: '/settings?section=location' },
  pickup_radius: { label: msg('Set how far you pick up cars'), route: '/settings?section=pickup' },
  durations: { label: msg('Add how long each service takes'), route: '/services' },
  documents: { label: msg('Upload your documents'), route: '/settings/documents' },
}

export interface GarageReadinessRow extends GarageReadinessItem, GarageReadinessWords {}

/** One item with its words and screen, or null for a key this app doesn't know yet. */
export function garageReadinessRow(item: GarageReadinessItem): GarageReadinessRow | null {
  const words = (GARAGE_READINESS_WORDS as Record<string, GarageReadinessWords | undefined>)[item.key]
  return words ? { ...item, ...words } : null
}

/** The rows to show, known keys only, in the server's order (blocking, fix, optional). */
export function garageReadinessRows(readiness: GarageReadiness): GarageReadinessRow[] {
  return readiness.items.flatMap((item) => {
    const row = garageReadinessRow(item)
    return row ? [row] : []
  })
}

/** Everything counted is done: the checklist can step aside. */
export function garageReady(readiness: GarageReadiness): boolean {
  return readiness.doneCount >= readiness.totalCount
}

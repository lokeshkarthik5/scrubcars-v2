'use client'

import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useBookDay } from '@repo/core/api/hooks/use-garage-book'
import { getMyVendor } from '@repo/core/api/vendors'
import { useAuthStore } from '@repo/core/stores/auth-store'
import { heldTimes, type HeldTime } from '@/lib/calendar'

/**
 * Whether Enquiries (0088) is on for this garage: the server's ENQUIRIES and
 * GARAGE_BOOK, read from GET /vendors/me (`enquiries.enabled` is both). It
 * has no portal build switch of its own: the inbox is reached from Home's
 * list on today's screens as well as from Garage Book's Home and Business,
 * so a garage without the book's new screens can still keep its calls and
 * walk-ins here. Off, every enquiries page goes to Home and nothing asks
 * the API.
 *
 * Shares GET /vendors/me's cache with useGarageBookOn (same key).
 */
export function useEnquiriesOn(): { on: boolean; known: boolean } {
  const vendorId = useAuthStore((s) => s.activeVendorId)
  const query = useQuery({
    queryKey: ['vendor', 'me', 'garage-book', vendorId ?? 'none'],
    queryFn: getMyVendor,
    enabled: Boolean(vendorId),
    staleTime: 5 * 60_000,
  })
  if (query.data)
    return { on: query.data.enquiries?.enabled === true, known: true }
  return { on: false, known: query.isError }
}

/**
 * The times the garage's own jobs booked from an enquiry hold on a day
 * (0088), for the calendar's Free boxes: read from Garage Book's day while
 * the server has Garage Book on (it is where those jobs live). A job keeps
 * its time even after ENQUIRIES is switched off, so this follows the book.
 */
export function useHeldTimes(day: string, today: string): HeldTime[] {
  const vendorId = useAuthStore((s) => s.activeVendorId)
  const vendor = useQuery({
    queryKey: ['vendor', 'me', 'garage-book', vendorId ?? 'none'],
    queryFn: getMyVendor,
    enabled: Boolean(vendorId),
    staleTime: 5 * 60_000,
  })
  const book = useBookDay(
    day === today ? undefined : day,
    vendor.data?.garageBook?.enabled === true
  )
  return useMemo(() => heldTimes(book.data?.jobs ?? []), [book.data])
}

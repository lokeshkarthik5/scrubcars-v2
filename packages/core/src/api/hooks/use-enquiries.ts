import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import type { EnquiryTab, SourceGroup } from '../../enquiries'
import { BOOK_KEY } from './use-garage-book'
import {
  addEnquiry,
  addEnquiryList,
  addEnquiryNote,
  bookEnquiry,
  deleteEnquiry,
  enquiryPayLink,
  getEnquiries,
  getEnquiry,
  getEnquiryPeople,
  getEnquirySlots,
  getEnquiryStats,
  readEnquiryList,
  updateEnquiry,
  type BookEnquiryInput,
  type EnquiryPatch,
  type NewEnquiry,
  type PayLinkInput,
} from '../enquiries'

/**
 * Enquiries' queries (0088), shared by the web portal and the native app.
 * Every key starts ['book', 'enquiries'], so a write here refreshes the
 * enquiries, and "Book it" (a new job) refreshes the whole book with them.
 * `enabled` follows the ENQUIRIES switch: off, nothing is asked for.
 */
export const ENQUIRIES_KEY = [...BOOK_KEY, 'enquiries'] as const

export function useEnquiries(
  params: { tab: EnquiryTab; source?: SourceGroup; q?: string },
  enabled = true
) {
  return useInfiniteQuery({
    queryKey: [
      ...ENQUIRIES_KEY,
      'list',
      params.tab,
      params.source ?? 'all',
      params.q?.trim() ?? '',
    ],
    queryFn: ({ pageParam }) => getEnquiries({ ...params, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
    refetchInterval: 30_000,
  })
}

/** Home's card: the counts and the newest two. */
export function useEnquirySummary(enabled = true) {
  return useQuery({
    queryKey: [...ENQUIRIES_KEY, 'summary'],
    queryFn: () => getEnquiries({ tab: 'all', limit: 2 }),
    enabled,
    refetchInterval: 60_000,
  })
}

export function useEnquiry(id: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: [...ENQUIRIES_KEY, 'one', id ?? 'none'],
    queryFn: () => getEnquiry(id!),
    enabled: enabled && Boolean(id),
  })
}

export function useEnquiryPeople(enabled = true) {
  return useQuery({
    queryKey: [...ENQUIRIES_KEY, 'people'],
    queryFn: getEnquiryPeople,
    enabled,
    staleTime: 5 * 60_000,
  })
}

export function useEnquirySlots(
  id: string | null | undefined,
  params: { date: string; serviceIds: string[]; durationMins?: number },
  enabled = true
) {
  return useQuery({
    queryKey: [
      ...ENQUIRIES_KEY,
      'slots',
      id ?? 'none',
      params.date,
      params.serviceIds.join(','),
      params.durationMins ?? 0,
    ],
    queryFn: () => getEnquirySlots(id!, params),
    enabled: enabled && Boolean(id),
  })
}

export function useEnquiryStats(month: string | undefined, enabled = true) {
  return useQuery({
    queryKey: [...ENQUIRIES_KEY, 'stats', month ?? 'this'],
    queryFn: () => getEnquiryStats(month),
    enabled,
  })
}

function useRefreshEnquiries() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: ENQUIRIES_KEY })
}

/** After a booking, the book itself changed too (Today, Jobs, Customers). */
function useRefreshBook() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: BOOK_KEY })
}

export function useAddEnquiry() {
  const refresh = useRefreshEnquiries()
  return useMutation({
    mutationFn: (input: NewEnquiry) => addEnquiry(input),
    onSuccess: refresh,
  })
}

export function useUpdateEnquiry() {
  const refresh = useRefreshEnquiries()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: EnquiryPatch }) =>
      updateEnquiry(id, patch),
    onSuccess: refresh,
  })
}

export function useDeleteEnquiry() {
  const refresh = useRefreshEnquiries()
  return useMutation({
    mutationFn: (id: string) => deleteEnquiry(id),
    onSuccess: refresh,
  })
}

export function useAddEnquiryNote() {
  const refresh = useRefreshEnquiries()
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) =>
      addEnquiryNote(id, body),
    onSuccess: refresh,
  })
}

export function useBookEnquiry() {
  const refresh = useRefreshBook()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: BookEnquiryInput }) =>
      bookEnquiry(id, input),
    onSuccess: refresh,
  })
}

export function useEnquiryPayLink() {
  const refresh = useRefreshEnquiries()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: PayLinkInput }) =>
      enquiryPayLink(id, input),
    onSuccess: refresh,
  })
}

export function useReadEnquiryList() {
  return useMutation({ mutationFn: readEnquiryList })
}

export function useAddEnquiryList() {
  const refresh = useRefreshEnquiries()
  return useMutation({ mutationFn: addEnquiryList, onSuccess: refresh })
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { EnquiryDetail } from '../enquiries'
import {
  completeWhatsAppConnect,
  completeWhatsAppHandoff,
  disconnectChannel,
  draftEnquiryReply,
  finishInstagramConnect,
  finishWhatsAppConnect,
  getAdminEnquiriesPilot,
  getEnquiryAutomations,
  getEnquiryChannels,
  getWhatsAppHandoff,
  getWhatsAppSignupConfig,
  pickInstagramAccount,
  publicReplyToEnquiry,
  replyToEnquiry,
  saveEnquiryAutomations,
  setAdminEnquiriesPilot,
  startInstagramConnect,
  type AutomationsInput,
  type ChannelName,
  type EnquiryChannels,
  type WhatsAppFinish,
} from '../enquiry-channels'
import { ENQUIRIES_KEY } from './use-enquiries'

/**
 * Enquiries part B's queries (0089), shared by the web portal and the
 * native app. Keys sit under Enquiries' own, so a reply refreshes the list
 * and a connect refreshes the inbox's banner.
 */
export const CHANNELS_KEY = [...ENQUIRIES_KEY, 'channels'] as const
export const AUTOMATIONS_KEY = [...ENQUIRIES_KEY, 'automations'] as const

export function useEnquiryChannels(enabled = true) {
  return useQuery({
    queryKey: CHANNELS_KEY,
    queryFn: getEnquiryChannels,
    enabled,
    staleTime: 60_000,
  })
}

function useSetChannels() {
  const queryClient = useQueryClient()
  return (data: EnquiryChannels) => {
    queryClient.setQueryData(CHANNELS_KEY, data)
    void queryClient.invalidateQueries({ queryKey: ENQUIRIES_KEY })
  }
}

export function useStartInstagramConnect() {
  return useMutation({ mutationFn: startInstagramConnect })
}

export function usePickInstagramAccount() {
  const set = useSetChannels()
  return useMutation({ mutationFn: pickInstagramAccount, onSuccess: set })
}

/** The owner's finish after Meta's login (`?ig=finish` / `?wa=finish` with `pending`). */
export function useFinishConnect() {
  const set = useSetChannels()
  return useMutation({
    mutationFn: ({
      channel,
      pending,
    }: {
      channel: ChannelName
      pending: string
    }) =>
      channel === 'instagram'
        ? finishInstagramConnect(pending)
        : finishWhatsAppConnect(pending),
    onSuccess: set,
  })
}

export function useWhatsAppSignupConfig() {
  return useMutation({ mutationFn: getWhatsAppSignupConfig })
}

export function useCompleteWhatsAppConnect() {
  const set = useSetChannels()
  return useMutation({
    mutationFn: (input: WhatsAppFinish) => completeWhatsAppConnect(input),
    onSuccess: set,
  })
}

/** The connect page opened from the phone app (no sign-in): its config by the handoff. */
export function useWhatsAppHandoff(handoff: string | null) {
  return useQuery({
    queryKey: ['meta', 'whatsapp-handoff', handoff ?? 'none'],
    queryFn: () => getWhatsAppHandoff(handoff!),
    enabled: Boolean(handoff),
    retry: false,
    staleTime: Infinity,
  })
}

export function useCompleteWhatsAppHandoff() {
  return useMutation({
    mutationFn: (input: WhatsAppFinish & { handoff: string }) =>
      completeWhatsAppHandoff(input),
  })
}

export function useDisconnectChannel() {
  const set = useSetChannels()
  return useMutation({
    mutationFn: (channel: ChannelName) => disconnectChannel(channel),
    onSuccess: set,
  })
}

export function useEnquiryAutomations(enabled = true) {
  return useQuery({
    queryKey: AUTOMATIONS_KEY,
    queryFn: getEnquiryAutomations,
    enabled,
  })
}

export function useSaveEnquiryAutomations() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: AutomationsInput) => saveEnquiryAutomations(input),
    onSuccess: (data) => {
      queryClient.setQueryData(AUTOMATIONS_KEY, data)
      void queryClient.invalidateQueries({ queryKey: CHANNELS_KEY })
    },
  })
}

/** The enquiry's own answer comes back with the reply on it: shown at once, then the list refreshed. */
function useSetEnquiry() {
  const queryClient = useQueryClient()
  return (detail: EnquiryDetail) => {
    queryClient.setQueryData(
      [...ENQUIRIES_KEY, 'one', detail.enquiry.id],
      detail
    )
    void queryClient.invalidateQueries({ queryKey: ENQUIRIES_KEY })
  }
}

export function useReplyToEnquiry() {
  const set = useSetEnquiry()
  const queryClient = useQueryClient()
  return useMutation({
    // A refused reply stays on the thread as failed (with Try again): shown.
    onError: (_error, input) =>
      void queryClient.invalidateQueries({
        queryKey: [...ENQUIRIES_KEY, 'one', input.id],
      }),
    mutationFn: ({
      id,
      text,
      clientId,
    }: {
      id: string
      text: string
      clientId: string
    }) => replyToEnquiry(id, { text, clientId }),
    onSuccess: set,
  })
}

export function usePublicReplyToEnquiry() {
  const set = useSetEnquiry()
  return useMutation({
    mutationFn: ({
      id,
      text,
      clientId,
    }: {
      id: string
      text: string
      clientId: string
    }) => publicReplyToEnquiry(id, { text, clientId }),
    onSuccess: set,
  })
}

export function useDraftEnquiryReply() {
  return useMutation({ mutationFn: (id: string) => draftEnquiryReply(id) })
}

// ─── Admin: the pilot switch ─────────────────────────────────────────────────

const pilotKey = (vendorId: string) =>
  ['admin', 'enquiries-pilot', vendorId] as const

export function useAdminEnquiriesPilot(vendorId: string) {
  return useQuery({
    queryKey: pilotKey(vendorId),
    queryFn: () => getAdminEnquiriesPilot(vendorId),
    enabled: Boolean(vendorId),
  })
}

export function useSetAdminEnquiriesPilot(vendorId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (enabled: boolean) => setAdminEnquiriesPilot(vendorId, enabled),
    onSuccess: (data) => queryClient.setQueryData(pilotKey(vendorId), data),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: pilotKey(vendorId) }),
  })
}

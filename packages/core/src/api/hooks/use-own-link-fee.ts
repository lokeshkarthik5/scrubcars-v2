'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getAdminOwnLinkFee, setAdminOwnLinkFee } from '@repo/core/api/own-link-fee'

export const ownLinkFeeKeys = {
  all: ['own-link-fee'] as const,
  admin: (vendorId: string) => [...ownLinkFeeKeys.all, 'admin', vendorId] as const,
}

/** The garage editor's "Online payment fee" card (0087). */
export function useAdminOwnLinkFee(vendorId: string) {
  return useQuery({
    queryKey: ownLinkFeeKeys.admin(vendorId),
    queryFn: () => getAdminOwnLinkFee(vendorId),
    enabled: Boolean(vendorId),
  })
}

export function useSetAdminOwnLinkFee(vendorId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (percent: number | null) => setAdminOwnLinkFee(vendorId, percent),
    onSuccess: (data) => queryClient.setQueryData(ownLinkFeeKeys.admin(vendorId), data),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ownLinkFeeKeys.admin(vendorId) }),
  })
}

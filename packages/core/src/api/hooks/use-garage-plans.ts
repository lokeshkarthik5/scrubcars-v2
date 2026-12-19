import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  archivePlan,
  cancelPlanSale,
  createPlan,
  getPlans,
  redeemPlan,
  sellPlan,
  updatePlan,
  type NewPlan,
  type PlanPaidVia,
  type PlanPatch,
} from '../garage-plans'
import { BOOK_KEY } from './use-garage-book'

/**
 * Monthly plans' hooks (0091, P-12; API and rules in ../garage-plans.ts).
 * Keys start with ['book'], so every write refreshes Today, the customer's
 * page (BookCustomer.plans) and the takings too.
 *
 *   usePlans(enabled)        owner only: pass false for staff (403)
 *   useCreatePlan()          mutate(NewPlan)
 *   useUpdatePlan()          mutate({ id, patch })
 *   useArchivePlan()         mutate(planId)
 *   useSellPlan()            mutate({ planId, customerId, paidVia, month? })
 *   useCancelPlanSale()      mutate(saleId)
 *   useRedeemPlan()          any seat: mutate({ jobId, subscriptionId })
 *
 * A customer's running plans come with useBookCustomer(id).data.plans; a new
 * walk-in uses one with useAddWalkIn() and `planSubscriptionId`.
 */
export const PLANS_KEY = [...BOOK_KEY, 'plans'] as const

export function usePlans(enabled = true) {
  return useQuery({ queryKey: PLANS_KEY, queryFn: getPlans, enabled })
}

function useRefreshBook() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: BOOK_KEY })
}

export function useCreatePlan() {
  const refresh = useRefreshBook()
  return useMutation({ mutationFn: (input: NewPlan) => createPlan(input), onSuccess: refresh })
}

export function useUpdatePlan() {
  const refresh = useRefreshBook()
  return useMutation({ mutationFn: ({ id, patch }: { id: string; patch: PlanPatch }) => updatePlan(id, patch), onSuccess: refresh })
}

export function useArchivePlan() {
  const refresh = useRefreshBook()
  return useMutation({ mutationFn: (planId: string) => archivePlan(planId), onSuccess: refresh })
}

export function useSellPlan() {
  const refresh = useRefreshBook()
  return useMutation({
    mutationFn: ({ planId, ...input }: { planId: string; customerId: string; paidVia: PlanPaidVia; month?: string }) =>
      sellPlan(planId, input),
    onSuccess: refresh,
  })
}

export function useCancelPlanSale() {
  const refresh = useRefreshBook()
  return useMutation({ mutationFn: (saleId: string) => cancelPlanSale(saleId), onSuccess: refresh })
}

export function useRedeemPlan() {
  const refresh = useRefreshBook()
  return useMutation({
    mutationFn: ({ jobId, subscriptionId }: { jobId: string; subscriptionId: string }) => redeemPlan(jobId, subscriptionId),
    onSuccess: refresh,
  })
}

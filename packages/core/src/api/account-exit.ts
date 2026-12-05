import type { AccountDeletionPreview } from './account'
import { signedBody } from './admin-signer'
import { apiClient } from './client'

/**
 * Staff leave / delete-account requests (0084): a garage staff login's
 * "Leave this garage" and "Delete my account" are requests with a reason
 * that Detlio approves in admin (deletion: within 2 working days). The
 * person can cancel until then. The garage's owner closes the garage
 * instead (garage-closure.ts).
 */
export type ExitKind = 'leave' | 'delete'

export interface ExitRequest {
  id: string
  kind: ExitKind
  status: 'open' | 'cancelled' | 'approved' | 'declined'
  reason: string
  createdAt: string
  /** Decline's note, word for word; null otherwise. */
  teamNote: string | null
  decidedAt: string | null
}

/** Per kind: the open request, else a decline from the last 30 days, else null. */
export interface MyExitRequests {
  leave: ExitRequest | null
  delete: ExitRequest | null
}

/** GET /vendors/me/exit-requests — the person's own, at the active garage. */
export function getMyExitRequests() {
  return apiClient<MyExitRequests>('/vendors/me/exit-requests')
}

/** GET /vendors/me/exit-requests/deletion — what has to finish before a delete request can go. */
export function getExitDeletionPreview() {
  return apiClient<AccountDeletionPreview>('/vendors/me/exit-requests/deletion')
}

/** POST /vendors/me/exit-requests — any seat but the owner's; 409 while one of this kind is open. */
export function requestExit(kind: ExitKind, reason: string) {
  return apiClient<ExitRequest>('/vendors/me/exit-requests', {
    method: 'POST',
    body: JSON.stringify({ kind, reason }),
  })
}

/** POST /vendors/me/exit-requests/cancel — takes back the open request of this kind. */
export function cancelExitRequest(kind: ExitKind) {
  return apiClient<ExitRequest>('/vendors/me/exit-requests/cancel', {
    method: 'POST',
    body: JSON.stringify({ kind }),
  })
}

/** Admin: an open request, with the garage and the person. */
export interface AdminExitRequest extends ExitRequest {
  vendorId: string
  garageName: string
  userId: string
  personName: string
  personPhone: string
}

/** GET /admin/exit-requests — every open request, oldest first. */
export function getOpenExitRequests() {
  return apiClient<AdminExitRequest[]>('/admin/exit-requests')
}

/** GET /admin/vendors/:id/exit-requests — the garage's open requests; onTeam false once the owner removed them. */
export function getGarageExitRequests(vendorId: string) {
  return apiClient<Array<AdminExitRequest & { onTeam: boolean }>>(`/admin/vendors/${vendorId}/exit-requests`)
}

/**
 * POST /admin/exit-requests/:id/approve — runs the leave or the delete for
 * that person; a blocked delete is refused (409) with the blocker's words.
 */
export function approveExitRequest(requestId: string) {
  return apiClient<ExitRequest & { alreadyOffTeam: boolean }>(`/admin/exit-requests/${requestId}/approve`, {
    method: 'POST',
    body: signedBody({}),
  })
}

/** POST /admin/exit-requests/:id/decline — with a note the person reads. */
export function declineExitRequest(requestId: string, note: string) {
  return apiClient<ExitRequest>(`/admin/exit-requests/${requestId}/decline`, {
    method: 'POST',
    body: signedBody({ note }),
  })
}

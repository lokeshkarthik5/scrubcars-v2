import { AppError } from '../../lib/errors.js'
import { logger } from '../../lib/logger.js'
import { alertOps } from '../../lib/ops-alerts.js'
import { accountService } from '../account/account.service.js'
import { membersService } from '../members/members.service.js'
import { accountExitRepository, type ExitRequestRecord } from './account-exit.repository.js'
import type { ExitKind, RequestExitInput } from './account-exit.validation.js'

const log = logger.child({ module: 'account-exit' })

/** A declined request stays on the person's card this long, with the team's note. */
export const DECLINED_SHOWN_DAYS = 30

export interface ExitRequestView {
  id: string
  kind: ExitKind
  status: ExitRequestRecord['status']
  reason: string
  createdAt: string
  /** Decline's note, word for word; null otherwise. */
  teamNote: string | null
  decidedAt: string | null
}

/** The garage app's card: per kind, the open request, else a recent decline, else null. */
export interface MyExitRequests {
  leave: ExitRequestView | null
  delete: ExitRequestView | null
}

export interface AdminExitRequestView extends ExitRequestView {
  vendorId: string
  garageName: string
  userId: string
  personName: string
  personPhone: string
}

type Actor = { sub: string; name: string }

function toView(row: ExitRequestRecord): ExitRequestView {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    reason: row.reason,
    createdAt: row.createdAt.toISOString(),
    teamNote: row.teamNote ?? null,
    decidedAt: row.decidedAt?.toISOString() ?? null,
  }
}

function toAdminView(row: {
  request: ExitRequestRecord
  garageName: string
  personName: string
  personPhone: string
}): AdminExitRequestView {
  return {
    ...toView(row.request),
    vendorId: row.request.vendorId,
    garageName: row.garageName,
    userId: row.request.userId,
    personName: row.personName,
    personPhone: row.personPhone,
  }
}

/** The card's state for one kind, from the person's requests newest first. */
export function shownRequest(rows: ExitRequestRecord[], kind: ExitKind, now: Date): ExitRequestRecord | null {
  const ofKind = rows.filter((row) => row.kind === kind)
  const open = ofKind.find((row) => row.status === 'open')
  if (open) return open
  const latest = ofKind[0]
  if (
    latest?.status === 'declined' &&
    latest.decidedAt &&
    now.getTime() - latest.decidedAt.getTime() < DECLINED_SHOWN_DAYS * 24 * 60 * 60 * 1000
  ) {
    return latest
  }
  return null
}

const KIND_WORDS: Record<ExitKind, { already: string; owner: string }> = {
  leave: {
    already: 'You have already asked to leave this garage. Detlio will act on it soon.',
    owner: "The garage's owner can't leave it. To stop for good, ask Detlio to close the garage.",
  },
  delete: {
    already: 'You have already asked to delete your account. Detlio will act within 2 working days.',
    owner: "The garage's owner can't delete their login while the garage is open. Ask Detlio to close the garage first.",
  },
}

function notOpen() {
  return new AppError(
    409,
    'There is no open request to cancel: Detlio may have acted on it already. Reload to see.',
    'EXIT_REQUEST_NOT_OPEN'
  )
}

function noLongerOpen() {
  return new AppError(
    409,
    'This request is no longer open: the person may have cancelled it, or someone acted on it. Reload to see.',
    'EXIT_REQUEST_NOT_OPEN'
  )
}

/**
 * Who may ask: a seat at the garage that is not its owner, signed in as
 * themselves. A Detlio support session is refused (the person's own
 * decision); the owner closes the garage instead.
 */
async function staffSeat(vendorId: string, actorId: string, viaSupport: boolean, kind: ExitKind) {
  if (viaSupport) {
    throw new AppError(403, 'Only the person themselves can ask this.', 'EXIT_REQUEST_SELF_ONLY')
  }
  const garage = await accountExitRepository.findGarage(vendorId)
  if (!garage) throw new AppError(404, 'Vendor profile not found', 'VENDOR_NOT_FOUND')
  if (garage.ownerId === actorId) {
    throw new AppError(403, KIND_WORDS[kind].owner, 'GARAGE_OWNER_CANNOT_EXIT')
  }
  return garage
}

/**
 * Staff leave / delete-account requests (0084). A garage staff login's
 * "Leave this garage" and "Delete my account" are requests with a reason the
 * Detlio team approves or declines in admin, like the owner's Close my
 * garage (modules/garage-closure). The person can cancel until then.
 * Approving runs the existing leave (membersService.leaveCompany) or the
 * existing deletion (accountService.deleteAccount) for that person; a
 * deletion blocked by something open (a booking, money owed) refuses the
 * approval with the blocker's words, and the request stays open.
 */
export const accountExitService = {
  async mine(vendorId: string, actorId: string, viaSupport: boolean, now = new Date()): Promise<MyExitRequests> {
    // A support session acts as nobody at the garage: nothing to show.
    if (viaSupport) return { leave: null, delete: null }
    const rows = await accountExitRepository.listMine(actorId, vendorId)
    const leave = shownRequest(rows, 'leave', now)
    const del = shownRequest(rows, 'delete', now)
    return { leave: leave ? toView(leave) : null, delete: del ? toView(del) : null }
  },

  /**
   * The delete request's sheet: what has to finish first, the same blockers
   * as a customer's own delete (without "ask from the garage app", which is
   * this). Owning a garage is one of them.
   */
  async deletionPreview(actorId: string, viaSupport: boolean) {
    if (viaSupport) {
      throw new AppError(403, 'Only the person themselves can ask this.', 'EXIT_REQUEST_SELF_ONLY')
    }
    return accountService.deletionPreview(actorId, new Date(), 'staffRequest')
  },

  async request(vendorId: string, actorId: string, viaSupport: boolean, input: RequestExitInput) {
    const garage = await staffSeat(vendorId, actorId, viaSupport, input.kind)
    if (input.kind === 'delete') {
      // Refused now if something has to finish first; checked again on approval.
      const preview = await accountService.deletionPreview(actorId, new Date(), 'staffRequest')
      const [first] = preview.blockers
      if (first) throw new AppError(409, first.message, first.code)
    }
    const created = await accountExitRepository.insert({
      userId: actorId,
      vendorId,
      kind: input.kind,
      reason: input.reason,
    })
    if (!created) throw new AppError(409, KIND_WORDS[input.kind].already, 'EXIT_ALREADY_REQUESTED')
    const person = (await accountExitRepository.userName(actorId))?.trim() || 'A staff member'
    log.warn({ vendorId, userId: actorId, kind: input.kind, requestId: created.id }, 'account_exit:requested')
    alertOps({
      kind: 'staff_exit_requested',
      vendorId,
      garage: garage.businessName,
      person,
      exit: input.kind,
      reason: input.reason,
    })
    return toView(created)
  },

  async cancel(vendorId: string, actorId: string, viaSupport: boolean, kind: ExitKind) {
    const garage = await staffSeat(vendorId, actorId, viaSupport, kind)
    const cancelled = await accountExitRepository.cancelOpen(actorId, vendorId, kind, new Date())
    if (!cancelled) throw notOpen()
    const person = (await accountExitRepository.userName(actorId))?.trim() || 'A staff member'
    log.info({ vendorId, userId: actorId, kind, requestId: cancelled.id }, 'account_exit:cancelled')
    alertOps({ kind: 'staff_exit_cancelled', vendorId, garage: garage.businessName, person, exit: kind })
    return toView(cancelled)
  },

  /** Admin: every open request, oldest first (the Garages list). */
  async listOpen(): Promise<AdminExitRequestView[]> {
    const rows = await accountExitRepository.listOpen()
    return rows.map(toAdminView)
  },

  /** Admin: one garage's open requests, and whether each person is still on its team. */
  async listForGarage(vendorId: string): Promise<Array<AdminExitRequestView & { onTeam: boolean }>> {
    const rows = await accountExitRepository.listOpenForGarage(vendorId)
    return rows.map((row) => ({ ...toAdminView(row), onTeam: row.seatStatus === 'active' }))
  },

  /**
   * Approve: claims the request (so the person can't cancel it underneath),
   * runs the leave or the delete for THAT person, and audits it. If the
   * leave or delete is refused (an open booking, money owed, they became the
   * owner), the request is put back to open and the refusal is the answer.
   * A leave whose seat is already gone (the owner removed them from Team)
   * just closes as approved.
   *
   * Approving a delete is the owner's alone (5 Dec 2026): the owner's admin
   * login or the shared break-glass login (`canDeleteAnything`). Anyone else
   * on the team can approve a leave, and decline either.
   */
  async approve(requestId: string, actor: Actor & { owner: boolean }, now = new Date()) {
    const request = await accountExitRepository.findById(requestId)
    if (!request) throw new AppError(404, 'Request not found', 'EXIT_REQUEST_NOT_FOUND')
    if (request.status !== 'open') throw noLongerOpen()
    if (request.kind === 'delete' && !actor.owner) {
      throw new AppError(403, 'Only the owner can approve a login delete.', 'ADMIN_OWNER_ONLY')
    }
    const garage = await accountExitRepository.findGarage(request.vendorId)

    const claimed = await accountExitRepository.claim(requestId, actor.name, now)
    if (!claimed) throw noLongerOpen()

    let alreadyOffTeam = false
    let alsoClosed = 0
    try {
      if (request.kind === 'leave') {
        try {
          await membersService.leaveCompany(request.vendorId, request.userId)
        } catch (error) {
          if (!(error instanceof AppError && error.code === 'MEMBER_NOT_FOUND')) throw error
          alreadyOffTeam = true
        }
      } else {
        await accountService.deleteAccount(request.userId, now, 'staffRequest')
      }
    } catch (error) {
      try {
        await accountExitRepository.unclaim(requestId, new Date())
      } catch (unclaimError) {
        log.error({ requestId, err: unclaimError }, 'account_exit:unclaim_failed')
      }
      throw error
    }

    if (request.kind === 'delete') {
      alsoClosed = await accountExitRepository.approveOthersOpen(request.userId, requestId, actor.name, now)
    }
    await accountExitRepository.audit('staff_exit_approved', actor, request, garage?.businessName ?? null, {
      reason: request.reason,
      alreadyOffTeam,
      otherRequestsClosed: alsoClosed,
    })
    log.warn({ requestId, kind: request.kind, userId: request.userId, by: actor.name }, 'account_exit:approved')
    return { ...toView(claimed), alreadyOffTeam }
  },

  /** Decline, with a note the person reads on their card; audited. */
  async decline(requestId: string, note: string, actor: Actor, now = new Date()) {
    const request = await accountExitRepository.findById(requestId)
    if (!request) throw new AppError(404, 'Request not found', 'EXIT_REQUEST_NOT_FOUND')
    const declined = await accountExitRepository.decline(requestId, note.trim(), actor.name, now)
    if (!declined) throw noLongerOpen()
    const garage = await accountExitRepository.findGarage(request.vendorId)
    await accountExitRepository.audit('staff_exit_declined', actor, declined, garage?.businessName ?? null, {
      reason: request.reason,
      note: declined.teamNote,
    })
    log.info({ requestId, kind: request.kind, userId: request.userId, by: actor.name }, 'account_exit:declined')
    return toView(declined)
  },
}

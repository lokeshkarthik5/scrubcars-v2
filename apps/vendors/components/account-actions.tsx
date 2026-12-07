'use client'

import { useEffect, useState } from 'react'
import { toast } from 'react-toastify'
import { useT } from '@repo/core/i18n'
import { ConfirmSheet } from '@repo/ui/sc/confirm-sheet'
import { ScButton } from '@repo/ui/sc/button'
import { ScCard } from '@repo/ui/sc/card'
import { ScTextarea } from '@repo/ui/sc/input'
import { ScSheet } from '@repo/ui/sc/modal'
import { SectionHeader } from '@repo/ui/sc/section-header'
import type { AccountDeletionPreview } from '@repo/core/api/account'
import {
  cancelExitRequest,
  getExitDeletionPreview,
  getMyExitRequests,
  requestExit,
  type ExitKind,
  type ExitRequest,
  type MyExitRequests,
} from '@repo/core/api/account-exit'
import { subscribeToSupportSession } from '@repo/core/api/client'
import {
  cancelGarageClosure,
  getMyClosureRequest,
  requestGarageClosure,
  type ClosureRequest,
} from '@repo/core/api/garage-closure'
import { useAuthStore } from '@repo/core/stores/auth-store'

const DATE = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })

/**
 * The account's way out of a garage, in one place (0066), on Settings →
 * Account (owner and admin seats) and on /account (every seat):
 *
 *   the owner: "Close my garage" (a request with a reason Detlio acts on;
 *     cancellable until then)
 *   any other seat: "Leave <garage>", and "Delete my account": since 0084
 *     requests with a reason too, which Detlio approves (deletion within 2
 *     working days); cancellable until then
 *
 * Nothing here in a Detlio support session: those are the garage's people's
 * own decisions.
 */
export function AccountActions() {
  const isOwner = useAuthStore((s) => s.isOwner)
  const vendor = useAuthStore((s) => s.vendor)
  const [support, setSupport] = useState(false)
  useEffect(() => subscribeToSupportSession(setSupport), [])

  if (support || !vendor) return null

  return isOwner ? (
    <CloseGarage key={vendor.id} garageName={vendor.businessName} />
  ) : (
    <StaffExit key={vendor.id} garageName={vendor.businessName} />
  )
}

function CloseGarage({ garageName }: { garageName: string }) {
  const t = useT()
  const [request, setRequest] = useState<ClosureRequest | null | undefined>(undefined)
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState(false)

  useEffect(() => {
    let cancelled = false
    getMyClosureRequest()
      .then((open) => {
        if (!cancelled) setRequest(open)
      })
      .catch(() => {
        // An API without the route yet: the card stays hidden.
        if (!cancelled) setRequest(undefined)
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (request === undefined) return null

  const send = async () => {
    if (reason.trim().length < 3) {
      setError(t('Say why you want to close the garage.'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      setRequest(await requestGarageClosure(reason.trim()))
      setAsking(false)
      setReason('')
      toast.success(t('Request sent. Detlio will call you.'))
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Could not send the request'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="flex flex-col gap-3">
      <SectionHeader title={t('Close my garage')} />
      <ScCard className="flex flex-col gap-3">
        {request ? (
          <>
            <p role="status" className="text-[14px] text-text-primary">
              {t('You asked to close {garage} on {date}. Detlio will call you before anything changes.', {
                garage: garageName,
                date: DATE.format(new Date(request.createdAt)),
              })}
            </p>
            <p className="text-[13px] text-text-secondary">“{request.reason}”</p>
            <ScButton variant="outline" size="md" onClick={() => setCancelling(true)}>
              {t('Cancel the request')}
            </ScButton>
          </>
        ) : (
          <>
            <p className="text-[13px] text-text-secondary">
              {t(
                'Stopping for good? Ask Detlio to close {garage}. We call you first; your bookings still to come are cancelled and refunded, and the garage leaves Detlio. You can cancel the request until we act.',
                { garage: garageName }
              )}
            </p>
            <ScButton variant="danger-outline" size="md" onClick={() => setAsking(true)}>
              {t('Close my garage')}
            </ScButton>
          </>
        )}
      </ScCard>

      <ScSheet
        open={asking}
        onClose={() => !busy && setAsking(false)}
        dismissible={!busy}
        aria-label={t('Close my garage')}
      >
        <div className="flex flex-col gap-3 px-5 pt-1">
          <h2 className="text-[17px] font-semibold text-text-primary">
            {t('Close {garage}?', { garage: garageName })}
          </h2>
          <p className="text-[14px] text-text-secondary">
            {t('This asks Detlio to close the garage. Nothing changes until we call you.')}
          </p>
          <ScTextarea
            label={t('Why are you closing?')}
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          {error && (
            <p role="alert" className="text-[14px] text-error">
              {error}
            </p>
          )}
          <div className="mt-2 flex flex-col gap-2.5">
            <ScButton variant="danger-outline" onClick={() => void send()} disabled={busy}>
              {busy ? t('Sending…') : t('Send request')}
            </ScButton>
            <ScButton variant="outline" onClick={() => setAsking(false)} disabled={busy}>
              {t('Keep the garage open')}
            </ScButton>
          </div>
        </div>
      </ScSheet>

      <ConfirmSheet
        open={cancelling}
        onClose={() => setCancelling(false)}
        onConfirm={async () => {
          try {
            await cancelGarageClosure()
            setRequest(null)
            setCancelling(false)
            toast.success(t('Request cancelled. Your garage stays open.'))
          } catch (err) {
            toast.error(
              err instanceof Error ? err.message : t('Could not cancel the request')
            )
            setCancelling(false)
            setRequest(await getMyClosureRequest().catch(() => null))
          }
        }}
        level="light"
        title={t('Keep your garage open?')}
        body={t('This cancels your request to close the garage.')}
        confirmLabel={t('Cancel the request')}
        cancelLabel={t('Back')}
      />
    </section>
  )
}

/**
 * A staff seat's two requests (0084): the person's own, at the active
 * garage. Nothing while the API has no such route yet.
 */
function StaffExit({ garageName }: { garageName: string }) {
  const [mine, setMine] = useState<MyExitRequests | undefined>(undefined)

  useEffect(() => {
    let cancelled = false
    getMyExitRequests()
      .then((data) => {
        if (!cancelled) setMine(data)
      })
      .catch(() => {
        if (!cancelled) setMine(undefined)
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (!mine) return null

  const reload = async () => setMine(await getMyExitRequests().catch(() => mine))
  const set = (kind: ExitKind, request: ExitRequest | null) => setMine((m) => (m ? { ...m, [kind]: request } : m))

  return (
    <>
      <ExitCard kind="leave" garageName={garageName} request={mine.leave} onChange={set} onStale={reload} />
      <ExitCard kind="delete" garageName={garageName} request={mine.delete} onChange={set} onStale={reload} />
    </>
  )
}

function ExitCard({
  kind,
  garageName,
  request,
  onChange,
  onStale,
}: {
  kind: ExitKind
  garageName: string
  request: ExitRequest | null
  onChange: (kind: ExitKind, request: ExitRequest | null) => void
  onStale: () => Promise<void>
}) {
  const t = useT()
  const [asking, setAsking] = useState(false)
  const [preview, setPreview] = useState<AccountDeletionPreview | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const leave = kind === 'leave'
  const open = request?.status === 'open' ? request : null
  const declined = request?.status === 'declined' ? request : null
  // A delete request waits on its checks; a leave can always be sent.
  const canSend = leave || Boolean(preview?.canDelete)

  const start = async () => {
    setAsking(true)
    setReason('')
    setError(null)
    setPreview(null)
    if (leave) return
    try {
      setPreview(await getExitDeletionPreview())
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Could not check your account'))
    }
  }

  const send = async () => {
    if (reason.trim().length < 3) {
      setError(leave ? t('Say why you want to leave.') : t('Say why you want to delete your account.'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      onChange(kind, await requestExit(kind, reason.trim()))
      setAsking(false)
      setReason('')
      toast.success(
        leave ? t('Request sent. Nothing changes until Detlio approves it.') : t('Request sent. Detlio will act within 2 working days.')
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Could not send the request'))
    } finally {
      setBusy(false)
    }
  }

  const title = leave ? t('Leave this garage') : t('Delete my account')
  const sheetLabel = leave ? t('Leave {garage}', { garage: garageName }) : t('Delete my account')

  return (
    <section className="flex flex-col gap-3">
      <SectionHeader title={title} />
      <ScCard className="flex flex-col gap-3">
        {open ? (
          <>
            <p role="status" className="text-[14px] text-text-primary">
              {leave
                ? t('You asked to leave {garage} on {date}. Nothing changes until Detlio approves it.', {
                    garage: garageName,
                    date: DATE.format(new Date(open.createdAt)),
                  })
                : t('You asked to delete your account on {date}. Detlio will act within 2 working days.', {
                    date: DATE.format(new Date(open.createdAt)),
                  })}
            </p>
            <p className="whitespace-pre-wrap break-words text-[13px] text-text-secondary">“{open.reason}”</p>
            <ScButton variant="outline" size="md" onClick={() => setCancelling(true)}>
              {t('Cancel the request')}
            </ScButton>
          </>
        ) : (
          <>
            {declined && (
              <div role="status" className="flex flex-col gap-1 rounded-[12px] border border-border bg-surface px-3 py-2.5">
                <p className="text-[14px] text-text-primary">
                  {t('Detlio declined your request on {date}.', {
                    date: DATE.format(new Date(declined.decidedAt ?? declined.createdAt)),
                  })}
                </p>
                {declined.teamNote && (
                  <p className="whitespace-pre-wrap break-words text-[13px] text-text-secondary">“{declined.teamNote}”</p>
                )}
              </div>
            )}
            <p className="text-[13px] text-text-secondary">
              {leave
                ? t(
                    'Stop working with {garage} on Detlio. Ask Detlio with a short reason; once we approve it, you lose access to its bookings. The owner can add you again.',
                    { garage: garageName }
                  )
                : t(
                    "Ask Detlio to delete your login: your name, number and every garage you can open here. Detlio acts within 2 working days. Jobs you did stay on the garages' records, without your name."
                  )}
            </p>
            <ScButton variant={leave ? 'outline' : 'danger-outline'} size="md" onClick={() => void start()}>
              {sheetLabel}
            </ScButton>
          </>
        )}
      </ScCard>

      <ScSheet open={asking} onClose={() => !busy && setAsking(false)} dismissible={!busy} aria-label={sheetLabel}>
        <div className="flex flex-col gap-3 px-5 pt-1">
          <h2 className="text-[17px] font-semibold text-text-primary">
            {leave ? t('Leave {garage}?', { garage: garageName }) : t('Delete your account?')}
          </h2>
          {!leave && !preview && !error && (
            <p role="status" className="text-[14px] text-text-secondary">
              {t('Checking your account…')}
            </p>
          )}
          {!leave && preview && !preview.canDelete && (
            <ul aria-label={t('Before you can delete')} className="flex flex-col gap-2">
              {preview.blockers.map((blocker) => (
                <li
                  key={blocker.code}
                  className="rounded-[12px] border border-border bg-surface px-3 py-2.5 text-[14px] text-text-primary"
                >
                  {blocker.message}
                </li>
              ))}
            </ul>
          )}
          {canSend && (
            <>
              <p className="text-[14px] text-text-secondary">
                {leave
                  ? t("This asks Detlio to take you off the garage. Nothing changes until we approve it; then you'll no longer see its bookings or act for it.")
                  : t(
                      "This asks Detlio to delete your login. Within 2 working days you leave every garage and you're signed out on every device. That can't be undone; you can cancel the request until then."
                    )}
              </p>
              <ScTextarea
                label={leave ? t('Why are you leaving?') : t('Why are you deleting your account?')}
                rows={3}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                disabled={busy}
              />
            </>
          )}
          {error && (
            <p role="alert" className="text-[14px] text-error">
              {error}
            </p>
          )}
          <div className="mt-2 flex flex-col gap-2.5">
            {canSend && (
              <ScButton variant="danger-outline" onClick={() => void send()} disabled={busy}>
                {busy ? t('Sending…') : t('Send request')}
              </ScButton>
            )}
            <ScButton variant="outline" onClick={() => setAsking(false)} disabled={busy}>
              {leave ? t('Stay') : canSend ? t('Keep my account') : t('Close')}
            </ScButton>
          </div>
        </div>
      </ScSheet>

      <ConfirmSheet
        open={cancelling}
        onClose={() => setCancelling(false)}
        onConfirm={async () => {
          try {
            await cancelExitRequest(kind)
            onChange(kind, null)
            setCancelling(false)
            toast.success(
              leave ? t('Request cancelled. You stay at {garage}.', { garage: garageName }) : t('Request cancelled. Your account stays.')
            )
          } catch (err) {
            toast.error(err instanceof Error ? err.message : t('Could not cancel the request'))
            setCancelling(false)
            await onStale()
          }
        }}
        level="light"
        title={leave ? t('Stay at {garage}?', { garage: garageName }) : t('Keep your account?')}
        body={leave ? t('This cancels your request to leave the garage.') : t('This cancels your request to delete your account.')}
        confirmLabel={t('Cancel the request')}
        cancelLabel={t('Back')}
      />
    </section>
  )
}

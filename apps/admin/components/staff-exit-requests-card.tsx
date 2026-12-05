'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { IconUserMinus } from '@tabler/icons-react'
import { ScButton } from '@repo/ui/sc/button'
import { ScCard } from '@repo/ui/sc/card'
import {
  approveExitRequest,
  declineExitRequest,
  getGarageExitRequests,
  getOpenExitRequests,
  type AdminExitRequest,
} from '@repo/core/api/account-exit'
import { errorMessage } from '@repo/core/api/hooks/use-discounts'
import { SignedAs } from '@/components/signed-as'
import { useCanDeleteAnything } from '@/components/owner-delete'
import { formatWhen } from '@/lib/bookings'

export const exitRequestsKey = (vendorId: string) => ['admin-exit-requests', vendorId] as const
const ALL_KEY = ['admin-exit-requests'] as const

const TEXTAREA =
  'min-h-[72px] w-full resize-y rounded-[10px] border border-border bg-surface px-3 py-2 text-[13px] text-text-primary placeholder:text-text-muted focus:border-text-secondary focus:outline-none'

/**
 * Staff leave / delete-account requests (0084) on the garage page, under the
 * owner's Close my garage: each open request with the person, their number,
 * what they ask, why and when, and Approve / Decline. Approve runs the leave
 * or the delete for THAT person (the server refuses a blocked delete with
 * the reason, and the request stays open); Decline needs a note the person
 * reads. Nothing while none are open, or the API has no such route yet.
 */
export function StaffExitRequestsCard({ vendorId, inBin }: { vendorId: string; inBin: boolean }) {
  const { data } = useQuery({
    queryKey: exitRequestsKey(vendorId),
    queryFn: () => getGarageExitRequests(vendorId),
    retry: false,
  })
  const [notice, setNotice] = useState<string | null>(null)

  if (inBin) return null
  if ((!data || data.length === 0) && !notice) return null

  return (
    <div className="flex flex-col gap-2">
      {notice && (
        <p role="status" className="rounded-[14px] border border-border bg-surface px-4 py-3 text-[13px] text-text-primary">
          {notice}
        </p>
      )}
      {data?.map((request) => (
        <ExitRequestItem key={request.id} vendorId={vendorId} request={request} onDone={setNotice} />
      ))}
    </div>
  )
}

function ExitRequestItem({
  vendorId,
  request,
  onDone,
}: {
  vendorId: string
  request: AdminExitRequest & { onTeam: boolean }
  onDone: (notice: string) => void
}) {
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const [declining, setDeclining] = useState(false)
  const [note, setNote] = useState('')
  const leave = request.kind === 'leave'
  const name = request.personName
  // Approving a delete is the owner's alone (the API refuses anyone else).
  const owner = useCanDeleteAnything()
  const canApprove = leave || owner

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: exitRequestsKey(vendorId) })
    void queryClient.invalidateQueries({ queryKey: ALL_KEY })
  }
  const approve = useMutation({
    mutationFn: () => approveExitRequest(request.id),
    onSuccess: (result) => {
      onDone(
        leave
          ? result.alreadyOffTeam
            ? `${name} was already off the team. The request is closed.`
            : `${name} is off this garage's team.`
          : `${name}'s login is deleted. They are signed out everywhere.`
      )
      refresh()
    },
    onError: () => setConfirming(false),
  })
  const decline = useMutation({
    mutationFn: () => declineExitRequest(request.id, note.trim()),
    onSuccess: () => {
      onDone(`Declined. ${name} sees your note in the garage app.`)
      refresh()
    },
  })
  const busy = approve.isPending || decline.isPending
  const error = approve.error ?? decline.error

  return (
    <ScCard className="flex flex-col gap-2 border-warning/50">
      <p className="flex items-center gap-1.5 text-[13px] font-semibold text-text-primary">
        <IconUserMinus size={16} aria-hidden className="shrink-0" />
        {leave ? `${name} asks to leave this garage` : `${name} asks to delete their login`}
      </p>
      <p className="text-[12.5px] text-text-secondary">
        <span className="font-numeric">{request.personPhone}</span> · {leave ? 'Leave' : 'Delete account'} ·{' '}
        <span className="font-numeric">{formatWhen(request.createdAt)}</span>
      </p>
      <p className="whitespace-pre-wrap break-words text-[13px] text-text-primary">“{request.reason}”</p>
      <p className="text-[12px] text-text-secondary">
        {leave
          ? request.onTeam
            ? 'Approve takes them off this garage now (their login stays). Same as the owner removing them from Team.'
            : 'They are already off the team (the owner removed them). Approve just closes the request.'
          : 'The app told them Detlio acts within 2 working days. Approve deletes the login now, like a customer’s own delete: they leave every garage and are signed out everywhere. Anything still open (a booking, money owed) stops it and is shown here.'}
      </p>

      {error && (
        <p role="alert" className="text-[12.5px] text-error">
          {errorMessage(error, "Couldn't save. Try again.")}
        </p>
      )}

      {declining ? (
        <div className="flex flex-col gap-2">
          <label htmlFor={`exit-note-${request.id}`} className="text-[12.5px] text-text-secondary">
            Note to {name} (they see it word for word)
          </label>
          <textarea
            id={`exit-note-${request.id}`}
            value={note}
            maxLength={500}
            onChange={(event) => setNote(event.target.value)}
            className={TEXTAREA}
          />
          <SignedAs />
          <div className="flex flex-wrap gap-2">
            <ScButton
              variant="primary"
              fullWidth={false}
              disabled={busy || note.trim().length === 0}
              onClick={() => decline.mutate()}
              className="min-h-11 px-4 text-[13px]"
            >
              {decline.isPending ? 'Declining…' : 'Decline'}
            </ScButton>
            <ScButton
              variant="secondary"
              fullWidth={false}
              disabled={busy}
              onClick={() => setDeclining(false)}
              className="min-h-11 px-4 text-[13px]"
            >
              Back
            </ScButton>
          </div>
        </div>
      ) : confirming ? (
        <div className="flex flex-col gap-2">
          <p className="text-[13px] font-medium text-text-primary">
            {leave ? `Take ${name} off this garage?` : `Delete ${name}'s login? This can't be undone.`}
          </p>
          <SignedAs />
          <div className="flex flex-wrap gap-2">
            <ScButton
              variant="primary"
              fullWidth={false}
              disabled={busy}
              onClick={() => approve.mutate()}
              className="min-h-11 px-4 text-[13px]"
            >
              {approve.isPending ? 'Approving…' : leave ? 'Yes, take them off' : 'Yes, delete the login'}
            </ScButton>
            <ScButton
              variant="secondary"
              fullWidth={false}
              disabled={busy}
              onClick={() => setConfirming(false)}
              className="min-h-11 px-4 text-[13px]"
            >
              Back
            </ScButton>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {canApprove ? (
            <ScButton
              variant="secondary"
              fullWidth={false}
              disabled={busy}
              onClick={() => {
                approve.reset()
                setConfirming(true)
              }}
              className="min-h-11 px-4 text-[13px]"
            >
              Approve
            </ScButton>
          ) : (
            <p className="text-[12px] text-text-secondary">Only the owner can approve a login delete.</p>
          )}
          <ScButton
            variant="secondary"
            fullWidth={false}
            disabled={busy}
            onClick={() => {
              approve.reset()
              setDeclining(true)
            }}
            className="min-h-11 px-4 text-[13px]"
          >
            Decline
          </ScButton>
        </div>
      )}
    </ScCard>
  )
}

/**
 * The Garages list's line for open staff requests (0084), beside the
 * closure line: each garage by name, linking to its page where the
 * requests are. Nothing while none are open, or the API has no such route.
 */
export function StaffExitRequestsNotice() {
  const { data } = useQuery({ queryKey: ALL_KEY, queryFn: getOpenExitRequests, retry: false })
  if (!data || data.length === 0) return null
  const garages = [...new Map(data.map((request) => [request.vendorId, request.garageName])).entries()]
  return (
    <section
      aria-label="Staff asking to leave or delete their login"
      className="flex flex-col gap-1.5 rounded-[14px] border border-warning/40 bg-warning-muted px-4 py-3"
    >
      <p className="text-[13px] font-semibold text-text-primary">
        <span className="font-numeric">{data.length}</span>{' '}
        {data.length === 1 ? 'staff request' : 'staff requests'} to leave or delete a login
      </p>
      <ul className="flex flex-wrap gap-x-3 gap-y-1">
        {garages.map(([vendorId, garageName]) => (
          <li key={vendorId}>
            <Link
              href={`/vendors/${vendorId}/edit`}
              className="inline-flex min-h-11 items-center text-[13px] text-text-primary underline underline-offset-2"
            >
              {garageName}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

'use client'

import { useId, useState } from 'react'
import { ScSwitch } from '@repo/ui/sc/switch'
import { errorMessage } from '@repo/core/api/hooks/use-discounts'
import type { ConnectionStatus } from '@repo/core/api/enquiry-channels'
import { useAdminEnquiriesPilot, useSetAdminEnquiriesPilot } from '@repo/core/api/hooks/use-enquiry-channels'
import { SavedNote } from '@/components/save-bar'

const STATUS: Record<ConnectionStatus, string> = {
  connected: 'Connected',
  choosing: 'Picking an account',
  needs_reconnect: 'Needs reconnecting',
  disconnected: 'Not connected',
}

/**
 * "Enquiries (pilot)" on the editor's Hours & booking tab (0089): the
 * garage's switch, which saves on tap (the server writes the audit line).
 * On, the garage sees Enquiries, and can connect Instagram and WhatsApp,
 * while ENQUIRIES and GARAGE_BOOK are on for the API. Shows each channel's
 * state and who changed the switch last.
 */
export function EnquiriesPilotCard({ vendorId, onSaved }: { vendorId: string; onSaved: () => void }) {
  const titleId = useId()
  const pilot = useAdminEnquiriesPilot(vendorId)
  const save = useSetAdminEnquiriesPilot(vendorId)
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [error, setError] = useState('')
  if (!pilot.data) return null
  const data = pilot.data

  const change = (enabled: boolean) => {
    setError('')
    setState('saving')
    save.mutate(enabled, {
      onSuccess: () => {
        setState('saved')
        onSaved()
      },
      onError: (err) => {
        setState('idle')
        setError(errorMessage(err, 'Couldn’t save. Try again.'))
      },
    })
  }

  const channel = (name: string, value: { configured: boolean; status: ConnectionStatus }) => (
    <div>
      <p className="text-[12px] text-text-secondary">{name}</p>
      <p className="text-[14px] text-text-primary">{value.configured ? STATUS[value.status] : 'Not set up on the server'}</p>
    </div>
  )

  return (
    <section
      aria-labelledby={titleId}
      data-testid="enquiries-pilot"
      className="mt-4 rounded-[16px] border border-border bg-surface p-4"
    >
      <div className="flex min-h-[22px] items-center justify-between gap-3">
        <h2 id={titleId} className="text-[15px] font-medium tracking-[-0.01em] text-text-primary">
          Enquiries (pilot)
        </h2>
        <SavedNote state={state} idleText="Saves on tap" />
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-3">
        <span>
          <span className="block text-[15px] text-text-primary">Enquiries for this garage</span>
          <span className="mt-0.5 block text-[12.5px] text-text-muted">
            Its inbox for calls, walk-ins, Instagram and WhatsApp, with automatic replies. Off, the garage doesn’t see
            Enquiries and nothing new comes in from Meta.
          </span>
        </span>
        <ScSwitch
          checked={save.isPending ? Boolean(save.variables) : data.enabled}
          onChange={change}
          disabled={save.isPending}
          label="Enquiries for this garage"
        />
      </div>
      {!data.serverOn && (
        <p className="mt-2 text-[12.5px] text-text-secondary">
          ENQUIRIES or GARAGE_BOOK is off on the API, so the garage won’t see it yet.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-[12.5px] text-error">
          {error}
        </p>
      )}
      <div className="-mx-4 mt-3.5 grid grid-cols-2 gap-3 border-t border-border px-4 pt-3">
        {channel('Instagram', data.instagram)}
        {channel('WhatsApp', data.whatsapp)}
      </div>
      {data.lastChange && (
        <p className="mt-2.5 text-[12px] text-text-muted">
          Last changed by {data.lastChange.by} ·{' '}
          {new Date(data.lastChange.at).toLocaleString('en-IN', {
            timeZone: 'Asia/Kolkata',
            day: 'numeric',
            month: 'short',
            hour: 'numeric',
            minute: '2-digit',
          })}
        </p>
      )}
    </section>
  )
}

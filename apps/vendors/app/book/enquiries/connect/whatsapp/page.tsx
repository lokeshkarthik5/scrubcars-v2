'use client'

import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { IconBrandWhatsapp, IconCircleCheck } from '@tabler/icons-react'
import { ApiError } from '@repo/core/api/client'
import {
  useCompleteWhatsAppHandoff,
  useWhatsAppHandoff,
} from '@repo/core/api/hooks/use-enquiry-channels'
import { channelErrorWords } from '@repo/core/enquiry-channels'
import { useT } from '@repo/core/i18n'
import { cn } from '@repo/core/utils'
import { AppShell } from '@repo/ui/sc/app-shell'
import { IconWell, redButton } from '@/components/book/parts'
import { useEmbeddedSignup } from '@/lib/whatsapp-signup'

/**
 * Connect WhatsApp, opened from the garage app in the phone's browser
 * (Embedded Signup runs only on a web page). No sign-in here: the one-time
 * handoff in the link (10 minutes) says which garage, and the page says it
 * ("Connecting to <garage>") before Meta's window opens on Continue. When
 * it's done the garage goes back to the app, which reads the new status.
 *
 * TODO(fix/enquiries-b1-security): the handoff-info endpoint
 * (GET .../connect/whatsapp/handoff/:token) replaces POST /meta/whatsapp/handoff
 * once merged; getWhatsAppHandoff in core is the one place to change.
 */
export default function WhatsAppHandoffPage() {
  return (
    <Suspense fallback={null}>
      <Handoff />
    </Suspense>
  )
}

const HANDOFF = /^[A-Za-z0-9_-]{20,128}$/

function Handoff() {
  const t = useT()
  const params = useSearchParams()
  const raw = params.get('handoff')
  const handoff = raw && HANDOFF.test(raw) ? raw : null
  const info = useWhatsAppHandoff(handoff)
  const complete = useCompleteWhatsAppHandoff()
  const [done, setDone] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const signup = useEmbeddedSignup(info.data ?? null, async (finish) => {
    if (!handoff) return
    setFailure(null)
    try {
      await complete.mutateAsync({ ...finish, handoff })
      setDone(true)
    } catch (error) {
      const code = error instanceof ApiError ? error.code : undefined
      const words = channelErrorWords(code, 'whatsapp')
      setFailure(
        words
          ? t(words)
          : t('WhatsApp didn’t finish connecting. Try again in a minute.')
      )
    }
  })

  const expired =
    !handoff || (info.error instanceof ApiError && info.error.status < 500)

  return (
    <AppShell showNav={false} className="finish gap-4 pt-8">
      <div className="flex items-center gap-3">
        <IconWell>
          <IconBrandWhatsapp size={19} className="text-[#D4D4DA]" aria-hidden />
        </IconWell>
        <h1 className="text-title font-semibold text-text-primary">
          {t('Connect WhatsApp')}
        </h1>
      </div>

      {done ? (
        <div
          role="status"
          data-testid="handoff-done"
          className="fx-edge flex flex-col items-center gap-2 rounded-surface px-4 py-6 text-center"
        >
          <IconCircleCheck size={36} className="text-[#22C55E]" aria-hidden />
          <p className="text-t2 font-semibold text-text-primary">
            {t('WhatsApp connected')}
          </p>
          <p className="text-t4 text-[#A8A8B2]">
            {t('Go back to the Detlio Garage app. It shows the new status.')}
          </p>
        </div>
      ) : expired ? (
        <p
          role="alert"
          className="fx-edge rounded-surface px-4 py-4 text-t4 text-[#C8C8D0]"
        >
          {t('This link has expired. Start again from Detlio.')}
        </p>
      ) : info.isError ? (
        <p
          role="alert"
          className="fx-edge rounded-surface px-4 py-4 text-t4 text-[#C8C8D0]"
        >
          {t('Couldn’t reach Detlio. Check your internet and reload.')}
        </p>
      ) : (
        <div className="fx-edge flex flex-col gap-3 rounded-surface px-4 py-4">
          <p className="text-t3 text-text-primary" data-testid="handoff-garage">
            {info.data?.garage
              ? t('Connecting to {garage}', { garage: info.data.garage })
              : t('Connecting to your garage on Detlio')}
          </p>
          <ol className="m-0 list-decimal pl-[18px] text-[13px] leading-5 text-[#C8C8D0]">
            <li>{t('Tap Continue and sign in with Facebook')}</li>
            <li>{t('Type your garage name and WhatsApp number')}</li>
            <li>{t('Confirm in your WhatsApp Business app')}</li>
          </ol>
          <button
            type="button"
            onClick={signup.start}
            disabled={
              !signup.ready ||
              signup.state === 'open' ||
              signup.state === 'finishing'
            }
            className={cn(
              redButton,
              'h-[50px] rounded-[18px] text-[15px] font-semibold text-white disabled:opacity-60'
            )}
          >
            {signup.state === 'finishing'
              ? t('Connecting…')
              : signup.state === 'open'
                ? t('Finish in the Facebook window')
                : signup.ready
                  ? t('Continue')
                  : t('Getting ready…')}
          </button>
          {(failure ||
            signup.state === 'cancelled' ||
            signup.state === 'failed') && (
            <p role="alert" className="text-[12.5px] text-[#FF8A95]">
              {failure ??
                (signup.state === 'cancelled'
                  ? t(
                      'WhatsApp wasn’t connected. The Facebook window was closed before the last step.'
                    )
                  : t(
                      'Couldn’t open Facebook’s window. Turn off any pop-up blocker and try again.'
                    ))}
            </p>
          )}
          <p className="text-[12px] leading-4 text-[#A8A8B2]">
            {t(
              'Needs the WhatsApp Business app (the green one with a B). Your number and chats stay yours.'
            )}
          </p>
        </div>
      )}
    </AppShell>
  )
}

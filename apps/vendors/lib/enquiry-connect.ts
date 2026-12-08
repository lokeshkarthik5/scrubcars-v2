'use client'

import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { ApiError } from '@repo/core/api/client'
import { useFinishConnect } from '@repo/core/api/hooks/use-enquiry-channels'
import {
  connectFinished,
  connectRefused,
  readConnectReturn,
  type ConnectReturnState,
} from '@repo/core/enquiry-channels'

const CONNECT_RETURN_KEYS = ['ig', 'wa', 'error', 'pending'] as const

/** The address with Meta's return taken off, so a reload cannot finish it again. */
function addressWithoutConnectReturn(href: string): string {
  const url = new URL(href)
  for (const key of CONNECT_RETURN_KEYS) url.searchParams.delete(key)
  const query = url.searchParams.toString()
  return `${url.pathname}${query ? `?${query}` : ''}${url.hash}`
}

/**
 * Coming back to /book/enquiries/connect from Meta's login: the one place
 * the web reads `?ig=finish&pending=`, `?wa=finish&pending=` and `?error=`
 * (readConnectReturn), then takes them off the address at once, so a reload
 * never sends the id again.
 *
 * Meta's login connects nothing by itself (the B1 security fix): the
 * signed-in owner's screen finishes it here (POST
 * /connect/instagram/finish { pending }). The answer is the channels view
 * (`choosing` when several accounts came back: the card then asks which);
 * a refusal (another garage's link, too late, Instagram's own reasons) is
 * said on the page.
 *
 * Needs a <Suspense> around the page (useSearchParams; BUILD-RULES).
 */
export function useConnectReturn(): {
  state: ConnectReturnState | null
  finishing: boolean
  dismiss: () => void
} {
  const params = useSearchParams()
  const finish = useFinishConnect()
  const read = useRef(false)
  // Read once, as the page opens.
  const [state, setState] = useState<ConnectReturnState | null>(() =>
    readConnectReturn({
      ig: params.get('ig'),
      wa: params.get('wa'),
      error: params.get('error'),
      pending: params.get('pending'),
    })
  )

  useEffect(() => {
    if (read.current) return
    read.current = true
    const back = state
    if (!back) return
    // router.replace to this same path leaves the return query in place
    // (Next treats the page as already open), so a reload would send the
    // pending id again. Take it off the current history entry directly.
    window.history.replaceState(
      window.history.state,
      '',
      addressWithoutConnectReturn(window.location.href)
    )
    if (back.kind === 'finish') {
      finish.mutate(
        { channel: back.channel, pending: back.pending },
        {
          onSuccess: (channels) =>
            setState(connectFinished(back.channel, channels)),
          onError: (error) =>
            setState(
              connectRefused(
                back.channel,
                error instanceof ApiError ? error.code : null
              )
            ),
        }
      )
    }
  }, [state, finish])

  return {
    state,
    finishing: finish.isPending || state?.kind === 'finish',
    dismiss: () => setState(null),
  }
}

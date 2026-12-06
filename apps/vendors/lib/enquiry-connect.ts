'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useFinishInstagramConnect } from '@repo/core/api/hooks/use-enquiry-channels'
import {
  readConnectReturn,
  type ConnectReturnState,
} from '@repo/core/enquiry-channels'

/**
 * Coming back to /book/enquiries/connect from Instagram's login: the one
 * place the web reads `?ig=`, `?error=` and `?pending=` (readConnectReturn),
 * then takes them off the address so a reload doesn't say it again.
 *
 * `pending` is the B1 security fix's step (fix/enquiries-b1-security): the
 * callback no longer saves the connection; the signed-in owner's screen
 * finishes it here (POST /connect/instagram/finish { pendingId }). Until that
 * branch is merged the server never sends one.
 *
 * Needs a <Suspense> around the page (useSearchParams; BUILD-RULES).
 */
export function useConnectReturn(): {
  state: ConnectReturnState | null
  finishing: boolean
  dismiss: () => void
} {
  const params = useSearchParams()
  const router = useRouter()
  const finish = useFinishInstagramConnect()
  const read = useRef(false)
  // Read once, as the page opens; the address is then cleaned.
  const [state, setState] = useState<ConnectReturnState | null>(() =>
    readConnectReturn({
      ig: params.get('ig'),
      error: params.get('error'),
      pending: params.get('pending'),
    })
  )

  useEffect(() => {
    if (read.current) return
    read.current = true
    const back = state
    if (!back) return
    router.replace('/book/enquiries/connect')
    if (back.kind === 'pending') {
      // TODO(fix/enquiries-b1-security): confirm the endpoint's answer once merged.
      finish.mutate(back.pendingId, {
        onSuccess: (channels) =>
          setState(
            channels.instagram.status === 'choosing'
              ? { kind: 'choose' }
              : { kind: 'connected' }
          ),
        onError: () => setState({ kind: 'error', error: 'ig_failed' }),
      })
    }
  }, [state, router, finish])

  return {
    state,
    finishing: finish.isPending,
    dismiss: () => setState(null),
  }
}

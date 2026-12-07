'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { WhatsAppFinish } from '@repo/core/api/enquiry-channels'
import { readSignupMessage } from '@repo/core/enquiry-channels'

/**
 * WhatsApp's Embedded Signup on the garage website (0089;
 * META-FACTS-DEC-2026.md): Facebook's JS SDK, FB.login with the WhatsApp
 * app's configuration (v5, so the WhatsApp Business app keeps working:
 * coexistence), and Meta's window message with the account's ids. The code
 * from FB.login lasts 5 minutes, so the moment both the code and the ids are
 * here, `onFinish` gets them to post to the server.
 *
 * Only messages from facebook.com of type WA_EMBEDDED_SIGNUP are read
 * (readSignupMessage). Nothing here is logged: the code is a credential.
 */

type FacebookLoginResponse = {
  authResponse?: { code?: string | null } | null
  status?: string
}

interface FacebookSdk {
  init(options: {
    appId: string
    autoLogAppEvents: boolean
    xfbml: boolean
    version: string
  }): void
  login(
    callback: (response: FacebookLoginResponse) => void,
    options: Record<string, unknown>
  ): void
}

declare global {
  interface Window {
    FB?: FacebookSdk
    fbAsyncInit?: () => void
  }
}

const SDK_URL = 'https://connect.facebook.net/en_US/sdk.js'

let sdkLoading: Promise<FacebookSdk> | null = null

/** Facebook's SDK, loaded once per page. */
function loadSdk(): Promise<FacebookSdk> {
  if (window.FB) return Promise.resolve(window.FB)
  if (sdkLoading) return sdkLoading
  sdkLoading = new Promise<FacebookSdk>((resolve, reject) => {
    window.fbAsyncInit = () =>
      window.FB ? resolve(window.FB) : reject(new Error('sdk'))
    const script = document.createElement('script')
    script.src = SDK_URL
    script.async = true
    script.defer = true
    script.crossOrigin = 'anonymous'
    script.onerror = () => {
      sdkLoading = null
      reject(new Error('sdk'))
    }
    document.body.appendChild(script)
  })
  return sdkLoading
}

export type SignupState = 'idle' | 'open' | 'finishing' | 'cancelled' | 'failed'

export function useEmbeddedSignup(
  config: { appId: string; configId: string; graphVersion: string } | null,
  /** Posts the finish to the server; the button is ready again once it settles. */
  onFinish: (finish: Omit<WhatsAppFinish, 'handoff'>) => Promise<unknown>
) {
  const [state, setState] = useState<SignupState>('idle')
  const code = useRef<string | null>(null)
  const ids = useRef<{
    event: WhatsAppFinish['event']
    wabaId: string
    phoneNumberId: string | null
    businessId: string | null
  } | null>(null)
  const finished = useRef(false)
  const finishRef = useRef(onFinish)
  useEffect(() => {
    finishRef.current = onFinish
  }, [onFinish])

  const tryFinish = useCallback(() => {
    if (finished.current || !code.current || !ids.current) return
    finished.current = true
    setState('finishing')
    void finishRef
      .current({
        code: code.current,
        waba_id: ids.current.wabaId,
        event: ids.current.event,
        ...(ids.current.phoneNumberId
          ? { phone_number_id: ids.current.phoneNumberId }
          : {}),
        ...(ids.current.businessId
          ? { business_id: ids.current.businessId }
          : {}),
      })
      .catch(() => undefined)
      .finally(() => {
        finished.current = false
        setState('idle')
      })
  }, [])

  useEffect(() => {
    const listen = (event: MessageEvent) => {
      const read = readSignupMessage(event.origin, event.data)
      if (!read) return
      if (!('wabaId' in read)) {
        if (!finished.current)
          setState(read.event === 'CANCEL' ? 'cancelled' : 'failed')
        return
      }
      ids.current = read
      tryFinish()
    }
    window.addEventListener('message', listen)
    return () => window.removeEventListener('message', listen)
  }, [tryFinish])

  // The SDK is loaded and set up as soon as the config is here: FB.login must
  // run straight from the tap, or the browser blocks Meta's window.
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!config) return
    let live = true
    loadSdk()
      .then((FB) => {
        FB.init({
          appId: config.appId,
          autoLogAppEvents: true,
          xfbml: true,
          version: config.graphVersion,
        })
        if (live) setReady(true)
      })
      .catch(() => {
        if (live) setState('failed')
      })
    return () => {
      live = false
    }
  }, [config])

  const start = useCallback(() => {
    const FB = window.FB
    if (!config || !FB) return
    code.current = null
    ids.current = null
    finished.current = false
    setState('open')
    FB.login(
      (response) => {
        const got = response.authResponse?.code
        if (!got) {
          if (!finished.current) setState('cancelled')
          return
        }
        code.current = got
        tryFinish()
        // The code without the ids: the last step wasn't finished.
        setTimeout(() => {
          if (!finished.current) setState('cancelled')
        }, 15_000)
      },
      {
        config_id: config.configId,
        response_type: 'code',
        override_default_response_type: true,
        extras: { setup: {}, version: 'v5' },
      }
    )
  }, [config, tryFinish])

  /** After the server answers (connected, or refused), the button can be used again. */
  const reset = useCallback(() => {
    finished.current = false
    setState('idle')
  }, [])

  return { state, ready: ready && Boolean(config), start, reset }
}

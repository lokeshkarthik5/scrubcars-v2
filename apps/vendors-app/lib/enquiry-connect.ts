import { ApiError } from '@repo/core/api/client';
import { useFinishConnect } from '@repo/core/api/hooks/use-enquiry-channels';
import { connectFinished, connectRefused, type ConnectReturnState } from '@repo/core/enquiry-channels';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useRef, useState } from 'react';

import { connectReturnFromParams, connectReturnFromUrl } from './enquiry-channels-view';

/**
 * Coming back to the Connect screen (the web's lib/enquiry-connect.ts): the one place the app
 * reads `?ig=finish&pending=`, `?wa=finish&pending=` and `?error=`, from the deep link the router
 * opened (Android, and the WhatsApp page's "Open the Detlio app") or from the address the login
 * browser closed on (iOS hands that to openAuthSessionAsync: `take(url)`). Both are read with
 * core's readConnectReturn.
 *
 * Meta's login connects nothing by itself (the B1 security fix): the signed-in owner's screen
 * finishes it here (POST /connect/instagram|whatsapp/finish { pending }). The answer is the
 * channels view (`choosing` when several Instagram accounts came back); a refusal (another
 * garage's link, too late, Meta's own reasons) is said on the screen. The route's params are
 * cleared after reading, so the id is never sent twice.
 */
export function useConnectReturn(): {
  state: ConnectReturnState | null;
  finishing: boolean;
  take: (url: string | null | undefined) => void;
  dismiss: () => void;
} {
  const params = useLocalSearchParams<{ ig?: string; wa?: string; error?: string; pending?: string }>();
  const fromRoute = connectReturnFromParams(params);
  const routeKey = fromRoute ? JSON.stringify(fromRoute) : null;
  const [state, setState] = useState<ConnectReturnState | null>(null);
  const finish = useFinishConnect();
  const seen = useRef<string | null>(null);

  const handle = useCallback(
    (back: ConnectReturnState) => {
      const key = JSON.stringify(back);
      if (seen.current === key) return;
      seen.current = key;
      setState(back);
      if (back.kind !== 'finish') return;
      finish.mutate(
        { channel: back.channel, pending: back.pending },
        {
          onSuccess: (channels) => setState(connectFinished(back.channel, channels)),
          onError: (error) => setState(connectRefused(back.channel, error instanceof ApiError ? error.code : null)),
        }
      );
    },
    [finish]
  );

  useEffect(() => {
    if (!fromRoute) return;
    // iOS keeps the WhatsApp page's browser over the app when its link opens the app: close it.
    if (fromRoute.kind === 'finish' && fromRoute.channel === 'whatsapp') WebBrowser.dismissBrowser().catch(() => undefined);
    handle(fromRoute);
    router.setParams({ ig: undefined, wa: undefined, error: undefined, pending: undefined });
    // Once per new return on the route.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey]);

  const take = useCallback(
    (url: string | null | undefined) => {
      const back = connectReturnFromUrl(url);
      if (back) handle(back);
    },
    [handle]
  );

  return {
    state,
    finishing: finish.isPending || state?.kind === 'finish',
    take,
    dismiss: () => setState(null),
  };
}

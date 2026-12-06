import { useFinishInstagramConnect } from '@repo/core/api/hooks/use-enquiry-channels';
import type { ConnectReturnState } from '@repo/core/enquiry-channels';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { connectReturnFromParams, connectReturnFromUrl } from './enquiry-channels-view';

/**
 * Coming back to the Connect screen from Instagram's login (the web's lib/enquiry-connect.ts):
 * the one place the app reads `?ig=`, `?error=` and `?pending=`, from the deep link the router
 * opened (Android) or from the address the login browser closed on (iOS hands that to
 * openAuthSessionAsync: `take(url)`). Both are read with core's readConnectReturn.
 *
 * `pending` is the B1 security fix's step (fix/enquiries-b1-security): the callback no longer
 * saves the connection; the signed-in owner's screen finishes it here
 * (POST /connect/instagram/finish { pendingId }). Until that branch is merged the server never
 * sends one.
 */
export function useConnectReturn(): {
  state: ConnectReturnState | null;
  finishing: boolean;
  take: (url: string | null | undefined) => void;
  dismiss: () => void;
} {
  const params = useLocalSearchParams<{ ig?: string; error?: string; pending?: string }>();
  const fromRoute = connectReturnFromParams(params);
  const routeKey = fromRoute ? JSON.stringify(fromRoute) : null;
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [taken, setTaken] = useState<ConnectReturnState | null>(null);
  const finish = useFinishInstagramConnect();
  const finished = useRef<string | null>(null);

  const startFinish = useCallback(
    (pendingId: string) => {
      if (finished.current === pendingId) return;
      finished.current = pendingId;
      // TODO(fix/enquiries-b1-security): confirm the endpoint's answer once merged.
      finish.mutate(pendingId, {
        onSuccess: (channels) => setTaken(channels.instagram.status === 'choosing' ? { kind: 'choose' } : { kind: 'connected' }),
        onError: () => setTaken({ kind: 'error', error: 'ig_failed' }),
      });
    },
    [finish]
  );

  useEffect(() => {
    if (fromRoute?.kind === 'pending') startFinish(fromRoute.pendingId);
    // Once per new return on the route.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey]);

  const take = useCallback(
    (url: string | null | undefined) => {
      const back = connectReturnFromUrl(url);
      if (!back) return;
      if (back.kind === 'pending') startFinish(back.pendingId);
      else setTaken(back);
    },
    [startFinish]
  );

  const fromLink = fromRoute && fromRoute.kind !== 'pending' && routeKey !== dismissed ? fromRoute : null;
  return {
    state: taken ?? fromLink,
    finishing: finish.isPending,
    take,
    dismiss: () => {
      setTaken(null);
      setDismissed(routeKey);
    },
  };
}

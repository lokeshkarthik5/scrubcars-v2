import type { EnquiryPrefill } from '@repo/core/enquiries';
import { readConnectReturn, type ConnectReturnState } from '@repo/core/enquiry-channels';
import { sharedToPrefill } from '@repo/core/vcard';

/**
 * Enquiries part B's rules on the phone that are not drawing (0089): coming back from Instagram's
 * login or the WhatsApp page, and "Share to Detlio". Pure, so they are tested here; the reading of
 * `?ig=` / `?wa=` itself is core's readConnectReturn, the same one the web's Connect page uses.
 */

const one = (value: string | string[] | undefined | null): string | null => (Array.isArray(value) ? (value[0] ?? null) : (value ?? null));

type ReturnParams = { ig?: string | string[]; wa?: string | string[]; error?: string | string[]; pending?: string | string[] };

/**
 * What the Connect screen was sent back with, from the route's params (the app's deep link):
 * `?ig=finish&pending=` from Instagram's login, `?wa=finish&pending=` from the WhatsApp page.
 */
export function connectReturnFromParams(params: ReturnParams): ConnectReturnState | null {
  return readConnectReturn({ ig: one(params.ig), wa: one(params.wa), error: one(params.error), pending: one(params.pending) });
}

/**
 * What the Connect screen was sent back with, from the address the login's browser closed on
 * (iOS hands it to openAuthSessionAsync rather than to the router). Null for anything else.
 */
export function connectReturnFromUrl(url: string | null | undefined): ConnectReturnState | null {
  if (!url) return null;
  try {
    const query = new URL(url).searchParams;
    return readConnectReturn({ ig: query.get('ig'), wa: query.get('wa'), error: query.get('error'), pending: query.get('pending') });
  } catch {
    return null;
  }
}

/** The app's own scheme (app.json), whose share extension opens it with `dataUrl=<scheme>ShareKey`. */
export const APP_SCHEME = 'detliogarages';

/**
 * iOS's share extension opens the app at `detliogarages://dataUrl=detliogaragesShareKey…`, which
 * is no screen: the router is sent to the start instead and the share is read by the share intake.
 */
export function isShareExtensionLink(path: string, scheme: string = APP_SCHEME): boolean {
  return path.includes(`dataUrl=${scheme}ShareKey`);
}

/** The shared files that are contacts (a .vcf, text/vcard, text/x-vcard): the ones read. */
export function contactFiles<F extends { path?: string | null; mimeType?: string | null; fileName?: string | null }>(files: ReadonlyArray<F> | null | undefined): F[] {
  return (files ?? []).filter((file) => Boolean(file.path) && (/vcard/i.test(file.mimeType ?? '') || /\.vcf$/i.test(file.fileName ?? '') || /\.vcf$/i.test(file.path ?? '')));
}

/** Add an enquiry's prefill from what was shared, or null when nothing in it is of use. */
export function sharePrefill(shared: { text?: string | null; vcards?: ReadonlyArray<string> | null }): EnquiryPrefill | null {
  const prefill = sharedToPrefill(shared);
  return prefill.name || prefill.phone || prefill.note ? prefill : null;
}

/**
 * What to do with a share being held: wait (signed out, the session or the route still settling,
 * or Enquiries not known yet), open Add an enquiry, or let it go (Enquiries off for this garage).
 */
export function shareStep(state: { ready: boolean; signedIn: boolean; hasGarage: boolean; enquiries: { on: boolean; known: boolean } }): 'wait' | 'open' | 'off' {
  if (!state.ready || !state.signedIn || !state.hasGarage || !state.enquiries.known) return 'wait';
  return state.enquiries.on ? 'open' : 'off';
}

/** A tab's count on one line: over 99 is "99+" (the compact tabs). */
export function compactCount(count: number): string {
  return count > 99 ? '99+' : String(count);
}

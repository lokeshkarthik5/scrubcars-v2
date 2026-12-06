import { apiClient } from '@repo/core/api/client';
import { useBookDay } from '@repo/core/api/hooks/use-garage-book';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Platform } from 'react-native';

import { APP_VERSION } from './app-config';
import { useAuth } from './auth';
import { devicePrefs } from './device-prefs';
import { enquiriesOnNow, enquiriesSwitch, vendorEnquiriesSwitch } from './enquiries-view';
import { getMyVendor } from './garage-api';
import { useGarageBookOn } from './garage-book';
import { heldTimes, type HeldTime } from './jobs';

/**
 * Whether Enquiries is on (0088, 0089): the app-config answer's `enquiries`, which is the server's
 * ENQUIRIES with GARAGE_BOOK, and then GET /vendors/me's `enquiries.enabled`, which adds the
 * garage's pilot switch (the admin's; the web reads the same). Off, or no answer from an older
 * API, nothing of it shows and nothing asks the API. The last answers are kept on the phone, as
 * Garage Book's is, so a push tap opens the enquiry at once.
 */
const REMEMBER = 'detlio.enquiries';
const pilotKey = (vendorId: string) => `detlio.enquiries.pilot.${vendorId}`;

async function readSwitch(): Promise<boolean> {
  const answer = await apiClient<unknown>('/app-config', {
    auth: false,
    params: { app: 'garage', platform: Platform.OS === 'android' ? 'android' : 'ios', version: APP_VERSION },
  });
  const on = enquiriesSwitch(answer);
  devicePrefs.setItem(REMEMBER, on ? '1' : '0');
  return on;
}

async function readPilot(vendorId: string): Promise<boolean> {
  const on = vendorEnquiriesSwitch(await getMyVendor());
  devicePrefs.setItem(pilotKey(vendorId), on ? '1' : '0');
  return on;
}

const remembered = (key: string): boolean | undefined => {
  const value = devicePrefs.getItem(key);
  return value === null ? undefined : value === '1';
};

/** `known`: the server answered, or an answer is remembered; until then a screen waits rather than leaving. */
export function useEnquiriesOn(): { on: boolean; known: boolean } {
  const signedIn = useAuth((s) => s.user !== null);
  const vendorId = useAuth((s) => s.activeVendorId);
  const server = useQuery({
    queryKey: ['app-config', 'enquiries'],
    queryFn: readSwitch,
    enabled: signedIn,
    staleTime: 5 * 60_000,
  });
  const serverOn = server.data ?? remembered(REMEMBER);
  const pilot = useQuery({
    queryKey: ['vendor', 'me', 'enquiries', vendorId ?? 'none'],
    queryFn: () => readPilot(vendorId ?? ''),
    enabled: signedIn && Boolean(vendorId) && serverOn === true,
    staleTime: 5 * 60_000,
  });
  return enquiriesOnNow(
    { value: serverOn, failed: server.isError },
    { value: pilot.data ?? (vendorId ? remembered(pilotKey(vendorId)) : undefined), failed: pilot.isError || (signedIn && !vendorId) }
  );
}

/**
 * The times the garage's own jobs booked from an enquiry hold on a day (0088), for the
 * calendar's Free boxes (the web's useHeldTimes): read from Garage Book's day while the book is
 * on, where those jobs live. A job keeps its time even after ENQUIRIES is switched off, so this
 * follows the book.
 */
export function useHeldTimes(day: string, today: string): HeldTime[] {
  const bookOn = useGarageBookOn();
  const book = useBookDay(day === today ? undefined : day, bookOn);
  return useMemo(() => heldTimes(book.data?.jobs ?? []), [book.data]);
}

import { apiClient } from '@repo/core/api/client';
import { useBookDay } from '@repo/core/api/hooks/use-garage-book';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Platform } from 'react-native';

import { APP_VERSION } from './app-config';
import { useAuth } from './auth';
import { devicePrefs } from './device-prefs';
import { enquiriesSwitch } from './enquiries-view';
import { useGarageBookOn } from './garage-book';
import { heldTimes, type HeldTime } from './jobs';

/**
 * Whether Enquiries is on (0088): the app-config answer's `enquiries`, which is the server's
 * ENQUIRIES with GARAGE_BOOK (the web reads the same switch from GET /vendors/me). Off, or no
 * answer from an older API, nothing of it shows and nothing asks the API. The last answer is
 * kept on the phone, as Garage Book's is, so a push tap opens the enquiry at once.
 */
const REMEMBER = 'detlio.enquiries';

async function readSwitch(): Promise<boolean> {
  const answer = await apiClient<unknown>('/app-config', {
    auth: false,
    params: { app: 'garage', platform: Platform.OS === 'android' ? 'android' : 'ios', version: APP_VERSION },
  });
  const on = enquiriesSwitch(answer);
  devicePrefs.setItem(REMEMBER, on ? '1' : '0');
  return on;
}

/** `known`: the server answered, or an answer is remembered; until then a screen waits rather than leaving. */
export function useEnquiriesOn(): { on: boolean; known: boolean } {
  const signedIn = useAuth((s) => s.user !== null);
  const query = useQuery({
    queryKey: ['app-config', 'enquiries'],
    queryFn: readSwitch,
    enabled: signedIn,
    staleTime: 5 * 60_000,
  });
  if (query.data !== undefined) return { on: query.data, known: true };
  const remembered = devicePrefs.getItem(REMEMBER);
  if (remembered !== null) return { on: remembered === '1', known: true };
  return { on: false, known: query.isError };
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

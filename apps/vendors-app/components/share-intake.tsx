import { useT } from '@repo/core/i18n';
import { prefillPath } from '@repo/core/vcard';
import type { EnquiryPrefill } from '@repo/core/enquiries';
import { File } from 'expo-file-system';
import { type Href, router } from 'expo-router';
import { useShareIntent } from 'expo-share-intent';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { toast } from '@repo/native-ui/toast';

import { useAuth } from '@/lib/auth';
import { useEnquiriesOn } from '@/lib/enquiries';
import { contactFiles, sharePrefill, shareStep } from '@/lib/enquiry-channels-view';

/**
 * "Share to Detlio" (0089; ENQUIRIES-SPEC): a WhatsApp message, any app's text or a contact
 * (vCard) shared to the garage app opens Add an enquiry filled in, for the garage to check and
 * save. Signed out, the share is held here (in memory only) and opened after the sign-in. With
 * Enquiries off for the garage it is let go, and the garage is told.
 *
 * expo-share-intent's native module is optional: in Expo Go, or a build from before it, nothing
 * here does anything. Mounted once, in the root layout's session gate; `ready` is the gate's
 * own "the session is settled and no redirect is pending".
 */
export function ShareIntake({ ready }: { ready: boolean }) {
  const t = useT();
  const signedIn = useAuth((s) => s.user !== null);
  const hasGarage = useAuth((s) => s.vendor !== null);
  const enquiries = useEnquiriesOn();
  // Kept across the app going to the background (the sign-in code is read from SMS).
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent({ resetOnBackground: false, disabled: Platform.OS === 'web' });
  const [held, setHeld] = useState<EnquiryPrefill | null>(null);
  const reading = useRef(false);

  // Read what came in, hold it, and clear it from the native side so it opens once.
  useEffect(() => {
    if (!hasShareIntent || reading.current) return;
    reading.current = true;
    const text = shareIntent.text ?? null;
    const files = contactFiles(shareIntent.files);
    void (async () => {
      const vcards: string[] = [];
      for (const file of files) {
        try {
          vcards.push(await new File(file.path).text());
        } catch {
          // A contact the phone won't let us read: the text, if any, still comes through.
        }
      }
      const prefill = sharePrefill({ text, vcards });
      if (prefill) setHeld(prefill);
      else toast.info(t('Nothing to add from that share.'));
      resetShareIntent();
      reading.current = false;
    })();
  }, [hasShareIntent, shareIntent, resetShareIntent, t]);

  useEffect(() => {
    if (!held) return;
    const step = shareStep({ ready, signedIn, hasGarage, enquiries });
    if (step === 'wait') return;
    setHeld(null);
    if (step === 'off') {
      toast.info(t('Enquiries isn’t on for your garage yet.'));
      return;
    }
    router.push(prefillPath(held) as Href);
  }, [held, ready, signedIn, hasGarage, enquiries, t]);

  return null;
}

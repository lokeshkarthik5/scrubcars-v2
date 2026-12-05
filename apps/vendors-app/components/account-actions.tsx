import type { AccountDeletionPreview } from '@repo/core/api/account';
import {
  cancelExitRequest,
  type ExitKind,
  type ExitRequest,
  getExitDeletionPreview,
  getMyExitRequests,
  type MyExitRequests,
  requestExit,
} from '@repo/core/api/account-exit';
import {
  cancelGarageClosure,
  type ClosureRequest,
  getMyClosureRequest,
  requestGarageClosure,
} from '@repo/core/api/garage-closure';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '@/lib/auth';
import { createStyles, useColors } from '@repo/native-ui/theme';

import { ScButton } from '@repo/native-ui/button';
import { ScTextarea } from '@repo/native-ui/inputs';
import { ScCard } from '@repo/native-ui/primitives';
import { SectionHeader } from './rows';
import { ConfirmSheet, ScSheet } from '@repo/native-ui/sheet';
import { useSupportSession } from './support-session-banner';
import { T } from '@repo/native-ui/text';
import { toast } from '@repo/native-ui/toast';
import { errorText } from '@/lib/error-text';
import { useT } from '@repo/core/i18n';

const DATE = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

/**
 * AccountActions: the owner closes the garage; any other seat asks Detlio to
 * leave it or to delete the login (0084: requests Detlio approves, deletion
 * within 2 working days; cancellable until then). Matches the garage website's
 * apps/vendors/components/account-actions.tsx.
 */
export function AccountActions() {
  const isOwner = useAuth((s) => s.isOwner);
  const vendor = useAuth((s) => s.vendor);
  const support = useSupportSession();
  if (support || !vendor) return null;
  return isOwner ? (
    <CloseGarage key={vendor.id} garageName={vendor.businessName} />
  ) : (
    <StaffExit key={vendor.id} garageName={vendor.businessName} />
  );
}

function CloseGarage({ garageName }: { garageName: string }) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const [request, setRequest] = useState<ClosureRequest | null | undefined>(undefined);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getMyClosureRequest()
      .then((open) => {
        if (!cancelled) setRequest(open);
      })
      .catch(() => {
        if (!cancelled) setRequest(undefined);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (request === undefined) return null;

  const send = async () => {
    if (reason.trim().length < 3) {
      setError(t('Say why you want to close the garage.'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setRequest(await requestGarageClosure(reason.trim()));
      setAsking(false);
      setReason('');
      toast.success(t('Request sent. Detlio will call you.'));
    } catch (err) {
      setError(errorText(err, t('Could not send the request')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.section}>
      <SectionHeader title={t('Close my garage')} />
      <ScCard style={styles.section}>
        {request ? (
          <>
            <T size={14}>
              {t('You asked to close {garage} on {date}. Detlio will call you before anything changes.', {
                garage: garageName,
                date: DATE.format(new Date(request.createdAt)),
              })}
            </T>
            <T size={13} color={colors.textSecondary}>{`“${request.reason}”`}</T>
            <ScButton variant="outline" onPress={() => setCancelling(true)}>
              {t('Cancel the request')}
            </ScButton>
          </>
        ) : (
          <>
            <T size={13} color={colors.textSecondary}>
              {t(
                'Stopping for good? Ask Detlio to close {garage}. We call you first; your bookings still to come are cancelled and refunded, and the garage leaves Detlio. You can cancel the request until we act.',
                { garage: garageName }
              )}
            </T>
            <ScButton variant="danger-outline" onPress={() => setAsking(true)}>
              {t('Close my garage')}
            </ScButton>
          </>
        )}
      </ScCard>

      <ScSheet open={asking} onClose={() => setAsking(false)} dismissible={!busy} accessibilityLabel={t('Close my garage')}>
        <View style={styles.sheet}>
          <T accessibilityRole="header" size={17} weight={600}>{t('Close {garage}?', { garage: garageName })}</T>
          <T size={14} color={colors.textSecondary}>
            {t('This asks Detlio to close the garage. Nothing changes until we call you.')}
          </T>
          <ScTextarea label={t('Why are you closing?')} rows={3} maxLength={500} value={reason} onChangeText={setReason} />
          {error ? (
            <T accessibilityRole="alert" size={14} color={colors.error}>
              {error}
            </T>
          ) : null}
          <View style={styles.actions}>
            <ScButton variant="danger-outline" onPress={() => void send()} disabled={busy}>
              {busy ? t('Sending…') : t('Send request')}
            </ScButton>
            <ScButton variant="outline" onPress={() => setAsking(false)} disabled={busy}>
              {t('Keep the garage open')}
            </ScButton>
          </View>
        </View>
      </ScSheet>

      <ConfirmSheet
        open={cancelling}
        onClose={() => setCancelling(false)}
        onConfirm={async () => {
          try {
            await cancelGarageClosure();
            setRequest(null);
            setCancelling(false);
            toast.success(t('Request cancelled. Your garage stays open.'));
          } catch (err) {
            toast.error(errorText(err, t('Could not cancel the request')));
            setCancelling(false);
            setRequest(await getMyClosureRequest().catch(() => null));
          }
        }}
        level="light"
        title={t('Keep your garage open?')}
        body={
          <T size={14} color={colors.textSecondary}>
            {t('This cancels your request to close the garage.')}
          </T>
        }
        confirmLabel={t('Cancel the request')}
        cancelLabel={t('Back')}
      />
    </View>
  );
}

/** A staff seat's two requests (0084), at the active garage. Nothing while the API has no such route yet. */
function StaffExit({ garageName }: { garageName: string }) {
  const [mine, setMine] = useState<MyExitRequests | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    getMyExitRequests()
      .then((data) => {
        if (!cancelled) setMine(data);
      })
      .catch(() => {
        if (!cancelled) setMine(undefined);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!mine) return null;

  const reload = async () => setMine(await getMyExitRequests().catch(() => mine));
  const set = (kind: ExitKind, request: ExitRequest | null) => setMine((m) => (m ? { ...m, [kind]: request } : m));

  return (
    <>
      <ExitCard kind="leave" garageName={garageName} request={mine.leave} onChange={set} onStale={reload} />
      <ExitCard kind="delete" garageName={garageName} request={mine.delete} onChange={set} onStale={reload} />
    </>
  );
}

function ExitCard({
  kind,
  garageName,
  request,
  onChange,
  onStale,
}: {
  kind: ExitKind;
  garageName: string;
  request: ExitRequest | null;
  onChange: (kind: ExitKind, request: ExitRequest | null) => void;
  onStale: () => Promise<void>;
}) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const [asking, setAsking] = useState(false);
  const [preview, setPreview] = useState<AccountDeletionPreview | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const leave = kind === 'leave';
  const open = request?.status === 'open' ? request : null;
  const declined = request?.status === 'declined' ? request : null;
  const canSend = leave || Boolean(preview?.canDelete);

  const start = async () => {
    setAsking(true);
    setReason('');
    setError(null);
    setPreview(null);
    if (leave) return;
    try {
      setPreview(await getExitDeletionPreview());
    } catch (err) {
      setError(errorText(err, t('Could not check your account')));
    }
  };

  const send = async () => {
    if (reason.trim().length < 3) {
      setError(leave ? t('Say why you want to leave.') : t('Say why you want to delete your account.'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onChange(kind, await requestExit(kind, reason.trim()));
      setAsking(false);
      setReason('');
      toast.success(
        leave ? t('Request sent. Nothing changes until Detlio approves it.') : t('Request sent. Detlio will act within 2 working days.')
      );
    } catch (err) {
      setError(errorText(err, t('Could not send the request')));
    } finally {
      setBusy(false);
    }
  };

  const title = leave ? t('Leave this garage') : t('Delete my account');
  const sheetLabel = leave ? t('Leave {garage}', { garage: garageName }) : t('Delete my account');

  return (
    <View style={styles.section}>
      <SectionHeader title={title} />
      <ScCard style={styles.section}>
        {open ? (
          <>
            <T size={14}>
              {leave
                ? t('You asked to leave {garage} on {date}. Nothing changes until Detlio approves it.', {
                    garage: garageName,
                    date: DATE.format(new Date(open.createdAt)),
                  })
                : t('You asked to delete your account on {date}. Detlio will act within 2 working days.', {
                    date: DATE.format(new Date(open.createdAt)),
                  })}
            </T>
            <T size={13} color={colors.textSecondary}>{`“${open.reason}”`}</T>
            <ScButton variant="outline" onPress={() => setCancelling(true)}>
              {t('Cancel the request')}
            </ScButton>
          </>
        ) : (
          <>
            {declined ? (
              <View style={styles.blocker}>
                <T size={14}>
                  {t('Detlio declined your request on {date}.', {
                    date: DATE.format(new Date(declined.decidedAt ?? declined.createdAt)),
                  })}
                </T>
                {declined.teamNote ? (
                  <T size={13} color={colors.textSecondary}>{`“${declined.teamNote}”`}</T>
                ) : null}
              </View>
            ) : null}
            <T size={13} color={colors.textSecondary}>
              {leave
                ? t(
                    'Stop working with {garage} on Detlio. Ask Detlio with a short reason; once we approve it, you lose access to its bookings. The owner can add you again.',
                    { garage: garageName }
                  )
                : t(
                    "Ask Detlio to delete your login: your name, number and every garage you can open here. Detlio acts within 2 working days. Jobs you did stay on the garages' records, without your name."
                  )}
            </T>
            <ScButton variant={leave ? 'outline' : 'danger-outline'} onPress={() => void start()}>
              {sheetLabel}
            </ScButton>
          </>
        )}
      </ScCard>

      <ScSheet open={asking} onClose={() => setAsking(false)} dismissible={!busy} accessibilityLabel={sheetLabel}>
        <View style={styles.sheet}>
          <T accessibilityRole="header" size={17} weight={600}>
            {leave ? t('Leave {garage}?', { garage: garageName }) : t('Delete your account?')}
          </T>
          {!leave && !preview && !error ? (
            <T size={14} color={colors.textSecondary}>
              {t('Checking your account…')}
            </T>
          ) : null}
          {!leave && preview && !preview.canDelete ? (
            <View accessibilityLabel={t('Before you can delete')} style={styles.blockers}>
              {preview.blockers.map((blocker) => (
                <View key={blocker.code} style={styles.blocker}>
                  <T size={14}>{blocker.message}</T>
                </View>
              ))}
            </View>
          ) : null}
          {canSend ? (
            <>
              <T size={14} color={colors.textSecondary}>
                {leave
                  ? t("This asks Detlio to take you off the garage. Nothing changes until we approve it; then you'll no longer see its bookings or act for it.")
                  : t(
                      "This asks Detlio to delete your login. Within 2 working days you leave every garage and you're signed out on every device. That can't be undone; you can cancel the request until then."
                    )}
              </T>
              <ScTextarea
                label={leave ? t('Why are you leaving?') : t('Why are you deleting your account?')}
                rows={3}
                maxLength={500}
                value={reason}
                onChangeText={setReason}
                editable={!busy}
              />
            </>
          ) : null}
          {error ? (
            <T accessibilityRole="alert" size={14} color={colors.error}>
              {error}
            </T>
          ) : null}
          <View style={styles.actions}>
            {canSend ? (
              <ScButton variant="danger-outline" onPress={() => void send()} disabled={busy}>
                {busy ? t('Sending…') : t('Send request')}
              </ScButton>
            ) : null}
            <ScButton variant="outline" onPress={() => setAsking(false)} disabled={busy}>
              {leave ? t('Stay') : canSend ? t('Keep my account') : t('Close')}
            </ScButton>
          </View>
        </View>
      </ScSheet>

      <ConfirmSheet
        open={cancelling}
        onClose={() => setCancelling(false)}
        onConfirm={async () => {
          try {
            await cancelExitRequest(kind);
            onChange(kind, null);
            setCancelling(false);
            toast.success(
              leave ? t('Request cancelled. You stay at {garage}.', { garage: garageName }) : t('Request cancelled. Your account stays.')
            );
          } catch (err) {
            toast.error(errorText(err, t('Could not cancel the request')));
            setCancelling(false);
            await onStale();
          }
        }}
        level="light"
        title={leave ? t('Stay at {garage}?', { garage: garageName }) : t('Keep your account?')}
        body={
          <T size={14} color={colors.textSecondary}>
            {leave ? t('This cancels your request to leave the garage.') : t('This cancels your request to delete your account.')}
          </T>
        }
        confirmLabel={t('Cancel the request')}
        cancelLabel={t('Back')}
      />
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  section: { gap: 12 },
  sheet: { gap: 12, paddingHorizontal: 20, paddingTop: 4 },
  actions: { marginTop: 8, gap: 10 },
  blockers: { gap: 8 },
  blocker: {
    gap: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
}));

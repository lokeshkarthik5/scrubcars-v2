import { READINESS_KEY, useVendorReadiness } from '@repo/core/api/hooks/use-vendor-readiness';
import { GARAGE_NUDGE_REASONS, garageReady, garageSetupList, type GarageNudgeKey, type GarageReadinessRow } from '@repo/core/garage-readiness';
import { useT } from '@repo/core/i18n';
import { View } from 'react-native';

import { IconCheck, IconChevronRight } from '@repo/native-ui/icons';
import { Tap } from '@repo/native-ui/motion';
import { HubCard, LoadError, Skeleton } from '@repo/native-ui/primitives';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';

import { AppShell, garageScreen } from '@/components/app-shell';
import { SetupRing } from '@/components/home/setup-ring';
import { ScreenHeader } from '@/components/nav/screen-header';
import { useIsVendorAdmin } from '@/lib/auth';
import { useGarageBookOn } from '@/lib/garage-book';
import { go } from '@/lib/nav';
import { useRefreshOnFocus } from '@/lib/use-refresh-on-focus';

/**
 * Finish your garage (Partner 1.0.1 P-08; mockup "The full list"): the ring card (how many of
 * the counted steps are done), then every counted step: the ones not done first, in the
 * order the banner and the weekly push ask for them, each opening the screen that does it;
 * the done ones ticked green and dimmed at the bottom. Owner only (staff get a 403 from the
 * API, and the route gate sends them Home). Opened from Home's checklist card.
 */
function FinishGarageScreen() {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const isOwner = useIsVendorAdmin();
  const book = useGarageBookOn();
  const readiness = useVendorReadiness(isOwner);
  // Back from a step's screen, what was done there shows here.
  useRefreshOnFocus(READINESS_KEY);
  const data = readiness.data;
  const rows = data ? garageSetupList(data) : [];
  const ready = data ? garageReady(data) : false;
  const left = data ? data.totalCount - data.doneCount : 0;

  return (
    <AppShell gap={16} hasNav={book}>
      <ScreenHeader title={t('Finish your garage')} parent={book ? '/book/business' : '/home'} />
      {!data ? (
        readiness.isError ? (
          <LoadError what={t('your checklist')} onRetry={() => void readiness.refetch()} />
        ) : (
          <>
            <Skeleton height={92} radius={28} />
            <Skeleton height={320} radius={22} />
          </>
        )
      ) : (
        <>
          <HubCard style={styles.ringCard}>
            <SetupRing done={data.doneCount} total={data.totalCount} size={64} stroke={5} />
            <View style={styles.flex}>
              <T size={17} lh={22} weight={500} tracking={-0.01}>
                {ready ? t('Your garage is complete') : left <= 2 ? t('Almost there') : t('{count} steps to go', { count: left })}
              </T>
              <T size={13} lh={18} color={colors.dim}>
                {t('Complete garages get more bookings')}
              </T>
            </View>
          </HubCard>
          <HubCard radius={22} style={styles.list}>
            {rows.map((row, index) => (
              <StepRow key={row.key} row={row} first={index === 0} />
            ))}
          </HubCard>
        </>
      )}
    </AppShell>
  );
}

function StepRow({ row, first }: { row: GarageReadinessRow; first: boolean }) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const reason = (GARAGE_NUDGE_REASONS as Partial<Record<string, string>>)[row.key as GarageNudgeKey];
  const body = (
    <>
      <View style={[styles.check, row.done && styles.checkDone]}>{row.done ? <IconCheck size={14} stroke={2.4} color={colors.white} /> : null}</View>
      <View style={styles.flex}>
        <T size={15} lh={20} color={row.done ? colors.dim : undefined}>
          {t(row.label)}
        </T>
        {!row.done && reason ? (
          <T size={12} lh={16} color={colors.dim}>
            {t(reason)}
          </T>
        ) : null}
      </View>
    </>
  );
  if (row.done || !row.route) {
    return (
      <View
        accessible
        accessibilityLabel={row.done ? t('{step}: done', { step: t(row.label) }) : t(row.label)}
        style={[styles.row, !first && styles.rowLine, row.done && styles.doneRow]}
      >
        {body}
      </View>
    );
  }
  const route = row.route;
  return (
    <Tap
      feel="row"
      accessibilityRole="link"
      accessibilityLabel={t(row.label)}
      onPress={() => go(route)}
      style={({ pressed }) => [styles.row, !first && styles.rowLine, pressed && styles.rowWash]}
    >
      {body}
      <IconChevronRight size={16} color={colors.textMuted} />
    </Tap>
  );
}

export default garageScreen(FinishGarageScreen);

const useStyles = createStyles((c) => ({
  flex: { flex: 1, minWidth: 0 },
  ringCard: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 18 },
  list: { paddingVertical: 4, overflow: 'hidden' },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  rowLine: { borderTopWidth: 1, borderTopColor: c.line },
  rowWash: { backgroundColor: c.disc },
  doneRow: { opacity: 0.7 },
  check: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: c.outlineSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkDone: { borderColor: c.success, backgroundColor: c.success },
}));

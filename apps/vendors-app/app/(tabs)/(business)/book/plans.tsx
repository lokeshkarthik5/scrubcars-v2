import type { GaragePlan } from '@repo/core/api/garage-plans';
import { useBookServices } from '@repo/core/api/hooks/use-garage-book';
import { useArchivePlan, useCreatePlan, usePlans, useUpdatePlan } from '@repo/core/api/hooks/use-garage-plans';
import { rupees } from '@repo/core/garage-book';
import { useT, useTn } from '@repo/core/i18n';
import { useState } from 'react';
import { View } from 'react-native';

import { Edge, RedButton } from '@repo/native-ui/finish';
import { IconChevronRight, IconPlus } from '@repo/native-ui/icons';
import { Tap } from '@repo/native-ui/motion';
import { LoadError, SkeletonList } from '@repo/native-ui/primitives';
import { ScSheet } from '@repo/native-ui/sheet';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';
import { toast } from '@repo/native-ui/toast';

import { garageScreen } from '@/components/app-shell';
import { BookScreen } from '@/components/book/book-screen';
import { AddButton, BookInput, Chip, Empty, FieldLabel, Footnote, RaisedButton, SwitchRow, Tag } from '@/components/book/parts';
import { ScreenHeader } from '@/components/nav/screen-header';
import { useIsVendorAdmin } from '@/lib/auth';
import { moneyTyping } from '@/lib/garage-book-2';
import { PLAN_FORM_LIMITS, planError, planFormService, planInput, planLine, planSavings, type PlanForm } from '@/lib/plans-view';

/**
 * Monthly plans (0091, Partner 1.0.1 P-12; the owner's): the garage's plans, each with what
 * it gives, its price and how many customers are on it now, and "New plan". A plan is sold
 * at the counter from a customer's page (cash or UPI, this month or the next) and each wash
 * is used on a job; there is no auto-renew. Tapping a plan changes it or archives it (sales
 * already made keep running).
 */
function PlansScreen() {
  const t = useT();
  const tn = useTn();
  const styles = useStyles();
  const colors = useColors();
  const isOwner = useIsVendorAdmin();
  const plans = usePlans(isOwner);
  const [editing, setEditing] = useState<GaragePlan | 'new' | null>(null);
  const list = plans.data?.plans ?? [];
  return (
    <BookScreen>
      <ScreenHeader
        title={t('Monthly plans')}
        right={isOwner && list.length > 0 ? <AddButton label={t('New plan')} accessibilityLabel={t('New monthly plan')} onPress={() => setEditing('new')} /> : null}
      />
      {!isOwner ? (
        <Empty>{t('Only the garage’s owner sees money.')}</Empty>
      ) : !plans.data ? (
        plans.isError ? <LoadError what={t('your plans')} onRetry={() => void plans.refetch()} /> : <SkeletonList count={2} height={96} />
      ) : list.length === 0 ? (
        <Edge radius={22} innerStyle={styles.intro}>
          <T variant="t3" weight={600}>
            {t('Sell washes by the month')}
          </T>
          <T size={13} lh={19} color={colors.textSecondary}>
            {t('For example 4 Foam washes a month for ₹1,599. You sell it at the counter and take the money yourself; each wash is ticked off on the job.')}
          </T>
          <RedButton onPress={() => setEditing('new')} height={48} radius={16}>
            <View style={styles.redLabel}>
              <IconPlus size={18} color="#FFFFFF" />
              <T variant="t3" weight={600} color="#FFFFFF">
                {t('New plan')}
              </T>
            </View>
          </RedButton>
        </Edge>
      ) : (
        <View style={styles.list}>
          {list.map((plan) => (
            <Tap
              key={plan.id}
              feel="card"
              accessibilityRole="button"
              accessibilityHint={t('Opens it to change or archive')}
              onPress={() => setEditing(plan)}
            >
              <Edge radius={22} innerStyle={styles.plan}>
                <View style={styles.flex}>
                  <View style={styles.nameLine}>
                    <T variant="t3" weight={600} numberOfLines={1} style={styles.shrink}>
                      {plan.name}
                    </T>
                    {!plan.active ? <Tag>{t('Off sale')}</Tag> : null}
                  </View>
                  <T size={13} color={colors.textSecondary} numberOfLines={1}>
                    {planLine(plan)}
                  </T>
                  <T size={12} color={plan.liveCount > 0 ? colors.textPrimary : colors.textMuted}>
                    {plan.liveCount > 0 ? tn(plan.liveCount, '{count} customer on it now', '{count} customers on it now') : t('Not sold yet')}
                  </T>
                </View>
                <IconChevronRight size={18} color={colors.textMuted} />
              </Edge>
            </Tap>
          ))}
        </View>
      )}
      {isOwner ? (
        <Footnote>
          {t('Plans are for your own customers. Sell one from the customer’s page; the money shows in today’s takings. Unused washes end with the month, and nothing renews by itself.')}
        </Footnote>
      ) : null}
      {isOwner && editing ? <PlanSheet plan={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}
    </BookScreen>
  );
}

/** New monthly plan, or change one: name, the service it covers (optional), washes and price a month. */
function PlanSheet({ plan, onClose }: { plan: GaragePlan | null; onClose: () => void }) {
  const t = useT();
  const styles = useStyles();
  const colors = useColors();
  const services = useBookServices(true);
  const create = useCreatePlan();
  const update = useUpdatePlan();
  const archive = useArchivePlan();
  const [form, setForm] = useState<PlanForm>(() => ({
    name: plan?.name ?? '',
    serviceId: plan?.serviceId ?? null,
    visits: plan ? String(plan.visitsPerPeriod) : '4',
    price: plan?.pricePaise ? String(plan.pricePaise / 100) : '',
  }));
  const [active, setActive] = useState(plan?.active ?? true);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const change = (patch: Partial<PlanForm>) => setForm((current) => ({ ...current, ...patch }));
  const choices = (services.data ?? []).filter((service) => !service.isAddon);
  // A plan whose service was deleted is "Any wash" here, and says so (review fix).
  const { serviceId, gone: serviceGone } = planFormService(
    plan?.serviceId,
    form.serviceId,
    services.data ? choices.map((s) => s.id) : undefined
  );
  const service = choices.find((s) => s.id === serviceId);
  const input = planInput({ ...form, serviceId });
  const savings = planSavings(input?.visitsPerPeriod ?? 0, service?.pricePaise, input?.pricePaise ?? null);
  const busy = create.isPending || update.isPending || archive.isPending;
  const failed = (failure: unknown) => setError(planError(failure, t('Couldn’t save the plan. Try again.')));

  const save = () => {
    if (!input) return;
    setError(null);
    if (plan) {
      update.mutate(
        { id: plan.id, patch: { ...input, active } },
        {
          onSuccess: () => {
            toast.success(t('Plan saved'));
            onClose();
          },
          onError: failed,
        }
      );
    } else {
      create.mutate(input, {
        onSuccess: () => {
          toast.success(t('{plan} is on sale', { plan: input.name }));
          onClose();
        },
        onError: failed,
      });
    }
  };

  return (
    <ScSheet open onClose={onClose} dismissible={!busy} accessibilityLabel={plan ? t('Change plan') : t('New monthly plan')} horizontalPadding={16}>
      <View style={styles.sheet}>
        <T variant="t2">{plan ? t('Change plan') : t('New monthly plan')}</T>
        <FieldLabel>{t('Plan name')}</FieldLabel>
        <BookInput
          value={form.name}
          onChangeText={(name) => change({ name })}
          maxLength={PLAN_FORM_LIMITS.nameMax}
          placeholder={t('Monthly wash club')}
          accessibilityLabel={t('Plan name')}
          autoCapitalize="words"
        />
        <FieldLabel>{t('Service (optional)')}</FieldLabel>
        <View style={styles.wrap}>
          <Chip label={t('Any wash')} on={serviceId === null} onPress={() => change({ serviceId: null })} />
          {choices.map((option) => (
            <Chip
              key={option.id}
              label={option.name}
              figure={rupees(option.pricePaise) ?? undefined}
              on={serviceId === option.id}
              onPress={() => change({ serviceId: option.id })}
            />
          ))}
        </View>
        {serviceGone && serviceId === null ? (
          <T size={12} lh={17} color={colors.textSecondary}>
            {t('Its service was removed; it now counts any wash.')}
          </T>
        ) : null}
        <View style={styles.pair}>
          <View style={styles.field}>
            <FieldLabel>{t('Washes a month')}</FieldLabel>
            <BookInput
              value={form.visits}
              onChangeText={(text) => change({ visits: text.replace(/\D/g, '').slice(0, 2) })}
              keyboardType="number-pad"
              placeholder="4"
              accessibilityLabel={t('Washes a month')}
            />
          </View>
          <View style={styles.field}>
            <FieldLabel>{t('Price a month (₹)')}</FieldLabel>
            <BookInput
              value={form.price}
              onChangeText={(text) => change({ price: moneyTyping(text) })}
              keyboardType="decimal-pad"
              placeholder="1599"
              accessibilityLabel={t('Price a month')}
            />
          </View>
        </View>
        <T size={12} lh={17} color={colors.textSecondary}>
          {savings
            ? `${t('Customer saves {amount} a month ({percent}%).', { amount: rupees(savings.savePaise) ?? '', percent: savings.percent })} ${t('Unused washes end with the month.')}`
            : t('Unused washes end with the month.')}
        </T>
        {plan ? <SwitchRow title={t('On sale')} sub={t('Off: no new sales. Customers on it keep their washes.')} checked={active} onChange={setActive} /> : null}
        {plan ? (
          <T size={12} color={colors.textMuted}>
            {t('Changes are for new sales. Plans already sold keep what they were sold with.')}
          </T>
        ) : null}
        {error ? (
          <T accessibilityRole="alert" size={13} color={colors.error}>
            {error}
          </T>
        ) : null}
        <RaisedButton label={busy ? t('Saving…') : plan ? t('Save') : t('Put it on sale')} disabled={!input || busy} onPress={save} />
        {plan ? (
          <Tap
            feel="row"
            accessibilityRole="button"
            disabled={busy}
            onPress={() =>
              confirmArchive
                ? archive.mutate(plan.id, {
                    onSuccess: () => {
                      toast.success(t('Plan archived'));
                      onClose();
                    },
                    onError: failed,
                  })
                : setConfirmArchive(true)
            }
            style={styles.remove}
          >
            <T variant="t4" color="#FF8A95" align="center">
              {confirmArchive ? t('Tap again to archive it') : t('Archive this plan')}
            </T>
          </Tap>
        ) : null}
      </View>
    </ScSheet>
  );
}

export default garageScreen(PlansScreen);

const useStyles = createStyles(() => ({
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  intro: { padding: 16, gap: 10 },
  redLabel: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  list: { gap: 8 },
  plan: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sheet: { gap: 12, paddingBottom: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 6 },
  pair: { flexDirection: 'row', gap: 8 },
  field: { flex: 1, minWidth: 0, gap: 8 },
  remove: { minHeight: 44, justifyContent: 'center' },
}));

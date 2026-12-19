import type { BookCustomer } from '@repo/core/api/garage-book';
import type { PlanPaidVia, PlanSale } from '@repo/core/api/garage-plans';
import { useCancelPlanSale, usePlans, useSellPlan } from '@repo/core/api/hooks/use-garage-plans';
import { rupees } from '@repo/core/garage-book';
import { msg, useT } from '@repo/core/i18n';
import { type ReactNode, useState } from 'react';
import { View } from 'react-native';

import { RedButton } from '@repo/native-ui/finish';
import { IconCheck, IconPlus } from '@repo/native-ui/icons';
import { Tap } from '@repo/native-ui/motion';
import { ConfirmSheet, ScSheet } from '@repo/native-ui/sheet';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';
import { toast } from '@repo/native-ui/toast';

import { canCancelSale, planError, planLine, planMonth, planUseLine, sellMonthWord } from '@/lib/plans-view';

import { Empty, FieldLabel, go, Overline, RaisedButton, Seg } from './parts';

const PAID_VIA = [
  { value: 'upi', label: 'UPI' },
  { value: 'cash', label: msg('Cash') },
] as const;

/**
 * A customer's monthly plans on their page (0091, P-12; mockup "On a customer"): each plan
 * still running on a red-tinted card, its month, a dot per wash (ticked once used), "2 of 4
 * used · ends 31 Dec", and Cancel sale while no wash is used (the owner's). Under them the
 * owner's "Sell a plan". Only the garage's own customers have plans; staff see the cards
 * without prices and sell nothing.
 */
export function CustomerPlans({ customer, isOwner }: { customer: BookCustomer; isOwner: boolean }) {
  const t = useT();
  const styles = useStyles();
  const [selling, setSelling] = useState(false);
  const [cancelling, setCancelling] = useState<PlanSale | null>(null);
  const [cancelError, setCancelError] = useState<string | undefined>(undefined);
  const cancel = useCancelPlanSale();
  const live = (customer.plans ?? []).filter((sale) => sale.live);
  if (customer.viaDetlio || (!isOwner && live.length === 0)) return null;
  return (
    <View style={styles.group}>
      <Overline>{t('Monthly plan')}</Overline>
      {live.map((sale) => (
        <PlanSaleCard key={sale.id} sale={sale} onCancel={isOwner && canCancelSale(sale) ? () => setCancelling(sale) : undefined} />
      ))}
      {isOwner ? (
        <RaisedButton label={live.length > 0 ? t('Sell another plan') : t('Sell a plan')} icon={<IconPlus size={18} />} onPress={() => setSelling(true)} />
      ) : null}
      {isOwner && selling ? <SellPlanSheet customer={customer} onClose={() => setSelling(false)} /> : null}
      <ConfirmSheet
        open={cancelling !== null}
        onClose={() => {
          setCancelling(null);
          setCancelError(undefined);
        }}
        level="firm"
        title={cancelling ? t('Cancel {plan} for {name}?', { plan: cancelling.name, name: customer.name }) : t('Cancel this sale?')}
        body={
          cancelling?.pricePaise !== undefined
            ? t('For a sale made by mistake. Give back the {amount} you took; it comes off today’s takings.', { amount: rupees(cancelling.pricePaise) ?? '' })
            : t('For a sale made by mistake.')
        }
        confirmLabel={t('Cancel sale')}
        cancelLabel={t('Keep it')}
        error={cancelError}
        onConfirm={async () => {
          if (!cancelling) return;
          try {
            await cancel.mutateAsync(cancelling.id);
            toast.success(t('Sale cancelled'));
            setCancelling(null);
            setCancelError(undefined);
          } catch (error) {
            setCancelError(planError(error, t('Couldn’t cancel it. Try again.')));
          }
        }}
      />
    </View>
  );
}

/** One running plan: name, month, a dot per wash (ticked once used), what is left. */
export function PlanSaleCard({ sale, onCancel, footer }: { sale: PlanSale; onCancel?: () => void; footer?: ReactNode }) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const line = planUseLine(sale);
  return (
    <View style={styles.card} accessible={!onCancel && !footer} accessibilityLabel={`${sale.name}, ${planMonth(sale)}. ${line}`}>
      <View style={styles.head}>
        <T size={16} weight={600} numberOfLines={1} style={styles.flex}>
          {sale.name}
        </T>
        <View style={styles.month}>
          <T size={12} weight={600}>
            {planMonth(sale)}
          </T>
        </View>
      </View>
      <View style={styles.dots}>
        {Array.from({ length: sale.visitsTotal }, (_, index) => {
          const used = index < sale.visitsUsed;
          return (
            <View key={index} style={[styles.dot, used && styles.dotUsed]}>
              {used ? <IconCheck size={11} stroke={2.6} color={colors.white} /> : null}
            </View>
          );
        })}
      </View>
      <T num size={13} color={colors.textSecondary}>
        {line}
      </T>
      {footer}
      {onCancel ? (
        <Tap feel="row" accessibilityRole="button" onPress={onCancel} style={styles.cancel}>
          <T size={13} weight={500} color="#FF8A95">
            {t('Cancel sale')}
          </T>
        </Tap>
      ) : null}
    </View>
  );
}

/**
 * Sell a plan to this customer (owner): which plan, this month or next, UPI or cash, then a
 * confirm step that says the price before anything is sold. The money is taken at the counter
 * and shows in today's takings.
 */
function SellPlanSheet({ customer, onClose }: { customer: BookCustomer; onClose: () => void }) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const plans = usePlans(true);
  const sell = useSellPlan();
  const onSale = (plans.data?.plans ?? []).filter((plan) => plan.active);
  const months = plans.data?.months;
  const [planId, setPlanId] = useState<string | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [paidVia, setPaidVia] = useState<PlanPaidVia>('upi');
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const plan = onSale.find((p) => p.id === planId) ?? (onSale.length === 1 ? onSale[0] : undefined);
  const chosenMonth = month ?? months?.[0] ?? null;
  const price = rupees(plan?.pricePaise) ?? '';
  const monthOptions = months ? months.map((value) => ({ value, label: sellMonthWord(value, months) })) : [];

  const confirm = () => {
    if (!plan || !chosenMonth) return;
    setError(null);
    sell.mutate(
      { planId: plan.id, customerId: customer.id, paidVia, month: chosenMonth },
      {
        onSuccess: () => {
          toast.success(t('{plan} sold to {name}', { plan: plan.name, name: customer.name }));
          onClose();
        },
        onError: (failure) => setError(planError(failure, t('Couldn’t sell it. Try again.'))),
      }
    );
  };

  return (
    <ScSheet open onClose={onClose} dismissible={!sell.isPending} accessibilityLabel={t('Sell a plan')} horizontalPadding={16}>
      <View style={styles.sheet}>
        <T variant="t2">{confirming && plan ? t('Sell {plan}?', { plan: plan.name }) : t('Sell a plan')}</T>
        {!plans.data ? (
          plans.isError ? (
            <Empty>{t('Couldn’t load your plans. Try again.')}</Empty>
          ) : (
            <T size={13} color={colors.textSecondary}>
              {t('Loading…')}
            </T>
          )
        ) : onSale.length === 0 ? (
          <>
            <Empty>{t('No plans on sale yet. Make one in Business › Monthly plans.')}</Empty>
            <RaisedButton
              label={t('Make a plan')}
              onPress={() => {
                onClose();
                go('/book/plans');
              }}
            />
          </>
        ) : confirming && plan && chosenMonth && months ? (
          <>
            <View style={styles.summary}>
              <SummaryLine label={t('Customer')} value={customer.name} />
              <SummaryLine label={t('Plan')} value={planLine(plan)} />
              <SummaryLine label={t('Month')} value={sellMonthWord(chosenMonth, months)} />
              <SummaryLine label={t('Paid by')} value={paidVia === 'upi' ? 'UPI' : t('Cash')} />
            </View>
            <T size={12} color={colors.textSecondary}>
              {t('Take the money at the counter. It shows in today’s takings. Unused washes end with the month.')}
            </T>
            {error ? (
              <T accessibilityRole="alert" size={13} color={colors.error}>
                {error}
              </T>
            ) : null}
            <RedButton onPress={confirm} disabled={sell.isPending} height={52} radius={16}>
              {sell.isPending ? t('Selling…') : t('Sell for {amount}', { amount: price })}
            </RedButton>
            <RaisedButton label={t('Back')} disabled={sell.isPending} onPress={() => setConfirming(false)} />
          </>
        ) : (
          <>
            <FieldLabel>{t('Plan')}</FieldLabel>
            <View style={styles.choices}>
              {onSale.map((option) => (
                <Tap
                  key={option.id}
                  feel="card"
                  accessibilityRole="button"
                  accessibilityState={{ selected: plan?.id === option.id }}
                  onPress={() => setPlanId(option.id)}
                  style={[styles.choice, plan?.id === option.id && styles.choiceOn]}
                >
                  <T size={14} weight={600} numberOfLines={1}>
                    {option.name}
                  </T>
                  <T size={12} color={colors.textSecondary} numberOfLines={1}>
                    {planLine(option)}
                  </T>
                </Tap>
              ))}
            </View>
            {months ? (
              <>
                <FieldLabel>{t('Month')}</FieldLabel>
                <Seg<string> label={msg('Month')} value={chosenMonth ?? months[0]} options={monthOptions} onChange={setMonth} />
              </>
            ) : null}
            <FieldLabel>{t('Paid by')}</FieldLabel>
            <Seg<PlanPaidVia> label={msg('Paid by')} value={paidVia} options={PAID_VIA} onChange={setPaidVia} />
            <RaisedButton label={plan ? t('Next · {amount}', { amount: price }) : t('Choose a plan')} disabled={!plan} onPress={() => setConfirming(true)} />
          </>
        )}
      </View>
    </ScSheet>
  );
}

function SummaryLine({ label, value }: { label: string; value: string }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.summaryLine}>
      <T size={13} color={colors.textSecondary}>
        {label}
      </T>
      <T size={14} weight={600} align="right" numberOfLines={2} style={styles.flex}>
        {value}
      </T>
    </View>
  );
}

const useStyles = createStyles((c) => ({
  flex: { flex: 1, minWidth: 0 },
  group: { gap: 8 },
  // Red-tinted like the request card: the customer's plan stands out on their page.
  card: { borderRadius: 22, borderWidth: 1, borderColor: c.redBorder, backgroundColor: c.redWash, padding: 16, gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  month: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, backgroundColor: c.disc },
  dots: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  dot: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, borderColor: c.outlineSoft, alignItems: 'center', justifyContent: 'center' },
  dotUsed: { borderColor: c.success, backgroundColor: c.success },
  cancel: { minHeight: 40, justifyContent: 'center', alignSelf: 'flex-start' },
  sheet: { gap: 12, paddingBottom: 8 },
  choices: { gap: 8 },
  choice: { borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.disc, paddingHorizontal: 14, paddingVertical: 12, gap: 2 },
  choiceOn: { borderColor: c.redBorder, backgroundColor: c.redWash },
  summary: { gap: 8, borderRadius: 16, borderWidth: 1, borderColor: c.line, padding: 14 },
  summaryLine: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
}));

import type { BookCustomerRow, NewWalkIn, OwnJob } from '@repo/core/api/garage-book';
import { useBookCustomer, useBookCustomers, useBookReminders, useBookServices } from '@repo/core/api/hooks/use-garage-book';
import {
  DEFAULT_INTERVAL_DAYS,
  carName,
  newClientId,
  plateText,
  remindLine,
  rupees,
  shortDate,
  walkInTime,
  type JobPayment,
  type WhenChoice,
} from '@repo/core/garage-book';
import { useDebounced } from '@repo/core/hooks/use-debounced';
import { msg, useT, useTn } from '@repo/core/i18n';
import DateTimePicker from '@react-native-community/datetimepicker';
import { type Href, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Platform, View } from 'react-native';
import { Tap } from '@repo/native-ui/motion';

import { Edge, RedButton, RedLight } from '@repo/native-ui/finish';
import { tick } from '@/lib/haptics';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';
import { toast } from '@repo/native-ui/toast';

import { garageScreen } from '@/components/app-shell';
import { BookScreen } from '@/components/book/book-screen';
import { BookInput, Disc, Footnote, PickTile, Plate, Seg, Switch } from '@/components/book/parts';
import { ScreenHeader } from '@/components/nav/screen-header';
import { useIsVendorAdmin } from '@/lib/auth';
import { saveWalkIn, useWalkInQueue } from '@/lib/book-offline';
import { planError, planForJob } from '@/lib/plans-view';
import { walkInBlocker, walkInPricePaise, walkInPriceTyping } from '@/lib/walk-in-form';

const WHEN = [
  { value: 'now', label: msg('Now') },
  { value: 'later', label: msg('Later today') },
  { value: 'pick', label: msg('Pick a time') },
] as const;

const PAYMENTS = [
  { value: 'upi', label: 'UPI' },
  { value: 'cash', label: msg('Cash') },
  { value: 'later', label: msg('Pay later') },
] as const;

/**
 * Add a walk-in (S1; the web's app/book/new/page.tsx). With no signal it is saved on the phone
 * with its client id and sent later, and Today shows it as waiting.
 */
function NewWalkInScreen() {
  const t = useT();
  const tn = useTn();
  const styles = useStyles();
  const colors = useColors();
  const isOwner = useIsVendorAdmin();
  const offline = useWalkInQueue((s) => s.offline);
  const params = useLocalSearchParams<{ customer?: string }>();
  const [clientId] = useState(() => newClientId());
  const [typed, setTyped] = useState('');
  const [chosen, setChosen] = useState<BookCustomerRow | null>(null);
  const [cleared, setCleared] = useState(false);
  const [name, setName] = useState('');
  const [car, setCar] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [other, setOther] = useState<{ label: string; rupees: string } | null>(null);
  const [when, setWhen] = useState<WhenChoice>('now');
  const [time, setTime] = useState<Date | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [payment, setPayment] = useState<JobPayment>('upi');
  const [remind, setRemind] = useState(true);
  const [saving, setSaving] = useState(false);
  // Pay with a wash of the customer's monthly plan (0091, P-12), when they have one running.
  const [planWash, setPlanWash] = useState(false);

  const services = useBookServices();
  const reminders = useBookReminders();
  const interval = reminders.data?.defaultIntervalDays ?? DEFAULT_INTERVAL_DAYS;
  const search = useDebounced(typed.trim(), 250);
  const fromLink = params.customer ?? null;
  const matches = useBookCustomers({ filter: 'own', q: search }, search.length >= 3 && !chosen && (cleared || !fromLink));
  const linked = useBookCustomer(fromLink && fromLink.startsWith('own:') ? fromLink : null);
  const linkedRow = useMemo<BookCustomerRow | null>(() => {
    const c = linked.data;
    if (!c) return null;
    return {
      id: c.id,
      source: 'own',
      viaDetlio: false,
      name: c.name,
      phone: c.phone,
      cars: c.cars,
      lastVisitAt: c.history[0]?.at ?? null,
      visits: c.visits,
      remindedAt: null,
      due: { state: 'none', dueOn: null, daysSince: null, intervalDays: null },
    };
  }, [linked.data]);

  const match = chosen ?? (cleared ? null : linkedRow);
  // A plan wash is one customer's (review fix): another customer, or none, starts with it off.
  // Set while rendering, so the next customer's plan is never shown switched on for a frame.
  const matchId = match?.id ?? null;
  const [planWashFor, setPlanWashFor] = useState(matchId);
  if (planWashFor !== matchId) {
    setPlanWashFor(matchId);
    setPlanWash(false);
  }
  // The chosen own customer's page, for their monthly plans (the linked one is the same read).
  const chosenPage = useBookCustomer(match && match.id.startsWith('own:') ? match.id : null);
  // A wash from their plan pays for this job if the job falls in the plan's month (the API's rule).
  const jobAt = walkInTime(when, new Date(), when === 'pick' && time ? time.toISOString() : null).scheduledAt;
  const plan = match ? planForJob(chosenPage.data?.plans, jobAt) : null;
  const onPlan = planWash && plan !== null;
  const suggestion = !match ? matches.data?.customers[0] : undefined;
  const lines = (services.data ?? []).filter((service) => picked.includes(service.id));
  // "1,500" and "1 500" are prices too (B13): commas and spaces go before it is read.
  const otherPaise = other && other.label.trim() ? walkInPricePaise(other.rupees) : null;
  const count = lines.length + (otherPaise ? 1 : 0);
  // A plan wash is ₹0: the customer paid for it with the plan.
  const totalPaise = onPlan ? 0 : lines.reduce((sum, line) => sum + line.pricePaise, 0) + (otherPaise ?? 0);
  const looksLikePhone = /^[+\d\s-]{10,}$/.test(typed.trim());
  // Why Save is greyed, shown above it (B13); null when it can be pressed.
  const blocker = walkInBlocker({
    picked: lines.length,
    other,
    hasCustomer: match !== null || typed.trim().length > 0 || name.trim().length > 0,
    needsTime: when === 'pick' && time === null,
  });
  const ready = blocker === null && count > 0;

  const save = async () => {
    const timing = walkInTime(when, new Date(), when === 'pick' && time ? time.toISOString() : null);
    const [make, ...model] = car.trim().split(/\s+/);
    const input: NewWalkIn = {
      clientId,
      customer: match
        ? { id: match.id }
        : {
            name: name.trim() || undefined,
            phone: looksLikePhone ? typed.trim() : undefined,
            plate: looksLikePhone ? undefined : typed.trim() || undefined,
            make: make || undefined,
            model: model.join(' ') || undefined,
          },
      lines: [...lines.map((line) => ({ serviceId: line.id })), ...(otherPaise ? [{ label: other!.label.trim(), pricePaise: otherPaise }] : [])],
      scheduledAt: timing.scheduledAt,
      status: timing.status,
      payment,
      remindInDays: remind ? interval : null,
      // The server makes it a plan wash: payment 'plan', its lines at ₹0.
      ...(onPlan && plan ? { planSubscriptionId: plan.id } : {}),
    };
    // How Today shows it while it waits for a signal.
    const preview: OwnJob = {
      source: 'own',
      id: clientId,
      clientId,
      customerId: match?.id ?? `own:${clientId}`,
      name: match?.name ?? (name.trim() || plateText(typed) || t('Walk-in')),
      scheduledAt: timing.scheduledAt,
      status: timing.status,
      doneAt: null,
      car: null,
      lines: [...lines.map((line) => ({ serviceId: line.id, label: line.name, qty: 1 })), ...(otherPaise ? [{ serviceId: null, label: other!.label.trim(), qty: 1 }] : [])],
      payment: onPlan ? 'plan' : payment,
      remindInDays: remind ? interval : null,
      visitNumber: 0,
      ...(onPlan && plan ? { plan: { subscriptionId: plan.id, name: plan.name } } : {}),
    };
    setSaving(true);
    try {
      const { job, queued } = await saveWalkIn(input, preview);
      if (queued) toast.info(t('No signal. Saved on this phone; it sends when you are back online.'));
      router.replace(`/home?added=${encodeURIComponent(queued ? job.clientId : job.id)}` as Href);
    } catch (error) {
      toast.error(planError(error, t("Couldn't save the job. Try again.")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <BookScreen
      gap={18}
      hasNav={false}
      footer={
        <View style={styles.footer}>
          {blocker && !saving ? (
            <T size={12} lh={16} color={colors.textSecondary} accessibilityLiveRegion="polite" testID="walk-in-blocker">
              {t(blocker)}
            </T>
          ) : null}
          <View style={styles.bar}>
            <View style={styles.flex}>
              <T variant="over" color={colors.textMuted}>
                {isOwner
                  ? t('Total · {services}', { services: tn(count, '{count} service', '{count} services') })
                  : tn(count, '{count} service', '{count} services')}
              </T>
              {isOwner ? (
                <T num size={22} weight={600}>
                  {rupees(totalPaise) ?? '₹0'}
                </T>
              ) : null}
            </View>
            <RedButton onPress={() => {
              tick();
              void save();
            }} disabled={!ready || saving} height={52} radius={18} style={styles.save}>
              {saving ? t('Saving…') : t('Save job')}
            </RedButton>
          </View>
        </View>
      }
    >
      <ScreenHeader
        title={t('New walk-in job')}
        close
        right={
          offline ? (
            <View style={styles.noSignal}>
              <View style={styles.amberDot} />
              <T size={11} weight={500} color="#F5C46B">
                {t('No signal')}
              </T>
            </View>
          ) : null
        }
      />

      <View style={styles.group}>
        <T variant="t4" weight={600} color="#D4D4DA">
          {t('Number plate or phone')}
        </T>
        <BookInput
          height={52}
          value={typed}
          onChangeText={(text) => {
            setTyped(text);
            setChosen(null);
            setCleared(true);
          }}
          placeholder={t('TN 09 AB 4521 or 98400 12345')}
          autoCapitalize="characters"
          autoCorrect={false}
          accessibilityLabel={t('Number plate or phone')}
        />
        {plateText(typed) && !looksLikePhone && /\d/.test(typed) ? <Plate plate={typed} /> : null}
        {match ? (
          <CustomerMatch
            row={match}
            chosen
            onPress={() => {
              setChosen(null);
              setCleared(true);
            }}
          />
        ) : (
          <>
            {suggestion ? <CustomerMatch row={suggestion} chosen={false} onPress={() => setChosen(suggestion)} /> : null}
            {/* Always there until a saved customer is chosen (1.0.1 P-03): a walk-in's name is optional. */}
            <View style={styles.pair}>
              <BookInput
                value={name}
                onChangeText={setName}
                // Short, so it fits half the row (P-03); the field's name says whose.
                placeholder={t('Name (optional)')}
                accessibilityLabel={t("Customer's name")}
                autoCapitalize="words"
                style={styles.flex}
              />
              <BookInput value={car} onChangeText={setCar} placeholder={t('Car (Hyundai Creta)')} accessibilityLabel={t('Car')} style={styles.flex} />
            </View>
            <T size={12} lh={16} color={colors.textSecondary}>
              {t('Shown in Customers, on the bill and in WhatsApp reminders.')}
            </T>
          </>
        )}
      </View>

      <View style={styles.group}>
        <T variant="t4" weight={600} color="#D4D4DA">
          {t('Services, from your price list')}
        </T>
        <View style={styles.grid}>
          {(services.data ?? []).map((service) => (
            <PickTile
              key={service.id}
              title={service.name}
              sub={[rupees(service.pricePaise), service.durationMins ? t('{mins} min', { mins: service.durationMins }) : null].filter(Boolean).join(' · ')}
              on={picked.includes(service.id)}
              onPress={() => setPicked((list) => (list.includes(service.id) ? list.filter((id) => id !== service.id) : [...list, service.id]))}
            />
          ))}
          <PickTile title={t('+ Other')} sub={t('Type a job and price')} on={other !== null} onPress={() => setOther((value) => (value ? null : { label: '', rupees: '' }))} />
        </View>
        {other ? (
          <View style={styles.pair}>
            <BookInput value={other.label} onChangeText={(label) => setOther({ ...other, label })} placeholder={t('Headlight polish')} accessibilityLabel={t('The job')} style={styles.flex} />
            <BookInput
              value={other.rupees}
              onChangeText={(text) => setOther({ ...other, rupees: walkInPriceTyping(text) })}
              placeholder={t('₹ price')}
              keyboardType="numeric"
              accessibilityLabel={t('Price in rupees')}
              style={styles.price}
            />
          </View>
        ) : null}
      </View>

      <View style={styles.group}>
        <T variant="t4" weight={600} color="#D4D4DA">
          {t('When')}
        </T>
        <Seg<WhenChoice>
          label={msg('When')}
          value={when}
          options={WHEN}
          onChange={(next) => {
            setWhen(next);
            if (next === 'pick') setShowPicker(true);
          }}
        />
        {when === 'pick' ? (
          <Tap feel="card" accessibilityRole="button" onPress={() => setShowPicker(true)}>
            <T variant="t3" color={colors.textSecondary}>
              {time ? time.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : t('Tap to pick a time')}
            </T>
          </Tap>
        ) : null}
        {showPicker ? (
          <DateTimePicker
            mode="time"
            value={time ?? new Date()}
            display={Platform.OS === 'ios' ? 'spinner' : 'default'}
            onChange={(event, date) => {
              setShowPicker(Platform.OS === 'ios');
              if (event.type === 'set' && date) setTime(date);
            }}
          />
        ) : null}
      </View>

      <View style={styles.group}>
        <T variant="t4" weight={600} color="#D4D4DA">
          {t('Payment')}
        </T>
        {plan ? (
          <Edge radius={18} innerStyle={styles.remind}>
            <View style={styles.flex}>
              <T variant="t3" weight={600}>
                {t('Use a wash from {plan} ({count} left)', { plan: plan.name, count: plan.visitsLeft })}
              </T>
              <T size={12} color={colors.textSecondary}>
                {onPlan ? t('This job is ₹0, paid by the plan.') : t('The job is then ₹0, paid by the plan.')}
              </T>
            </View>
            <Switch checked={onPlan} onChange={setPlanWash} label={t('Use a plan wash')} />
          </Edge>
        ) : null}
        {onPlan ? (
          <Edge radius={18} innerStyle={styles.planPaid} accessibilityLabel={t('Payment: plan')}>
            <T variant="t3" weight={600}>
              {t('Plan')}
            </T>
            <T size={13} color={colors.textSecondary} numberOfLines={1} style={styles.flex}>
              {plan?.name}
            </T>
          </Edge>
        ) : (
          <Seg<JobPayment> label={msg('Payment')} value={payment} options={PAYMENTS} onChange={setPayment} />
        )}
      </View>

      <Edge radius={18} innerStyle={styles.remind}>
        <View style={styles.flex}>
          <T variant="t3" weight={600}>
            {t('Remind to wash again')}
          </T>
          <T size={12} color={colors.textSecondary}>
            {remind ? t('{when} · from your WhatsApp', { when: remindLine(interval, new Date()) }) : t('Off for this job')}
          </T>
        </View>
        <Switch checked={remind} onChange={setRemind} label={t('Remind to wash again')} />
      </Edge>

      <Footnote>
        {offline
          ? t('No signal: the job is saved on this phone and sent as soon as you are back online.')
          : t('Saved jobs show on Today straight away. Walk-ins never change your Detlio slots.')}
      </Footnote>
    </BookScreen>
  );
}

function CustomerMatch({ row, chosen, onPress }: { row: BookCustomerRow; chosen: boolean; onPress: () => void }) {
  const t = useT();
  const tn = useTn();
  const styles = useStyles();
  const colors = useColors();
  const firstCar = row.cars[0];
  return (
    <Tap feel="card" accessibilityRole="button" accessibilityState={{ selected: chosen }} onPress={onPress}>
      <Edge radius={18} innerStyle={styles.match}>
        <Disc name={row.name} size={36} />
        <View style={styles.flex}>
          <T variant="t3" weight={600} numberOfLines={1}>
            {`${row.name}${firstCar && carName(firstCar) ? ` · ${carName(firstCar)}` : ''}`}
          </T>
          <T size={12} color={colors.textSecondary} numberOfLines={1}>
            {`${tn(row.visits, 'Your customer · {count} visit', 'Your customer · {count} visits')}${row.lastVisitAt ? ` · ${t('last {date}', { date: shortDate(row.lastVisitAt) })}` : ''}${chosen ? '' : ` · ${t('tap to use')}`}`}
          </T>
        </View>
        <RedLight state={chosen ? 'on' : 'dim'} width={18} />
      </Edge>
    </Tap>
  );
}

/**
 * A tab screen stays mounted between visits, so each visit gets a fresh form and a new client
 * id: the same id again would be the last walk-in on the server, not a new one.
 */
function FreshWalkIn() {
  const [visit, setVisit] = useState(0);
  useFocusEffect(
    useCallback(() => {
      setVisit((n) => n + 1);
    }, [])
  );
  return <NewWalkInScreen key={visit} />;
}

export default garageScreen(FreshWalkIn);

const useStyles = createStyles(() => ({
  flex: { flex: 1, minWidth: 0 },
  group: { gap: 8 },
  pair: { flexDirection: 'row', gap: 8 },
  price: { width: 120 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  match: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10 },
  remind: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  planPaid: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 },
  noSignal: {
    height: 26,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  amberDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#F5A524' },
  footer: { gap: 8 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  save: { paddingHorizontal: 28 },
}));

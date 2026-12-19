import type { BookCustomerRow } from '@repo/core/api/garage-book';
import { useBookCustomers } from '@repo/core/api/hooks/use-garage-book';
import { carName, plateText, type BookFilter } from '@repo/core/garage-book';
import { useDebounced } from '@repo/core/hooks/use-debounced';
import { msg, useT, useTn } from '@repo/core/i18n';
import { useState } from 'react';
import { View } from 'react-native';

import { Edge } from '@repo/native-ui/finish';
import { IconBell, IconSearch } from '@repo/native-ui/icons';
import { LoadError, SkeletonList } from '@repo/native-ui/primitives';
import { Tap } from '@repo/native-ui/motion';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';

import { garageScreen } from '@/components/app-shell';
import { DeleteCustomerSheet } from '@/components/book/delete-customer';
import { SwipeRow } from '@/components/book/swipe-row';
import { useIsVendorAdmin } from '@/lib/auth';
import { canDeleteCustomer } from '@/lib/customer-delete';
import { customerRowTag, lastVisitLine } from '@/lib/customer-line';
import { tick } from '@/lib/haptics';
import { BookScreen } from '@/components/book/book-screen';
import { FILTERS } from '@/components/book/day-list';
import { AddButton, BookInput, Disc, Empty, Footnote, go, IconWell, Plate, RaisedButton, Seg, Tag } from '@/components/book/parts';

/**
 * Customers (B2; the web's app/book/customers/page.tsx): "+ Add" a customer, search, filters.
 * Detlio customers never show a phone. The owner deletes one of the garage's own customers
 * by swiping the row left (or a long press), then confirming (P-11).
 */
function CustomersScreen() {
  const t = useT();
  const tn = useTn();
  const styles = useStyles();
  const colors = useColors();
  const [filter, setFilter] = useState<BookFilter>('all');
  const [q, setQ] = useState('');
  const search = useDebounced(q.trim(), 250);
  const list = useBookCustomers({ filter, q: search });
  const data = list.data;
  const isOwner = useIsVendorAdmin();
  const [openId, setOpenId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null);
  return (
    <BookScreen>
      <View style={styles.titleRow}>
        <View style={styles.title}>
          <T accessibilityRole="header" variant="title">
            {t('Customers')}
          </T>
          {data ? (
            <T num size={16} weight={600} color={colors.textSecondary}>
              {String(data.counts.all)}
            </T>
          ) : null}
        </View>
        {/* Adds a customer with no job yet (owner, 25 Nov 2026). Says "Add" so it is never
            taken for the bar's +, which adds a walk-in job. */}
        <AddButton label={t('Add')} accessibilityLabel={t('Add a customer')} onPress={() => go('/book/customers/new')} />
      </View>
      <BookInput
        value={q}
        onChangeText={setQ}
        placeholder={t('Name, phone or car number')}
        accessibilityLabel={t('Search customers')}
        leading={<IconSearch size={20} color="#8E8E98" />}
      />
      <Seg<BookFilter> label={msg('Show customers')} value={filter} options={FILTERS(data?.counts)} onChange={setFilter} />
      {data && data.dueCount > 0 ? (
        <Edge radius={22} innerStyle={styles.due}>
          <IconWell>
            <IconBell size={19} color="#F5A524" />
          </IconWell>
          <View style={styles.flex}>
            <T variant="t3" weight={600}>{tn(data.dueCount, '{count} customer is due', '{count} customers are due')}</T>
            <T size={12} color={colors.textSecondary}>
              {t('Remind them from your own WhatsApp')}
            </T>
          </View>
          <RaisedButton label={t('Remind')} height={40} radius={12} onPress={() => go('/book/reminders')} />
        </Edge>
      ) : null}
      {data ? (
        data.customers.length === 0 ? (
          <Empty>
            {search
              ? t('No one matches that.')
              : filter === 'detlio'
                ? t('No Detlio customers yet.')
                : t('No customers yet. Tap Add, or add a walk-in with +, and they’re here.')}
          </Empty>
        ) : (
          <View>
            {data.customers.map((row) => (
              <CustomerRow
                key={row.id}
                row={row}
                open={openId === row.id}
                onOpenChange={(open) => setOpenId((current) => (open ? row.id : current === row.id ? null : current))}
                onDelete={canDeleteCustomer(row, isOwner) ? () => setDeleting({ id: row.id, name: row.name }) : undefined}
              />
            ))}
          </View>
        )
      ) : list.isError ? (
        <LoadError what={t('your customers')} onRetry={() => void list.refetch()} />
      ) : (
        <SkeletonList count={5} height={64} />
      )}
      <Footnote>
        {t(
          'Customers you bring in are yours, and Detlio never shows them to other garages. Detlio customers show without a phone number; tap Remind and Detlio sends it in the Detlio app.'
        )}
      </Footnote>
      {isOwner && data && data.counts.own > 0 ? <Footnote>{t('Swipe left on your own customers to delete. You’ll be asked to confirm.')}</Footnote> : null}
      <DeleteCustomerSheet target={deleting} onClose={() => setDeleting(null)} />
    </BookScreen>
  );
}

function CustomerRow({
  row,
  open,
  onOpenChange,
  onDelete,
}: {
  row: BookCustomerRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete?: () => void;
}) {
  const t = useT();
  const styles = useStyles();
  const colors = useColors();
  // Only words the tile doesn't already show (no "Via Detlio" beside the DETLIO tag).
  const tag = customerRowTag(row);
  const car = row.cars[0];
  const plate = plateText(car?.plate);
  // When they last came, always (P-11), on India's day and clock.
  const visit = lastVisitLine(row.lastVisitAt);
  const sub = row.cars.length > 1 ? t('{count} cars', { count: row.cars.length }) : car ? car.model || carName(car) : '';
  return (
    <SwipeRow open={open} onOpenChange={onOpenChange} onDelete={onDelete}>
      {({ closeOrPress }) => (
        <Tap
          feel="row"
          accessibilityRole="link"
          accessibilityHint={onDelete ? t('Swipe left or hold to delete') : undefined}
          onPress={() => closeOrPress(() => go(`/book/customers/${encodeURIComponent(row.id)}`))}
          onLongPress={
            onDelete
              ? () => {
                  tick();
                  onDelete();
                }
              : undefined
          }
          style={styles.row}
        >
          <Disc name={row.name} />
          <View style={styles.rowText}>
            <View style={styles.rowName}>
              <T variant="t3" weight={600} numberOfLines={1} style={styles.shrink}>
                {row.name}
              </T>
              {row.viaDetlio ? <Tag detlio /> : null}
            </View>
            <View style={styles.rowSub}>
              {plate ? <Plate plate={plate} /> : null}
              <T variant="t4" weight={400} color={colors.textSecondary} numberOfLines={1} style={styles.shrink}>
                {sub}
              </T>
            </View>
            {visit ? (
              <T num size={12} lh={16} color={colors.textMuted} numberOfLines={1}>
                {visit}
              </T>
            ) : null}
          </View>
          {tag ? (
            <T size={12} weight={600} align="right" color={tag.tone === 'due' ? '#F5A524' : tag.tone === 'owed' ? '#FF8A95' : colors.textMuted} style={styles.tag}>
              {tag.text}
            </T>
          ) : null}
        </Tap>
      )}
    </SwipeRow>
  );
}

export default garageScreen(CustomersScreen);

const useStyles = createStyles(() => ({
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { flexDirection: 'row', alignItems: 'baseline', gap: 8, flexShrink: 1 },
  due: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#1D1D23' },
  rowText: { flex: 1, minWidth: 0, gap: 4 },
  rowName: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowSub: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tag: { maxWidth: 84 },
}));

import { LabelIcon } from '@/components/label-icon';
import { useEnquiries } from '@repo/core/api/hooks/use-enquiries';
import { CHANNELS_KEY, useEnquiryChannels } from '@repo/core/api/hooks/use-enquiry-channels';
import { ENQUIRY_TABS, SOURCE_CHIP_LABELS, SOURCE_GROUPS, TAB_LABELS, type EnquiryTab, type SourceGroup } from '@repo/core/enquiries';
import { useDebounced } from '@repo/core/hooks/use-debounced';
import { msg, useT, useTn } from '@repo/core/i18n';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';

import { Edge, Raised } from '@repo/native-ui/finish';
import { IconChartBar, IconDots, IconSearch } from '@repo/native-ui/icons';
import { Tap } from '@repo/native-ui/motion';
import { LoadError, SkeletonList } from '@repo/native-ui/primitives';
import { ScSheet } from '@repo/native-ui/sheet';
import { T } from '@repo/native-ui/text';
import { createStyles } from '@repo/native-ui/theme';

import { garageScreen } from '@/components/app-shell';
import { AddButton, BookInput, Footnote, go, RaisedButton, Seg } from '@/components/book/parts';
import { ScreenHeader } from '@/components/nav/screen-header';
import { ReconnectBanner } from '@/components/enquiries/channels';
import { IconFileImport, IconMessageBolt, IconPlugConnected } from '@/components/enquiries/icons';
import { EnquiryCard, EnquiryScreen, SOURCE_ICONS } from '@/components/enquiries/parts';
import { useIsVendorAdmin } from '@/lib/auth';
import { tabFromParam } from '@/lib/enquiries-view';
import { useRefreshOnFocus } from '@/lib/use-refresh-on-focus';

const EMPTY: Record<EnquiryTab, string> = {
  new: msg('No new enquiries.'),
  follow_up: msg('Nothing to follow up.'),
  booked: msg('None booked yet.'),
  all: msg('No enquiries yet.'),
};

/**
 * Enquiries (E2; the web's app/book/enquiries/page.tsx): every enquiry in one list. New /
 * Follow up / Booked / All with their counts, chips for where they came from (only the ones
 * there are), a search by name, phone or car, and Add. The menu has Connect accounts, Automatic
 * replies and Bring in a list (the owner's), and Stats. A banner says when Instagram or WhatsApp
 * needs connecting again. The tab can come from the route (`?tab=all`).
 */
function InboxScreen() {
  const t = useT();
  const tn = useTn();
  const styles = useStyles();
  const isOwner = useIsVendorAdmin();
  const params = useLocalSearchParams<{ tab?: string }>();
  const tab = tabFromParam(params.tab);
  const [source, setSource] = useState<SourceGroup | undefined>(undefined);
  const [typed, setTyped] = useState('');
  const q = useDebounced(typed.trim(), 300);
  const [menu, setMenu] = useState(false);
  const [now, setNow] = useState(() => new Date());

  // The times on the cards move on each minute.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  // Another tab (a link to ?tab=all) shows every source again, as a tap on a tab does.
  useEffect(() => setSource(undefined), [tab]);

  const list = useEnquiries({ tab, source, q: q || undefined });
  const channels = useEnquiryChannels();
  useRefreshOnFocus(CHANNELS_KEY);
  const connected = channels.data?.instagram.status === 'connected' || channels.data?.whatsapp.status === 'connected';
  const first = list.data?.pages[0];
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const counts = first?.counts;
  const chips = SOURCE_GROUPS.filter((group) => group === source || (first?.bySource[group] ?? 0) > 0);

  const setTab = (next: EnquiryTab) => {
    setSource(undefined);
    router.setParams({ tab: next === 'new' ? undefined : next });
  };
  const open = (path: string) => {
    setMenu(false);
    go(path);
  };

  return (
    <EnquiryScreen>
      <ScreenHeader
        title={t('Enquiries')}
        parent="/home"
        sub={
          counts
            ? [tn(counts.new, '{count} new', '{count} new'), first && first.dueToday > 0 ? tn(first.dueToday, '{count} to follow up today', '{count} to follow up today') : null]
                .filter(Boolean)
                .join(' · ')
            : undefined
        }
        right={
          <View style={styles.actions}>
            <AddButton label={t('Add')} accessibilityLabel={t('Add an enquiry')} onPress={() => go('/book/enquiries/new')} />
            <Tap feel="card" accessibilityRole="button" accessibilityLabel={t('More')} onPress={() => setMenu(true)} hitSlop={2}>
              <Raised radius={12} style={styles.square}>
                <IconDots size={20} />
              </Raised>
            </Tap>
          </View>
        }
      />

      <ReconnectBanner channels={channels.data} />

      <Seg<EnquiryTab>
        compact
        label={msg('Show enquiries')}
        value={tab}
        options={ENQUIRY_TABS.map((value) => ({
          value,
          label: TAB_LABELS[value],
          count: !counts || value === 'all' ? undefined : value === 'new' ? counts.new : value === 'follow_up' ? counts.followUp : counts.booked,
        }))}
        onChange={setTab}
      />

      <BookInput
        value={typed}
        onChangeText={setTyped}
        placeholder={t('Name, phone or car')}
        accessibilityLabel={t('Search enquiries')}
        autoCorrect={false}
        returnKeyType="search"
        leading={<IconSearch size={18} color="#8A8A94" />}
      />

      {chips.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel={t('Where they came from')} style={styles.chipsScroll} contentContainerStyle={styles.chips}>
          <SourceChip on={source === undefined} onPress={() => setSource(undefined)} label={t('All')} />
          {chips.map((group) => {
            const Glyph = SOURCE_ICONS[group];
            return (
              <SourceChip
                key={group}
                on={source === group}
                onPress={() => setSource(source === group ? undefined : group)}
                label={t(SOURCE_CHIP_LABELS[group])}
                icon={(color) => <Glyph size={15} stroke={1.8} color={color} />}
              />
            );
          })}
        </ScrollView>
      ) : null}

      {list.isError && !list.data ? (
        <LoadError what={t('your enquiries')} onRetry={() => void list.refetch()} />
      ) : !list.data ? (
        <SkeletonList count={3} height={112} />
      ) : items.length === 0 ? (
        <Edge radius={22} innerStyle={styles.empty}>
          <T variant="t3" weight={600} align="center">
            {q ? t('No enquiry matches that.') : t(EMPTY[tab])}
          </T>
          {!q ? (
            <T size={12.5} color="#A8A8B2" align="center">
              {t('Add one when someone calls or walks in, so nobody is forgotten.')}
            </T>
          ) : null}
        </Edge>
      ) : (
        <View style={styles.list}>
          {items.map((enquiry) => (
            <EnquiryCard key={enquiry.id} enquiry={enquiry} now={now} />
          ))}
          {list.hasNextPage ? (
            <RaisedButton label={list.isFetchingNextPage ? t('Loading…') : t('Show more')} disabled={list.isFetchingNextPage} onPress={() => void list.fetchNextPage()} />
          ) : null}
        </View>
      )}

      <Footnote>{connected ? t('New Instagram and WhatsApp messages come here by themselves.') : t('Instagram and WhatsApp messages come here too, once you connect them.')}</Footnote>

      <ScSheet open={menu} onClose={() => setMenu(false)} accessibilityLabel={t('More')} horizontalPadding={16}>
        <View style={styles.sheet}>
          <MenuLink
            icon={<LabelIcon icon={IconPlugConnected} size={20} />}
            title={t('Connect accounts')}
            sub={t('Instagram and WhatsApp Business')}
            onPress={() => open('/book/enquiries/connect')}
          />
          {isOwner ? (
            <MenuLink
              icon={<LabelIcon icon={IconMessageBolt} size={20} />}
              title={t('Automatic replies')}
              sub={t('When you’re closed, price comments, reminders')}
              onPress={() => open('/book/enquiries/automations')}
            />
          ) : null}
          {isOwner ? (
            <MenuLink
              icon={<LabelIcon icon={IconFileImport} size={20} />}
              title={t('Bring in a list')}
              sub={t('Enquiries from Excel or CSV')}
              onPress={() => open('/book/enquiries/import')}
            />
          ) : null}
          <MenuLink icon={<LabelIcon icon={IconChartBar} size={20} />} title={t('Stats')} sub={t('What enquiries brought in')} onPress={() => open('/book/enquiries/stats')} />
        </View>
      </ScSheet>
    </EnquiryScreen>
  );
}

/** A where-from chip: white when chosen, raised when not (the web's Chip). */
function SourceChip({ on, onPress, label, icon }: { on: boolean; onPress: () => void; label: string; icon?: (color: string) => ReactNode }) {
  const styles = useStyles();
  const ink = on ? '#0A0A0B' : '#C8C8D0';
  const body = (
    <>
      {icon ? icon(ink) : null}
      <T size={13} weight={on ? 600 : 500} color={ink} numberOfLines={1}>
        {label}
      </T>
    </>
  );
  return (
    <Tap feel="card" accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={label} onPress={onPress} style={styles.chipTarget}>
      {on ? (
        <View style={[styles.chip, styles.chipOn]}>{body}</View>
      ) : (
        <Raised radius={999} style={styles.chipRaised} innerStyle={styles.chip}>
          {body}
        </Raised>
      )}
    </Tap>
  );
}

function MenuLink({ icon, title, sub, onPress }: { icon: ReactNode; title: string; sub: string; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Tap feel="card" accessibilityRole="link" accessibilityLabel={title} onPress={onPress}>
      <Raised radius={18} innerStyle={styles.menuLink}>
        {icon}
        <View style={styles.flex}>
          <T variant="t3" weight={600}>
            {title}
          </T>
          <T size={12} color="#A8A8B2">
            {sub}
          </T>
        </View>
      </Raised>
    </Tap>
  );
}

export default garageScreen(InboxScreen);

const useStyles = createStyles(() => ({
  flex: { flex: 1, minWidth: 0 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  square: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  // flexGrow 0: a ScrollView grows by default, and this one took the spare height above the list.
  chipsScroll: { marginHorizontal: -16, flexGrow: 0 },
  chips: { gap: 8, paddingHorizontal: 16 },
  chipTarget: { minHeight: 44, justifyContent: 'center' },
  chipRaised: { height: 34 },
  chip: { height: 34, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderRadius: 999 },
  chipOn: { backgroundColor: '#F5F5F6' },
  empty: { gap: 4, paddingHorizontal: 16, paddingVertical: 20 },
  list: { gap: 8 },
  sheet: { gap: 8, paddingBottom: 8 },
  menuLink: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
}));

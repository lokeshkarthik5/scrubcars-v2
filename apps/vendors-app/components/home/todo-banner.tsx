import { useVendorReadiness, READINESS_KEY } from '@repo/core/api/hooks/use-vendor-readiness';
import type { GarageTodo } from '@repo/core/garage-readiness';
import { useT } from '@repo/core/i18n';
import { useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';

import { IconAlertTriangle, IconChevronRight, IconX } from '@repo/native-ui/icons';
import { Tap } from '@repo/native-ui/motion';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';

import { devicePrefs } from '@/lib/device-prefs';
import { go } from '@/lib/nav';
import { hiddenTodos, homeTodo, todoHiddenKey } from '@/lib/setup-nudge';
import { useRefreshOnFocus } from '@/lib/use-refresh-on-focus';

/**
 * The owner's setup checklist for Home (P-08): the counts for the Finish your garage card,
 * and the one to-do banner's item (lib/setup-nudge.ts). Staff never load it (a 403), and
 * Home is read again each time it is opened, so a step done in Settings drops off.
 */
export function useHomeSetup({
  isOwner,
  vendorId,
  agreementShowing,
  locationNotice,
}: {
  isOwner: boolean;
  vendorId: string | undefined;
  agreementShowing: boolean;
  locationNotice: boolean;
}) {
  const readiness = useVendorReadiness(isOwner && Boolean(vendorId));
  useRefreshOnFocus(READINESS_KEY);
  // Bumped by ✕, so the hidden items are read from the phone again.
  const [hiddenAt, setHiddenAt] = useState(0);
  const data = isOwner ? readiness.data : undefined;
  const hidden = useMemo(
    () => (vendorId ? hiddenTodos((key) => devicePrefs.getItem(key), vendorId, Date.now()) : new Set<string>()),
    [vendorId, hiddenAt]
  );
  const todo = homeTodo({ readiness: data, hidden, agreementShowing, locationNotice });
  const hide = useCallback(
    (key: string) => {
      if (!vendorId) return;
      devicePrefs.setItem(todoHiddenKey(vendorId, key), String(Date.now()));
      setHiddenAt(Date.now());
    },
    [vendorId]
  );
  return { readiness: data, todo, hide };
}

/**
 * Home's one to-do banner (Partner 1.0.1), the agreement notice's look: an amber box, the
 * warning sign, the step in the checklist's words, why in one line, and a chevron. Tapping
 * it opens the screen that does it; ✕ hides this step for 7 days on this phone.
 */
export function TodoBanner({ todo, onHide }: { todo: GarageTodo; onHide: (key: string) => void }) {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const title = t(todo.label);
  const reason = t(todo.reason);
  return (
    <View style={styles.wrap}>
      <Tap feel="row" accessibilityRole="link" accessibilityLabel={`${title}. ${reason}`} onPress={() => go(todo.route)} style={styles.box}>
        <View style={styles.icon}>
          <IconAlertTriangle size={18} color={colors.warning} />
        </View>
        <View style={styles.flex}>
          <T size={13} weight={500}>
            {title}
          </T>
          <T size={12} color={colors.textSecondary} style={styles.body}>
            {reason}
          </T>
        </View>
        <IconChevronRight size={18} color={colors.textMuted} />
      </Tap>
      {/* Beside the box's tap, not inside it, so a screen reader reaches it too. */}
      <Tap
        feel="icon"
        accessibilityRole="button"
        accessibilityLabel={t('Hide for 7 days')}
        hitSlop={4}
        onPress={() => onHide(todo.key)}
        style={styles.close}
      >
        <IconX size={16} color={colors.textMuted} />
      </Tap>
    </View>
  );
}

const CLOSE = 40;

const useStyles = createStyles((c) => ({
  wrap: { position: 'relative' },
  // Notice's warning box (packages/native-ui primitives), with room on the right for ✕.
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.warningFill,
    backgroundColor: c.warningMuted,
    paddingLeft: 14,
    paddingRight: CLOSE + 2,
    paddingVertical: 12,
  },
  icon: { marginTop: 1, alignSelf: 'flex-start' },
  flex: { flex: 1, minWidth: 0 },
  body: { marginTop: 2 },
  close: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 2,
    width: CLOSE,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));

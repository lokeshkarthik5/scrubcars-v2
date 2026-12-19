import type { ReactNode } from 'react';
import { View } from 'react-native';

import { openLink } from '@/lib/open-link';
import { createStyles, useColors } from '@repo/native-ui/theme';

import { IconBrandWhatsapp, IconChevronRight, IconPhone } from '@repo/native-ui/icons';
import { Tap } from '@repo/native-ui/motion';
import { ScCard } from '@repo/native-ui/primitives';
import { T } from '@repo/native-ui/text';
import { useT } from '@repo/core/i18n';

/** SectionHeader. */
export function SectionHeader({ title }: { title: string }) {
  return (
    <T accessibilityRole="header" size={15} weight={600}>
      {title}
    </T>
  );
}

/** ContactButtons: Call and WhatsApp, side by side; either half left out with no number. */
export function ContactButtons({
  callHref,
  whatsAppHref,
  who,
}: {
  callHref: string | null;
  whatsAppHref: string | null;
  who: string;
}) {
  const t = useT();
  const styles = useStyles();
  if (!callHref && !whatsAppHref) return null;
  return (
    <View style={styles.contact}>
      {callHref ? (
        <Tap
          feel="card"
          accessibilityRole="link"
          accessibilityLabel={t('Call {who}', { who })}
          onPress={() => openLink(callHref)}
          style={styles.contactLink}
        >
          <IconPhone size={16} />
          <T size={13} weight={500}>
            {t('Call')}
          </T>
        </Tap>
      ) : null}
      {whatsAppHref ? (
        <Tap
          feel="card"
          accessibilityRole="link"
          accessibilityLabel={t('WhatsApp {who}', { who })}
          onPress={() => openLink(whatsAppHref)}
          style={styles.contactLink}
        >
          <IconBrandWhatsapp size={16} color="#25D366" />
          <T size={13} weight={500}>
            WhatsApp
          </T>
        </Tap>
      ) : null}
    </View>
  );
}

/** Settings' LinkRow: the hub rows' icon box (give it a 16 pt icon), a title, a line under it and a chevron. */
export function LinkRow({
  icon,
  title,
  description,
  onPress,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  onPress: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Tap feel="card" accessibilityRole="button" accessibilityLabel={title} onPress={onPress}>
      <ScCard style={styles.linkRow}>
        <View style={styles.linkIcon}>{icon}</View>
        <View style={styles.flex}>
          <T size={13} weight={600}>
            {title}
          </T>
          <T size={11} color={colors.textSecondary}>
            {description}
          </T>
        </View>
        <IconChevronRight size={18} color={colors.textMuted} />
      </ScCard>
    </Tap>
  );
}

/** ScSwitch. Amber when on with the warning tone: a state to notice, not an action. */
export function ScSwitch({
  checked,
  onChange,
  label,
  disabled,
  tone = 'default',
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
  tone?: 'default' | 'warning';
}) {
  const colors = useColors();
  const styles = useStyles();
  const warning = tone === 'warning';
  return (
    <Tap
      feel="row"
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      style={({ pressed }) => [
        styles.switch,
        disabled && styles.switchOff,
      ]}
    >
      <View
        style={[
          styles.track,
          checked ? { backgroundColor: warning ? colors.warning : colors.chosenBg } : styles.trackOff,
        ]}
      >
        <View
          style={[
            styles.knob,
            checked
              ? { left: 22, backgroundColor: warning ? colors.textPrimary : colors.chosenText }
              : { left: 2, backgroundColor: colors.textSecondary },
          ]}
        />
      </View>
    </Tap>
  );
}

const useStyles = createStyles((colors) => ({
  flex: { flex: 1, minWidth: 0 },
  contact: { flexDirection: 'row', gap: 8 },
  contactLink: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
  },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  // One icon box across Settings (1.0.1 P-04): the hub rows' 32 pt square.
  linkIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: colors.disc,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switch: { width: 56, height: 44, alignItems: 'center', justifyContent: 'center' },
  switchOff: { opacity: 0.5 },
  track: { width: 44, height: 24, borderRadius: 999 },
  trackOff: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceElevated },
  knob: { position: 'absolute', top: 2, width: 20, height: 20, borderRadius: 10 },
}));

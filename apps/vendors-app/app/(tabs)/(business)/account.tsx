import { type Href, router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { AccountActions } from '@/components/account-actions';
import { AppearanceCard } from '@/components/appearance-card';
import { AppLockCard } from '@/components/app-lock-card';
import { AppShell, garageScreen } from '@/components/app-shell';
import { LanguageRow } from '@/components/language-row';
import { Label, ScButton } from '@repo/native-ui/button';
import { IconLogout } from '@repo/native-ui/icons';
import { ScCard } from '@repo/native-ui/primitives';
import { SectionHeader } from '@/components/rows';
import { ScreenHeader } from '@/components/nav/screen-header';
import { SupportCard } from '@/components/support-card';
import { T } from '@repo/native-ui/text';
import { APP_VERSION } from '@/lib/app-config';
import { useAuth } from '@/lib/auth';
import { createStyles, useColors } from '@repo/native-ui/theme';
import { useT } from '@repo/core/i18n';

/** apps/vendors/app/account/page.tsx: who is signed in, and the ways out, for every seat. */
function AccountScreen() {
  const t = useT();
  const colors = useColors();
  const styles = useStyles();
  const user = useAuth((s) => s.user);
  const vendor = useAuth((s) => s.vendor);
  const vendorCount = useAuth((s) => s.vendors.length);
  const signOut = useAuth((s) => s.signOut);
  const [busy, setBusy] = useState(false);

  return (
    <AppShell
      showBrand
      brandRight={
        vendorCount > 1 ? undefined : (
          <T size={14} weight={500} color={colors.textSecondary} numberOfLines={1}>
            {vendor?.businessName}
          </T>
        )
      }
    >
      <ScreenHeader title={t('Your account')} />
      {user ? (
        <ScCard style={styles.card}>
          <T size={15} weight={600}>
            {user.name}
          </T>
          <T num size={13} color={colors.textSecondary}>{`+91 ${user.phone}`}</T>
        </ScCard>
      ) : null}

      <AppearanceCard />
      <AppLockCard />
      {/* English or தமிழ் (Tamil): every seat's, as on the web. */}
      <LanguageRow />

      <AccountActions />

      <View style={styles.section}>
        <SectionHeader title={t('Support')} />
        <SupportCard />
      </View>

      <ScButton
        variant="outline"
        disabled={busy}
        onPress={() => {
          setBusy(true);
          void signOut().finally(() => setBusy(false));
        }}
      >
        <IconLogout size={18} />
        <Label>{t('Log out')}</Label>
      </ScButton>

      <T num size={12} color={colors.textMuted} align="center" style={styles.version}>
        {`Detlio for Garages ${APP_VERSION}`}
      </T>
    </AppShell>
  );
}

export default garageScreen(AccountScreen);

const useStyles = createStyles(() => ({
  card: { gap: 2 },
  section: { gap: 12 },
  version: { marginBottom: 8 },
}));

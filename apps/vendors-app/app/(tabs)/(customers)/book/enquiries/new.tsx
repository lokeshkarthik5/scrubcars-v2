import type { NewEnquiry } from '@repo/core/api/enquiries';
import { useAddEnquiry, useEnquiryPeople } from '@repo/core/api/hooks/use-enquiries';
import {
  ENQUIRY_LIMITS,
  MANUAL_SOURCE_PICKS,
  SOURCE_LABELS,
  enquiryPrefill,
  followUpAt,
  newEnquiryClientId,
  phoneLooksRight,
  prefillPhone,
  type ManualSource,
} from '@repo/core/enquiries';
import { istDateKey } from '@repo/core/garage-book';
import { msg, useT } from '@repo/core/i18n';
import * as Contacts from 'expo-contacts/legacy';
import { type Href, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform, TextInput, View } from 'react-native';

import { Recessed, RedButton } from '@repo/native-ui/finish';
import { IconUser } from '@repo/native-ui/icons';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';
import { toast } from '@repo/native-ui/toast';

import { garageScreen } from '@/components/app-shell';
import { BookInput, FieldLabel, PickTile, RaisedButton, Seg } from '@/components/book/parts';
import { ScreenHeader } from '@/components/nav/screen-header';
import { BarRow, EnquiryScreen, lastFollowUpDay, PeopleSheet, PickerCard, usePersonName } from '@/components/enquiries/parts';
import { DateField } from '@/components/form-controls';
import { contactPhone } from '@/lib/enquiries-view';
import { errorText } from '@/lib/error-text';

type Later = 'none' | 'evening' | 'tomorrow' | 'pick';

const LATER: ReadonlyArray<{ value: Later; label: string }> = [
  { value: 'none', label: msg('Not now') },
  { value: 'evening', label: msg('This evening') },
  { value: 'tomorrow', label: msg('Tomorrow') },
  { value: 'pick', label: msg('Pick a day') },
];

type Params = { name?: string; phone?: string; note?: string; source?: string };

/**
 * Add an enquiry (E5; the web's app/book/enquiries/new/page.tsx): a call, a walk-in, a WhatsApp
 * chat on the garage's phone, a referral, anything else, or one shared from another app. Opens
 * with what the route carries (`name`, `phone`, `note`, `source`), so part B's "Share to Detlio"
 * lands here filled in: the garage checks it and saves. Saving twice (a double tap, a resend)
 * adds it once: its clientId. The phone adds "Pick from my contacts".
 */
function NewEnquiryScreen({ params }: { params: Params }) {
  const t = useT();
  const styles = useStyles();
  const colors = useColors();
  const [prefill] = useState(() => enquiryPrefill(params));
  const [clientId] = useState(() => newEnquiryClientId('enq'));
  const [source, setSource] = useState<ManualSource>(prefill.source);
  const [name, setName] = useState(prefill.name);
  const [phone, setPhone] = useState(prefill.phone);
  const [car, setCar] = useState('');
  const [service, setService] = useState('');
  const [wanted, setWanted] = useState('');
  const [note, setNote] = useState(prefill.note);
  const [later, setLater] = useState<Later>('none');
  const [day, setDay] = useState('');
  const [assignee, setAssignee] = useState<string | null | undefined>(undefined);
  const [picking, setPicking] = useState(false);
  const people = useEnquiryPeople();
  const add = useAddEnquiry();

  // Who follows up starts as you, once the team is known.
  const you = people.data?.people.find((person) => person.you)?.ref ?? null;
  const chosen = assignee === undefined ? you : assignee;
  const chosenName = usePersonName(chosen);

  const phoneOk = phoneLooksRight(phone);
  const at = later === 'none' ? null : followUpAt(later, new Date(), later === 'pick' ? day : null);
  const ready = (name.trim().length > 0 || prefillPhone(phone).length > 0) && phoneOk && (later !== 'pick' || at !== null);

  // The picker hands back the one contact chosen; nothing else is read. Android asks first: its
  // picker reads the contact through the address book, iOS hands it over without asking.
  const fromContacts = async () => {
    try {
      if (Platform.OS === 'android') {
        const asked = await Contacts.requestPermissionsAsync();
        if (!asked.granted) {
          toast.error(t('Allow Detlio to read your contacts in your phone’s Settings, then try again.'));
          return;
        }
      }
      const contact = await Contacts.presentContactPickerAsync();
      if (!contact) return;
      const picked = (contact.name ?? '').replace(/\s+/g, ' ').trim().slice(0, ENQUIRY_LIMITS.nameMax);
      const digits = contactPhone(contact.phoneNumbers);
      if (picked) setName(picked);
      if (digits) setPhone(digits);
      if (!picked && !digits) toast.info(t('That contact has no name or phone.'));
    } catch {
      toast.error(t('Couldn’t open your contacts. Type the name and phone instead.'));
    }
  };

  const save = () => {
    const digits = prefillPhone(phone);
    const input: NewEnquiry = {
      clientId,
      source,
      ...(name.trim() ? { name: name.trim() } : {}),
      ...(digits ? { phone: digits } : {}),
      ...(car.trim() ? { car: car.trim() } : {}),
      ...(service.trim() ? { service: service.trim() } : {}),
      ...(wanted.trim() ? { wanted: wanted.trim() } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      followUpAt: at,
      assignee: chosen,
    };
    add.mutate(input, {
      onSuccess: (answer) => {
        toast.success(t('Enquiry added'));
        router.replace(`/book/enquiries/${answer.enquiry.id}` as Href);
      },
      onError: (error) => toast.error(errorText(error, t("Couldn't save the enquiry. Try again."))),
    });
  };

  return (
    <EnquiryScreen
      gap={18}
      hasNav={false}
      footer={
        <BarRow>
          <T size={12} lh={16} color="#A8A8B2" style={styles.flex}>
            {prefillPhone(phone)
              ? t('Shows in Enquiries as {source}, with Call and WhatsApp buttons.', { source: t(SOURCE_LABELS[source]) })
              : t('Shows in Enquiries as {source}.', { source: t(SOURCE_LABELS[source]) })}
          </T>
          <RedButton onPress={save} disabled={!ready || add.isPending} height={52} radius={18} style={styles.save}>
            {add.isPending ? t('Saving…') : t('Save')}
          </RedButton>
        </BarRow>
      }
    >
      <ScreenHeader title={t('Add an enquiry')} close parent="/book/enquiries" />

      <View accessibilityLabel={t('Where it came from')} style={styles.grid}>
        {MANUAL_SOURCE_PICKS.map((pick) => (
          <PickTile key={pick.value} title={t(pick.title)} sub={t(pick.sub)} on={source === pick.value} onPress={() => setSource(pick.value)} />
        ))}
      </View>

      <RaisedButton label={t('Pick from my contacts')} icon={<IconUser size={17} stroke={1.8} />} height={46} radius={16} onPress={() => void fromContacts()} />

      <View style={styles.group}>
        <FieldLabel>{t('Name')}</FieldLabel>
        <BookInput value={name} onChangeText={setName} maxLength={ENQUIRY_LIMITS.nameMax} placeholder={t('Mr. Rajan')} accessibilityLabel={t('Name')} />
      </View>
      <View style={styles.group}>
        <FieldLabel>{t('Phone')}</FieldLabel>
        <BookInput
          value={phone}
          onChangeText={(text) => setPhone(text.replace(/[^\d +-]/g, '').slice(0, 16))}
          keyboardType="phone-pad"
          autoComplete="off"
          placeholder="98410 22334"
          accessibilityLabel={t('Phone')}
          leading={
            <T variant="t3" color="#8A8A94">
              +91
            </T>
          }
        />
        {!phoneOk ? (
          <T size={12} weight={600} color="#FF8A95">
            {t('A mobile number has 10 digits.')}
          </T>
        ) : null}
      </View>
      <View style={styles.pair}>
        <View style={[styles.group, styles.flex]}>
          <FieldLabel>{t('Car')}</FieldLabel>
          <BookInput value={car} onChangeText={setCar} maxLength={ENQUIRY_LIMITS.carMax} placeholder={t('Innova Crysta')} accessibilityLabel={t('Car')} />
        </View>
        <View style={[styles.group, styles.flex]}>
          <FieldLabel>{t('Service')}</FieldLabel>
          <BookInput value={service} onChangeText={setService} maxLength={ENQUIRY_LIMITS.serviceMax} placeholder={t('Full detailing')} accessibilityLabel={t('Service')} />
        </View>
      </View>
      <View style={styles.group}>
        <FieldLabel>{t('When they want it')}</FieldLabel>
        <BookInput value={wanted} onChangeText={setWanted} maxLength={ENQUIRY_LIMITS.wantedMax} placeholder={t('Sat morning')} accessibilityLabel={t('When they want it')} />
      </View>
      <View style={styles.group}>
        <FieldLabel>{t('Note')}</FieldLabel>
        <Recessed radius={18} innerStyle={styles.noteBox}>
          <TextInput
            accessibilityLabel={t('Note')}
            multiline
            value={note}
            maxLength={ENQUIRY_LIMITS.noteMax}
            onChangeText={setNote}
            placeholder={t('Wants it done before Pongal. Asked about pickup.')}
            placeholderTextColor="#8A8A94"
            style={[styles.noteInput, { color: colors.textPrimary }]}
          />
        </Recessed>
      </View>

      <View style={styles.group}>
        <FieldLabel>{t('Follow up')}</FieldLabel>
        <Seg<Later> label={msg('Follow up')} value={later} options={LATER} onChange={setLater} />
        {later === 'pick' ? <DateField value={day} onChange={setDay} min={istDateKey(new Date())} max={lastFollowUpDay(new Date())} placeholder={t('Pick a day')} /> : null}
      </View>

      <PickerCard
        title={t('Who follows up')}
        sub={chosen ? t('They get the reminder') : t('The whole garage gets the reminder')}
        label={chosenName}
        onPress={() => setPicking(true)}
      />

      {picking ? (
        <PeopleSheet
          title={t('Who follows up')}
          value={chosen}
          seatsOnly
          onPick={(ref) => {
            setAssignee(ref);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </EnquiryScreen>
  );
}

/**
 * A tab screen stays mounted between visits, so each visit gets a fresh form, a new client id
 * and the route's prefill read again: the same id again would be the last enquiry, not a new one.
 */
function FreshEnquiry() {
  const params = useLocalSearchParams<Params>();
  const [visit, setVisit] = useState(0);
  useFocusEffect(
    useCallback(() => {
      setVisit((n) => n + 1);
    }, [])
  );
  return <NewEnquiryScreen key={`${visit}:${params.name ?? ''}:${params.phone ?? ''}:${params.note ?? ''}:${params.source ?? ''}`} params={params} />;
}

export default garageScreen(FreshEnquiry);

const useStyles = createStyles(() => ({
  flex: { flex: 1, minWidth: 0 },
  group: { gap: 8 },
  pair: { flexDirection: 'row', gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  noteBox: { minHeight: 72, paddingHorizontal: 14, paddingVertical: 12 },
  noteInput: { fontSize: 15, minHeight: 48, padding: 0, textAlignVertical: 'top' },
  save: { paddingHorizontal: 28 },
}));

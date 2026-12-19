import { ApiError } from '@repo/core/api/client';
import type { AutomationRuleView, ChannelTemplate, EnquiryAutomations } from '@repo/core/api/enquiry-channels';
import { useEnquiryAutomations, useSaveEnquiryAutomations } from '@repo/core/api/hooks/use-enquiry-channels';
import {
  AUTOMATION_KEYS,
  AUTOMATION_WORDS,
  TEMPLATE_OF,
  VARIABLE_WORDS,
  automationTextProblem,
  insertVariable,
  previewAutomation,
  previewValuesFor,
  publicReplyProblem,
  templateStatusWords,
  type AutomationVariable,
} from '@repo/core/enquiry-channels';
import { useT } from '@repo/core/i18n';
import { useRef, useState } from 'react';
import { TextInput, View } from 'react-native';

import { Edge, Raised, Recessed, RedButton } from '@repo/native-ui/finish';
import { IconPencil, IconSparkles } from '@repo/native-ui/icons';
import { PressScale } from '@repo/native-ui/motion';
import { LoadError, SkeletonList } from '@repo/native-ui/primitives';
import { T } from '@repo/native-ui/text';
import { createStyles, useColors } from '@repo/native-ui/theme';
import { toast } from '@repo/native-ui/toast';

import { garageScreen } from '@/components/app-shell';
import { RaisedButton, Switch } from '@/components/book/parts';
import { ScreenHeader } from '@/components/nav/screen-header';
import { EnquiryScreen } from '@/components/enquiries/parts';
import { useAuth, useIsVendorAdmin } from '@/lib/auth';
import { errorText } from '@/lib/error-text';

const QUIET = '#A8A8B2';
const QUIETER = '#8E8E98';
const BAD = '#FF8A95';
const AMBER = '#F5C46B';

/**
 * Automatic replies (E8; the web's app/book/enquiries/automations/page.tsx): each one on or off,
 * in the garage's own words with {name}-style variables, a preview with made-up values, the
 * WhatsApp templates' state at Meta, and the AI switch. The owner's alone (the server answers 403
 * to a staff seat: staff don't see automations).
 */
function AutomationsScreen() {
  const t = useT();
  const styles = useStyles();
  const isOwner = useIsVendorAdmin();
  const automations = useEnquiryAutomations(isOwner);
  return (
    <EnquiryScreen>
      <ScreenHeader title={t('Automatic replies')} sub={t('Each one is yours to switch on or off')} parent="/book/enquiries" />
      {!isOwner ? (
        <Edge radius={18} innerStyle={styles.ownerOnly}>
          <T variant="t4" weight={400} color={QUIET}>
            {t('Only the garage owner sees and changes automatic replies.')}
          </T>
        </Edge>
      ) : automations.isError && !automations.data ? (
        <LoadError what={t('automatic replies')} onRetry={() => void automations.refetch()} />
      ) : !automations.data ? (
        <SkeletonList count={4} height={96} />
      ) : (
        <Rules data={automations.data} />
      )}
    </EnquiryScreen>
  );
}

function useSaveError() {
  const t = useT();
  // The server's own sentence for a refused text (ENQUIRY_AUTOMATION_TEXT) is English; ours
  // (automationTextProblem) is said before Save is pressed.
  return (error: unknown) => (error instanceof ApiError && error.code === 'ENQUIRY_AUTOMATION_TEXT' ? t(error.message) : errorText(error, t("Couldn't save it. Try again.")));
}

function Rules({ data }: { data: EnquiryAutomations }) {
  const t = useT();
  const styles = useStyles();
  const save = useSaveEnquiryAutomations();
  const saveError = useSaveError();
  const rules = AUTOMATION_KEYS.map((key) => data.rules.find((rule) => rule.key === key)).filter((rule): rule is AutomationRuleView => Boolean(rule));
  return (
    <>
      <Edge radius={20} innerStyle={styles.card} accessibilityLabel={t('AI reading')}>
        <View style={styles.cardHead}>
          <IconSparkles size={18} color={BAD} />
          <View style={styles.flex}>
            <T size={14.5} weight={600}>
              {t('AI reads new messages')}
            </T>
            <T size={12} color={QUIET} style={styles.when}>
              {t('Fills in the car and service, and writes reply drafts you check')}
            </T>
          </View>
          {data.ai.available ? (
            <Switch checked={data.ai.enabled} label={t('AI reads new messages')} onChange={(next) => save.mutate({ ai: next }, { onError: (error) => toast.error(saveError(error)) })} />
          ) : null}
        </View>
        <T size={12} lh={16} color={QUIETER}>
          {data.ai.available ? t('Messages go to our AI provider with names, phone numbers and links taken out. It never sends anything by itself.') : t('AI isn’t switched on for Detlio yet.')}
        </T>
      </Edge>
      <View style={styles.list}>
        {rules.map((rule) => (
          <RuleCard key={rule.key} rule={rule} templates={data.whatsappTemplates} />
        ))}
      </View>
    </>
  );
}

function TemplateLine({ name, templates }: { name: string; templates: ChannelTemplate[] }) {
  const t = useT();
  const found = templates.find((template) => template.name === name);
  if (!found) return null;
  const words = templateStatusWords(found.status);
  return (
    <T size={11.5} weight={500} color={words.tone === 'good' ? '#4ADE80' : words.tone === 'bad' ? BAD : AMBER} testID={`template-${name}`}>
      {t('WhatsApp template: {status}', { status: t(words.text) })}
    </T>
  );
}

function RuleCard({ rule, templates }: { rule: AutomationRuleView; templates: ChannelTemplate[] }) {
  const t = useT();
  const garage = useAuth((s) => s.vendor?.businessName);
  const styles = useStyles();
  const save = useSaveEnquiryAutomations();
  const saveError = useSaveError();
  const words = AUTOMATION_WORDS[rule.key];
  const [editing, setEditing] = useState(false);
  const template = TEMPLATE_OF[rule.key];
  const toggle = (enabled: boolean) => save.mutate({ rules: [{ key: rule.key, enabled }] }, { onError: (error) => toast.error(saveError(error)) });
  return (
    <Edge radius={20} innerStyle={styles.card} accessibilityLabel={t(words.title)} testID={`automation-${rule.key}`}>
      <View style={styles.cardHead}>
        <View style={styles.flex}>
          <T size={14.5} weight={600}>
            {t(words.title)}
          </T>
          <T size={12} color={QUIET} style={styles.when}>
            {t(words.when)}
          </T>
        </View>
        <Switch checked={rule.enabled} label={t(words.title)} onChange={toggle} />
      </View>
      {rule.text !== null ? (
        editing ? (
          <RuleEditor rule={rule} onDone={() => setEditing(false)} />
        ) : (
          <PressScale accessibilityRole="button" accessibilityLabel={t('Change the words of {name}', { name: t(words.title) })} onPress={() => setEditing(true)} style={styles.say}>
            <T size={12.5} lh={17} color="#C8C8D0" style={styles.flex}>
              {previewAutomation(rule.text, previewValuesFor(garage, rule.key))}
            </T>
            <IconPencil size={15} color={QUIETER} />
          </PressScale>
        )
      ) : null}
      {template ? (
        <>
          <T size={11} color={AMBER}>
            {t('Outside the 24 hours it goes as a WhatsApp template: about ₹0.12 each, paid to Meta from your WhatsApp account.')}
          </T>
          <TemplateLine name={template} templates={templates} />
        </>
      ) : null}
    </Edge>
  );
}

/** The rule's words: variable chips, the check as you type, a preview, Save. */
function RuleEditor({ rule, onDone }: { rule: AutomationRuleView; onDone: () => void }) {
  const t = useT();
  const garage = useAuth((s) => s.vendor?.businessName);
  const colors = useColors();
  const styles = useStyles();
  const save = useSaveEnquiryAutomations();
  const saveError = useSaveError();
  const [text, setText] = useState(rule.text ?? '');
  // Where the cursor is, for a chip; the selection is set only right after a chip went in.
  const cursor = useRef<number | null>(null);
  const [placed, setPlaced] = useState<{ start: number; end: number } | undefined>(undefined);
  const isPrice = rule.key === 'price_comment';
  const [publicOn, setPublicOn] = useState(rule.settings.publicReply === true);
  const [publicText, setPublicText] = useState(typeof rule.settings.publicReplyText === 'string' ? rule.settings.publicReplyText : '');
  const [failed, setFailed] = useState<string | null>(null);
  const problem = automationTextProblem(text, rule.variables);
  const publicProblem = isPrice && publicOn ? publicReplyProblem(publicText) : null;

  const chip = (variable: AutomationVariable) => {
    const next = insertVariable(text, variable, cursor.current);
    setText(next.text);
    cursor.current = next.cursor;
    setPlaced({ start: next.cursor, end: next.cursor });
  };

  const submit = () => {
    if (problem || publicProblem) return;
    setFailed(null);
    save.mutate(
      { rules: [{ key: rule.key, enabled: rule.enabled, text: text.trim(), ...(isPrice ? { settings: { publicReply: publicOn, publicReplyText: publicText.trim() } } : {}) }] },
      {
        onSuccess: () => {
          toast.success(t('Saved'));
          onDone();
        },
        onError: (error) => setFailed(saveError(error)),
      }
    );
  };

  return (
    <View style={styles.editor} testID="automation-editor">
      <Recessed radius={18} innerStyle={styles.inputWrap}>
        <TextInput
          accessibilityLabel={t('Message')}
          multiline
          value={text}
          onChangeText={setText}
          selection={placed}
          onSelectionChange={(event) => {
            cursor.current = event.nativeEvent.selection.start;
            if (placed) setPlaced(undefined);
          }}
          style={[styles.input, { color: colors.textPrimary }]}
        />
      </Recessed>
      <View accessibilityLabel={t('Add a detail')} style={styles.chips}>
        {rule.variables.map((variable) => (
          <PressScale key={variable} accessibilityRole="button" accessibilityLabel={t('Add {detail}', { detail: t(VARIABLE_WORDS[variable]) })} onPress={() => chip(variable)}>
            <Raised radius={999} style={styles.chip} innerStyle={styles.chipInner}>
              <T num size={12.5} weight={600} color="#D4D4DA">
                {`{${variable}}`}
              </T>
              <T size={12.5} color={QUIETER}>
                {t(VARIABLE_WORDS[variable])}
              </T>
            </Raised>
          </PressScale>
        ))}
      </View>
      {problem ? (
        <T accessibilityRole="alert" size={12} color={BAD}>
          {t(problem.text, problem.vars)}
        </T>
      ) : (
        <View style={styles.preview}>
          <T variant="over" color={QUIETER}>
            {t('Preview')}
          </T>
          <View style={styles.previewBox} testID="automation-preview">
            <T size={12.5} lh={17} color="#C8C8D0">
              {previewAutomation(text, previewValuesFor(garage, rule.key))}
            </T>
          </View>
        </View>
      )}

      {isPrice ? (
        <View style={styles.publicBlock}>
          <View style={styles.cardHead}>
            <T size={13} color="#D4D4DA" style={styles.flex}>
              {t('Also reply publicly under the comment')}
            </T>
            <Switch checked={publicOn} label={t('Also reply publicly under the comment')} onChange={setPublicOn} />
          </View>
          {publicOn ? (
            <>
              <Recessed radius={18} innerStyle={styles.inputWrap}>
                <TextInput
                  accessibilityLabel={t('Public reply')}
                  multiline
                  value={publicText}
                  onChangeText={setPublicText}
                  placeholder={t('Hi! Sent you our prices in DM')}
                  placeholderTextColor="#8A8A94"
                  style={[styles.publicInput, { color: colors.textPrimary }]}
                />
              </Recessed>
              {publicProblem ? (
                <T accessibilityRole="alert" size={12} color={BAD}>
                  {t(publicProblem.text, publicProblem.vars)}
                </T>
              ) : null}
            </>
          ) : null}
        </View>
      ) : null}

      {failed ? (
        <T accessibilityRole="alert" size={12} color={BAD}>
          {failed}
        </T>
      ) : null}
      <View style={styles.actions}>
        {rule.defaultText && text !== rule.defaultText ? (
          <PressScale accessibilityRole="button" accessibilityLabel={t('Use Detlio’s words')} onPress={() => setText(rule.defaultText ?? '')} style={styles.reset}>
            <T size={12.5} weight={600} color={QUIET}>
              {t('Use Detlio’s words')}
            </T>
          </PressScale>
        ) : null}
        <RaisedButton label={t('Cancel')} height={44} radius={12} onPress={onDone} />
        <RedButton height={44} radius={12} disabled={Boolean(problem || publicProblem) || save.isPending} onPress={submit} style={styles.save}>
          {save.isPending ? t('Saving…') : t('Save')}
        </RedButton>
      </View>
    </View>
  );
}

export default garageScreen(AutomationsScreen);

const useStyles = createStyles(() => ({
  flex: { flex: 1, minWidth: 0 },
  ownerOnly: { paddingHorizontal: 16, paddingVertical: 16 },
  list: { gap: 8 },
  card: { gap: 8, paddingHorizontal: 14, paddingVertical: 12 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  when: { marginTop: 2 },
  say: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(255,255,255,0.12)',
    backgroundColor: 'rgba(255,255,255,0.035)',
  },
  editor: { gap: 8 },
  inputWrap: { paddingHorizontal: 12, paddingVertical: 10 },
  input: { minHeight: 96, fontSize: 13.5, lineHeight: 19, padding: 0, textAlignVertical: 'top' },
  publicInput: { minHeight: 64, fontSize: 13.5, padding: 0, textAlignVertical: 'top' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { height: 44 },
  chipInner: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12 },
  preview: { gap: 4 },
  previewBox: { borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.035)', paddingHorizontal: 10, paddingVertical: 8 },
  publicBlock: { gap: 8, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)', paddingTop: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', gap: 8 },
  reset: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4, marginRight: 'auto' },
  save: { paddingHorizontal: 20 },
}));

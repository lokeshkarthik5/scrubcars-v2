'use client'

import { useRef, useState } from 'react'
import { IconPencil, IconSparkles } from '@tabler/icons-react'
import { toast } from 'react-toastify'
import { ApiError } from '@repo/core/api/client'
import type {
  AutomationRuleView,
  ChannelTemplate,
  EnquiryAutomations,
} from '@repo/core/api/enquiry-channels'
import {
  useEnquiryAutomations,
  useSaveEnquiryAutomations,
} from '@repo/core/api/hooks/use-enquiry-channels'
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
} from '@repo/core/enquiry-channels'
import { useIsVendorAdmin } from '@repo/core/hooks/use-vendor-role'
import { useT } from '@repo/core/i18n'
import { useAuthStore } from '@repo/core/stores/auth-store'
import { cn } from '@repo/core/utils'
import { SkeletonList } from '@repo/ui/sc/skeleton'
import {
  BackHeader,
  LoadFailed,
  Switch,
  errorText,
  raised,
  redButton,
} from '@/components/book/parts'
import { EnquiryScreen } from '@/components/enquiries/parts'

/**
 * Automatic replies (E8): each one on or off, in the garage's own words
 * with {name}-style variables, a preview with made-up values, the WhatsApp
 * templates' state at Meta, and the AI switch. The owner's alone (the
 * server answers 403 to a staff seat: staff don't see automations).
 */
export default function AutomationsPage() {
  const t = useT()
  const isOwner = useIsVendorAdmin()
  const automations = useEnquiryAutomations(isOwner)

  return (
    <EnquiryScreen className="gap-4">
      <BackHeader
        title={t('Automatic replies')}
        back="/book/enquiries"
        sub={t('Each one is yours to switch on or off')}
      />
      {!isOwner ? (
        <p className="fx-edge rounded-control px-4 py-4 text-t4 text-[#A8A8B2]">
          {t('Only the garage owner sees and changes automatic replies.')}
        </p>
      ) : automations.isError && !automations.data ? (
        <LoadFailed
          what={t('automatic replies')}
          onRetry={() => void automations.refetch()}
        />
      ) : !automations.data ? (
        <SkeletonList count={4} itemClassName="h-24" />
      ) : (
        <Rules data={automations.data} />
      )}
    </EnquiryScreen>
  )
}

function useSaveError() {
  const t = useT()
  // The server's own sentence for a refused text (ENQUIRY_AUTOMATION_TEXT)
  // is English; ours (automationTextProblem) is said before Save is pressed.
  return (error: unknown) =>
    error instanceof ApiError && error.code === 'ENQUIRY_AUTOMATION_TEXT'
      ? t(error.message)
      : errorText(error, t("Couldn't save it. Try again."))
}

function Rules({ data }: { data: EnquiryAutomations }) {
  const t = useT()
  const save = useSaveEnquiryAutomations()
  const saveError = useSaveError()
  const rules = AUTOMATION_KEYS.map((key) =>
    data.rules.find((rule) => rule.key === key)
  ).filter((rule): rule is AutomationRuleView => Boolean(rule))

  return (
    <>
      <section
        aria-label={t('AI reading')}
        className="fx-edge flex flex-col gap-2 rounded-[20px] px-3.5 py-3"
      >
        <div className="flex items-center gap-3">
          <IconSparkles
            size={18}
            className="shrink-0 text-[#FF8A95]"
            aria-hidden
          />
          <span className="min-w-0 flex-1">
            <span className="block text-[14.5px] font-semibold text-text-primary">
              {t('AI reads new messages')}
            </span>
            <span className="mt-0.5 block text-[12px] text-[#A8A8B2]">
              {t(
                'Fills in the car and service, and writes reply drafts you check'
              )}
            </span>
          </span>
          {data.ai.available && (
            <Switch
              checked={data.ai.enabled}
              label={t('AI reads new messages')}
              onChange={(next) =>
                save.mutate(
                  { ai: next },
                  { onError: (error) => toast.error(saveError(error)) }
                )
              }
            />
          )}
        </div>
        <p className="text-[12px] leading-4 text-[#8E8E98]">
          {data.ai.available
            ? t(
                'Messages go to our AI provider with names, phone numbers and links taken out. It never sends anything by itself.'
              )
            : t('AI isn’t switched on for Detlio yet.')}
        </p>
      </section>

      <div className="flex flex-col gap-2">
        {rules.map((rule) => (
          <RuleCard
            key={rule.key}
            rule={rule}
            templates={data.whatsappTemplates}
          />
        ))}
      </div>
    </>
  )
}

function TemplateLine({
  name,
  templates,
}: {
  name: string
  templates: ChannelTemplate[]
}) {
  const t = useT()
  const found = templates.find((template) => template.name === name)
  if (!found) return null
  const words = templateStatusWords(found.status)
  return (
    <p
      data-testid={`template-${name}`}
      className={cn(
        'text-[11.5px] font-medium',
        words.tone === 'good'
          ? 'text-[#4ADE80]'
          : words.tone === 'bad'
            ? 'text-[#FF8A95]'
            : 'text-[#F5C46B]'
      )}
    >
      {t('WhatsApp template: {status}', { status: t(words.text) })}
    </p>
  )
}

function RuleCard({
  rule,
  templates,
}: {
  rule: AutomationRuleView
  templates: ChannelTemplate[]
}) {
  const t = useT()
  const garage = useAuthStore((s) => s.vendor?.businessName)
  const save = useSaveEnquiryAutomations()
  const saveError = useSaveError()
  const words = AUTOMATION_WORDS[rule.key]
  const [editing, setEditing] = useState(false)
  const template = TEMPLATE_OF[rule.key]

  const toggle = (enabled: boolean) =>
    save.mutate(
      { rules: [{ key: rule.key, enabled }] },
      { onError: (error) => toast.error(saveError(error)) }
    )

  return (
    <section
      data-testid={`automation-${rule.key}`}
      aria-label={t(words.title)}
      className="fx-edge flex flex-col gap-2 rounded-[20px] px-3.5 py-3"
    >
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1">
          <span className="block text-[14.5px] font-semibold text-text-primary">
            {t(words.title)}
          </span>
          <span className="mt-0.5 block text-[12px] text-[#A8A8B2]">
            {t(words.when)}
          </span>
        </span>
        <Switch
          checked={rule.enabled}
          label={t(words.title)}
          onChange={toggle}
        />
      </div>

      {rule.text !== null &&
        (editing ? (
          <RuleEditor rule={rule} onDone={() => setEditing(false)} />
        ) : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            aria-label={t('Change the words of {name}', {
              name: t(words.title),
            })}
            className="flex min-h-11 items-start gap-2 rounded-[12px] border border-dashed border-white/[0.12] bg-white/[0.035] px-2.5 py-2 text-left text-[12.5px] leading-[17px] text-[#C8C8D0]"
          >
            <span className="min-w-0 flex-1 whitespace-pre-wrap">
              {previewAutomation(rule.text, previewValuesFor(garage, rule.key))}
            </span>
            <IconPencil
              size={15}
              className="mt-px shrink-0 text-[#8E8E98]"
              aria-hidden
            />
          </button>
        ))}

      {template && (
        <>
          <p className="text-[11px] text-[#F5C46B]">
            {t(
              'Outside the 24 hours it goes as a WhatsApp template: about ₹0.12 each, paid to Meta from your WhatsApp account.'
            )}
          </p>
          <TemplateLine name={template} templates={templates} />
        </>
      )}
    </section>
  )
}

/** The rule's words: variable chips, the check as you type, a preview, Save. */
function RuleEditor({
  rule,
  onDone,
}: {
  rule: AutomationRuleView
  onDone: () => void
}) {
  const t = useT()
  const garage = useAuthStore((s) => s.vendor?.businessName)
  const save = useSaveEnquiryAutomations()
  const saveError = useSaveError()
  const box = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState(rule.text ?? '')
  const isPrice = rule.key === 'price_comment'
  const [publicOn, setPublicOn] = useState(rule.settings.publicReply === true)
  const [publicText, setPublicText] = useState(
    typeof rule.settings.publicReplyText === 'string'
      ? rule.settings.publicReplyText
      : ''
  )
  const [failed, setFailed] = useState<string | null>(null)
  const problem = automationTextProblem(text, rule.variables)
  const publicProblem =
    isPrice && publicOn ? publicReplyProblem(publicText) : null

  const chip = (variable: AutomationVariable) => {
    const at = box.current?.selectionStart ?? null
    const next = insertVariable(text, variable, at)
    setText(next.text)
    requestAnimationFrame(() => {
      box.current?.focus()
      box.current?.setSelectionRange(next.cursor, next.cursor)
    })
  }

  const submit = () => {
    if (problem || publicProblem) return
    setFailed(null)
    save.mutate(
      {
        rules: [
          {
            key: rule.key,
            enabled: rule.enabled,
            text: text.trim(),
            ...(isPrice
              ? {
                  settings: {
                    publicReply: publicOn,
                    publicReplyText: publicText.trim(),
                  },
                }
              : {}),
          },
        ],
      },
      {
        onSuccess: () => {
          toast.success(t('Saved'))
          onDone()
        },
        onError: (error) => setFailed(saveError(error)),
      }
    )
  }

  return (
    <div className="flex flex-col gap-2" data-testid="automation-editor">
      <textarea
        ref={box}
        aria-label={t('Message')}
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={4}
        className="fx-recessed min-h-[96px] resize-none rounded-control px-3 py-2.5 text-[13.5px] leading-[19px] text-text-primary outline-none"
      />
      <div
        role="group"
        aria-label={t('Add a detail')}
        className="flex flex-wrap gap-1.5"
      >
        {rule.variables.map((variable) => (
          <button
            key={variable}
            type="button"
            onClick={() => chip(variable)}
            aria-label={t('Add {detail}', {
              detail: t(VARIABLE_WORDS[variable]),
            })}
            className={cn(
              raised,
              'inline-flex h-11 items-center gap-1 rounded-full px-3 text-[12.5px] text-[#D4D4DA]'
            )}
          >
            <span className="font-numeric font-semibold">{`{${variable}}`}</span>
            <span className="text-[#8E8E98]">
              {t(VARIABLE_WORDS[variable])}
            </span>
          </button>
        ))}
      </div>
      {problem ? (
        <p role="alert" className="text-[12px] text-[#FF8A95]">
          {t(problem.text, problem.vars)}
        </p>
      ) : (
        <div className="flex flex-col gap-1">
          <span className="text-over font-semibold text-[#8E8E98] uppercase">
            {t('Preview')}
          </span>
          <p
            data-testid="automation-preview"
            className="rounded-[12px] bg-white/[0.035] px-2.5 py-2 text-[12.5px] leading-[17px] whitespace-pre-wrap text-[#C8C8D0]"
          >
            {previewAutomation(text, previewValuesFor(garage, rule.key))}
          </p>
        </div>
      )}

      {isPrice && (
        <div className="flex flex-col gap-2 border-t border-white/[0.06] pt-2">
          <div className="flex items-center gap-3">
            <span className="min-w-0 flex-1 text-[13px] text-[#D4D4DA]">
              {t('Also reply publicly under the comment')}
            </span>
            <Switch
              checked={publicOn}
              label={t('Also reply publicly under the comment')}
              onChange={setPublicOn}
            />
          </div>
          {publicOn && (
            <>
              <textarea
                aria-label={t('Public reply')}
                value={publicText}
                onChange={(event) => setPublicText(event.target.value)}
                rows={2}
                placeholder={t('Hi! Sent you our prices in DM')}
                className="fx-recessed min-h-[64px] resize-none rounded-control px-3 py-2.5 text-[13.5px] text-text-primary outline-none placeholder:text-[#8A8A94]"
              />
              {publicProblem && (
                <p role="alert" className="text-[12px] text-[#FF8A95]">
                  {t(publicProblem.text, publicProblem.vars)}
                </p>
              )}
            </>
          )}
        </div>
      )}

      {failed && (
        <p role="alert" className="text-[12px] text-[#FF8A95]">
          {failed}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {rule.defaultText && text !== rule.defaultText && (
          <button
            type="button"
            onClick={() => setText(rule.defaultText ?? '')}
            className="mr-auto h-11 px-1 text-[12.5px] font-semibold text-[#A8A8B2]"
          >
            {t('Use Detlio’s words')}
          </button>
        )}
        <button
          type="button"
          onClick={onDone}
          className={cn(
            raised,
            'h-11 rounded-small px-4 text-t4 font-semibold text-text-primary'
          )}
        >
          {t('Cancel')}
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={Boolean(problem || publicProblem) || save.isPending}
          className={cn(
            redButton,
            'h-11 rounded-small px-5 text-t4 font-semibold text-white disabled:opacity-50'
          )}
        >
          {save.isPending ? t('Saving…') : t('Save')}
        </button>
      </div>
    </div>
  )
}

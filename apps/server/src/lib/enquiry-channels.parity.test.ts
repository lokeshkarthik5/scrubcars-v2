import { describe, expect, test } from 'bun:test'
import * as automations from './enquiry-automations.js'
import * as channels from './enquiry-channels.js'

const coreUrl = new URL('../../../../packages/core/src/enquiry-channels.ts', import.meta.url).href

/**
 * Enquiries part B (0089): the garage apps' reply box and automatic-replies
 * screen say what the server will do, so their lists, limits and checks are
 * the server's.
 */
describe('enquiry channels parity (0089)', () => {
  test('the same lists and limits', async () => {
    const core = await import(coreUrl)
    expect(core.CHANNEL_LIMITS).toEqual(channels.CHANNEL_LIMITS)
    expect([...core.CONNECT_ERRORS]).toEqual([...channels.CONNECT_ERRORS])
    expect([...core.AUTOMATION_KEYS]).toEqual([...automations.AUTOMATION_KEYS])
    expect([...core.AUTOMATION_VARIABLES]).toEqual([...automations.AUTOMATION_VARIABLES])
    expect(core.AUTOMATION_LIMITS.textMax).toBe(automations.AUTOMATION_LIMITS.textMax)
    expect(core.AUTOMATION_LIMITS.publicReplyMax).toBe(automations.AUTOMATION_LIMITS.publicReplyMax)
    expect(Object.keys(core.TEMPLATE_NAMES).sort()).toEqual(Object.keys(automations.WHATSAPP_TEMPLATES).sort())
  })

  test('the text check agrees with the server’s on every rule', async () => {
    const core = await import(coreUrl)
    const samples = [
      '',
      '   ',
      'Hi {name}, thanks!',
      'Hi {name}, your {service} on {date} at {time} with {garage}: {link}',
      'Your {service} is booked',
      'Hi {Name}',
      'Hi {}',
      'Hi {name',
      'Hi name}',
      'a'.repeat(1000),
      'a'.repeat(1001),
    ]
    for (const key of automations.AUTOMATION_KEYS) {
      if (key === 'follow_up_nudge') continue
      const allowed = automations.AUTOMATION_DEFAULTS[key].variables
      for (const text of samples) {
        const server = automations.automationTextProblem(key, text)
        const app = core.automationTextProblem(text, allowed)
        expect({ key, text: text.slice(0, 30), refused: app !== null }).toEqual({
          key,
          text: text.slice(0, 30),
          refused: server !== null,
        })
        if (server && app) {
          const { interpolate } = await import(new URL('../../../../packages/core/src/i18n/translate.ts', import.meta.url).href)
          expect(interpolate(app.text, app.vars)).toBe(server)
        }
      }
    }
  })

  test('the reply limits agree with the server’s', async () => {
    const core = await import(coreUrl)
    for (const [channel, text] of [
      ['instagram', 'வ'.repeat(333)],
      ['instagram', 'வ'.repeat(334)],
      ['instagram', 'a'.repeat(1000)],
      ['whatsapp', '😀'.repeat(4096)],
      ['whatsapp', '😀'.repeat(4097)],
    ] as const) {
      expect(core.replyLength(channel, text).over).toBe(channels.replyTextProblem(channel, text) !== null)
    }
    expect(core.windowClosedWords('instagram')).toBe(channels.windowClosed('instagram').message.replace(/\.$/, ''))
    expect(core.windowClosedWords('whatsapp')).toBe(channels.windowClosed('whatsapp').message.replace(/\.$/, ''))
  })
})

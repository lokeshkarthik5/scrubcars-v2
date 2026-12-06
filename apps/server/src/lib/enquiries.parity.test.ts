import { describe, expect, test } from 'bun:test'
import * as server from './enquiries.js'
import { ENQUIRY_IMPORT_FIELDS } from './enquiries-import.js'

const coreUrl = new URL(
  '../../../../packages/core/src/enquiries.ts',
  import.meta.url
).href

describe('enquiries parity (0088)', () => {
  test('the apps hold the same lists and limits as the server', async () => {
    const core = (await import(coreUrl)) as typeof server & {
      ENQUIRY_IMPORT_FIELDS: readonly string[]
      LOST_REASON_LABELS: Record<string, string>
      prefillPhone: (raw: string) => string
    }
    expect([...core.ENQUIRY_SOURCES]).toEqual([...server.ENQUIRY_SOURCES])
    expect([...core.MANUAL_SOURCES]).toEqual([...server.MANUAL_SOURCES])
    expect([...core.ENQUIRY_STATUSES]).toEqual([...server.ENQUIRY_STATUSES])
    expect([...core.OPEN_STATUSES]).toEqual([...server.OPEN_STATUSES])
    expect([...core.LOST_REASONS]).toEqual([...server.LOST_REASONS])
    expect([...core.ENQUIRY_TABS]).toEqual([...server.ENQUIRY_TABS])
    expect([...core.SOURCE_GROUPS]).toEqual([...server.SOURCE_GROUPS])
    expect(core.ENQUIRY_LIMITS).toEqual(server.ENQUIRY_LIMITS)
    expect(core.DEFAULT_JOB_MINS).toBe(server.DEFAULT_JOB_MINS)
    expect([...core.ENQUIRY_IMPORT_FIELDS]).toEqual([...ENQUIRY_IMPORT_FIELDS])
    // The lost reasons read the same in the app's picker and the thread's line.
    expect(core.LOST_REASON_LABELS).toEqual(server.LOST_REASON_WORDS)
    for (const source of server.ENQUIRY_SOURCES)
      expect(core.sourceGroup(source)).toBe(server.sourceGroup(source))
  })
})

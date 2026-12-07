import {
  ENQUIRY_LIMITS,
  prefillPhone,
  type EnquiryPrefill,
  type ManualSource,
} from './enquiries'

/**
 * "Share to Detlio" (0089): a contact or a message shared from another app
 * into the garage app, made into "Add an enquiry"'s prefill. Pure and
 * tested (vcard.test.ts); nothing here is sent anywhere or kept.
 *
 * A small vCard reader, enough for a shared contact (2.1, 3.0 and 4.0):
 * unfolded lines (a line starting with a space or tab goes on the one before),
 * quoted-printable values with their soft line breaks (2.1, as Android and
 * older phones write them), backslash escapes (3.0/4.0), FN or else N for
 * the name, and every TEL, Indian numbers brought down to ten digits.
 */

export interface VCardContact {
  name: string | null
  /** Every number, as ten digits when it is an Indian one (+91, 0, spaces and dashes off), else its digits. */
  phones: string[]
}

/** Lines with folding undone: RFC 6350 folds, and 2.1's quoted-printable soft breaks (a line ending "="). */
function unfold(text: string): string[] {
  const raw = text.replace(/\r\n?/g, '\n').split('\n')
  const out: string[] = []
  for (const line of raw) {
    const last = out.length - 1
    if (last >= 0 && /^[ \t]/.test(line)) {
      out[last] += line.slice(1)
    } else if (
      last >= 0 &&
      /ENCODING=QUOTED-PRINTABLE|;QUOTED-PRINTABLE/i.test(
        out[last]!.split(':')[0] ?? ''
      ) &&
      out[last]!.endsWith('=')
    ) {
      out[last] = out[last]!.slice(0, -1) + line
    } else {
      out.push(line)
    }
  }
  return out
}

/** Quoted-printable to text: =XX bytes read as UTF-8, a trailing soft break dropped. */
export function decodeQuotedPrintable(value: string): string {
  const bytes: number[] = []
  const text = value.replace(/=\r?\n/g, '')
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!
    if (char === '=' && /^[0-9A-Fa-f]{2}$/.test(text.slice(i + 1, i + 3))) {
      bytes.push(parseInt(text.slice(i + 1, i + 3), 16))
      i += 2
    } else if (char === '=' && i === text.length - 1) {
      // A soft break left at the very end.
    } else {
      for (const byte of new TextEncoder().encode(char)) bytes.push(byte)
    }
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(
    new Uint8Array(bytes)
  )
}

/** 3.0/4.0 escapes: \n, \, \; and \\. */
function unescape(value: string): string {
  return value.replace(/\\([nN,;\\])/g, (_all, c: string) =>
    c === 'n' || c === 'N' ? ' ' : c
  )
}

/** Split on ; that isn't escaped (N's parts). */
function splitParts(value: string): string[] {
  const parts: string[] = []
  let current = ''
  for (let i = 0; i < value.length; i += 1) {
    const char = value[i]!
    if (char === '\\' && i + 1 < value.length) {
      current += char + value[i + 1]
      i += 1
    } else if (char === ';') {
      parts.push(current)
      current = ''
    } else {
      current += char
    }
  }
  parts.push(current)
  return parts
}

interface Property {
  name: string
  params: string[]
  value: string
}

function property(line: string): Property | null {
  // The value starts after the first ':' outside a quoted parameter.
  let quoted = false
  let split = -1
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]!
    if (char === '"') quoted = !quoted
    else if (char === ':' && !quoted) {
      split = i
      break
    }
  }
  if (split <= 0) return null
  const [head, ...params] = line.slice(0, split).split(';')
  // "item1.TEL": the group is dropped.
  const name = (head ?? '').split('.').pop()!.trim().toUpperCase()
  let value = line.slice(split + 1)
  const quotedPrintable = params.some((p) =>
    /^(ENCODING=)?QUOTED-PRINTABLE$/i.test(p.trim())
  )
  if (quotedPrintable) value = decodeQuotedPrintable(value)
  return { name, params, value }
}

const tidy = (text: string) => text.replace(/\s+/g, ' ').trim()

/** A TEL's value as digits: a tel: URI's prefix off, an Indian number at ten digits. */
function phoneOf(value: string): string {
  const raw = value.replace(/^tel:/i, '').split(';')[0] ?? ''
  return prefillPhone(raw)
}

/** Every contact in a vCard file (one file can hold several). */
export function parseVCards(text: string): VCardContact[] {
  const contacts: VCardContact[] = []
  let fn: string | null = null
  let n: string | null = null
  let phones: string[] = []
  let inside = false
  for (const line of unfold(text)) {
    const prop = property(line.trim())
    if (!prop) continue
    if (prop.name === 'BEGIN' && /^vcard$/i.test(prop.value.trim())) {
      inside = true
      fn = null
      n = null
      phones = []
      continue
    }
    if (!inside) continue
    if (prop.name === 'END' && /^vcard$/i.test(prop.value.trim())) {
      contacts.push({ name: fn || n || null, phones })
      inside = false
      continue
    }
    if (prop.name === 'FN') {
      fn = tidy(unescape(prop.value)) || null
    } else if (prop.name === 'N') {
      // Family;Given;Additional;Prefix;Suffix → "Prefix Given Additional Family Suffix".
      const [
        family = '',
        given = '',
        additional = '',
        prefix = '',
        suffix = '',
      ] = splitParts(prop.value).map(unescape)
      n = tidy([prefix, given, additional, family, suffix].join(' ')) || null
    } else if (prop.name === 'TEL') {
      const digits = phoneOf(prop.value)
      if (digits && !phones.includes(digits)) phones.push(digits)
    }
  }
  return contacts
}

/** The number to fill in: an Indian mobile first, else the first one; empty when there is none. */
export function bestPhone(phones: readonly string[]): string {
  return phones.find((digits) => /^[6-9]\d{9}$/.test(digits)) ?? phones[0] ?? ''
}

export function looksLikeVCard(text: string | null | undefined): boolean {
  return /^\s*BEGIN:VCARD/i.test(text ?? '')
}

/**
 * WhatsApp's copied or exported chat lines: "[06/12/26, 10:41 am] Priya: Hi"
 * (iPhone) or "06/12/2026, 10:41 am - Priya: Hi" (Android).
 */
const WHATSAPP_LINE =
  /^‎?\[?(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}),?\s+(\d{1,2}[:.]\d{2}(?:[:.]\d{2})?\s*(?:[ap]\.?\s?m\.?)?)\]?\s*(?:-\s*)?([^:]{1,60}):\s?(.*)$/i

/** A ten-digit Indian mobile written in the text ("call me on 98400 11223"). */
const MOBILE_IN_TEXT =
  /(?<!\d)(?:\+?91[\s-]?|0)?([6-9]\d{4})[\s-]?(\d{5})(?!\d)/

/**
 * What "Share to Detlio" opens "Add an enquiry" with: a shared contact's
 * name and number, and a shared message as the note. WhatsApp's own chat
 * lines say who wrote (their name) and that it came from WhatsApp; anything
 * else is "Shared", for the garage to change. A mobile number written in the
 * message fills the phone when no contact came with it.
 */
export function sharedToPrefill(shared: {
  text?: string | null
  vcards?: ReadonlyArray<string> | null
}): EnquiryPrefill {
  let name = ''
  let phone = ''
  let source: ManualSource = 'shared'
  const notes: string[] = []

  const cards = [
    ...(shared.vcards ?? []),
    ...(looksLikeVCard(shared.text) ? [shared.text!] : []),
  ].flatMap(parseVCards)
  const card = cards.find((c) => c.name || c.phones.length > 0)
  if (card) {
    name = card.name ?? ''
    phone = bestPhone(card.phones)
  }

  const text = looksLikeVCard(shared.text) ? '' : (shared.text ?? '').trim()
  if (text) {
    const lines = text.replace(/\r\n?/g, '\n').split('\n')
    const chat = lines.map((line) => WHATSAPP_LINE.exec(line.trim()))
    if (chat.some(Boolean)) {
      source = 'whatsapp'
      let lastSaid: string[] | null = null
      for (let i = 0; i < lines.length; i += 1) {
        const match = chat[i]
        if (match) {
          if (!name) name = tidy(match[3] ?? '').replace(/^~\s*/, '')
          lastSaid = [match[4] ?? '']
          notes.push(lastSaid[0]!)
        } else if (lines[i]!.trim()) {
          // A message over several lines.
          if (lastSaid) notes[notes.length - 1] += ` ${lines[i]!.trim()}`
          else notes.push(lines[i]!.trim())
        }
      }
    } else {
      notes.push(text)
    }
    if (!phone) {
      const mobile = MOBILE_IN_TEXT.exec(text)
      if (mobile) phone = `${mobile[1]}${mobile[2]}`
    }
  }
  // A chat line's sender saved as a number ("+91 98400 11223: Hi") is the phone, not a name.
  if (name && prefillPhone(name).length >= 10 && !/[a-z]/i.test(name)) {
    if (!phone) phone = prefillPhone(name)
    name = ''
  }

  return {
    name: tidy(name).slice(0, ENQUIRY_LIMITS.nameMax),
    phone: prefillPhone(phone),
    note: tidy(notes.join(' · ')).slice(0, ENQUIRY_LIMITS.noteMax),
    source,
  }
}

/** "Add an enquiry"'s address for a prefill: /book/enquiries/new?name=&phone=&note=&source=. */
export function prefillPath(prefill: EnquiryPrefill): string {
  const params = new URLSearchParams()
  if (prefill.name) params.set('name', prefill.name)
  if (prefill.phone) params.set('phone', prefill.phone)
  if (prefill.note) params.set('note', prefill.note)
  params.set('source', prefill.source)
  return `/book/enquiries/new?${params.toString()}`
}

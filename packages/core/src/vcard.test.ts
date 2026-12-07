import { describe, expect, test } from 'bun:test'
import {
  bestPhone,
  decodeQuotedPrintable,
  looksLikeVCard,
  parseVCards,
  prefillPath,
  sharedToPrefill,
} from './vcard'

describe('parseVCards', () => {
  test('FN and one TEL (3.0), +91 and spaces off', () => {
    const card =
      'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Priya Raman\r\nN:Raman;Priya;;;\r\nTEL;TYPE=CELL:+91 98400 11223\r\nEND:VCARD\r\n'
    expect(parseVCards(card)).toEqual([
      { name: 'Priya Raman', phones: ['9840011223'] },
    ])
  })

  test('N when there is no FN, in reading order with prefix and suffix', () => {
    const card =
      'BEGIN:VCARD\nVERSION:3.0\nN:Rajan;Kumar;S;Mr.;Jr\nTEL:09840011223\nEND:VCARD'
    expect(parseVCards(card)).toEqual([
      { name: 'Mr. Kumar S Rajan Jr', phones: ['9840011223'] },
    ])
  })

  test('every TEL, deduplicated, dashes and a leading 0 off, a group prefix and a tel: URI read', () => {
    const card = [
      'BEGIN:VCARD',
      'VERSION:4.0',
      'FN:Meena Transports',
      'item1.TEL;TYPE=work:044-2441 5566',
      'TEL;VALUE=uri;TYPE=cell:tel:+91-98410-22334',
      'TEL;TYPE=home:+919841022334',
      'TEL:+1 415 555 0100',
      'END:VCARD',
    ].join('\n')
    const [contact] = parseVCards(card)
    expect(contact!.name).toBe('Meena Transports')
    expect(contact!.phones).toEqual(['4424415566', '9841022334', '14155550100'])
    // The mobile wins over the landline listed first.
    expect(bestPhone(contact!.phones)).toBe('9841022334')
  })

  test('folded lines (a space or tab carries on the line before)', () => {
    const card =
      'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Arun Kumar Venkata\r\n subramanian\r\nTEL:98400\r\n\t11223\r\nEND:VCARD'
    expect(parseVCards(card)).toEqual([
      { name: 'Arun Kumar Venkatasubramanian', phones: ['9840011223'] },
    ])
  })

  test('quoted-printable (2.1), UTF-8 Tamil, with a soft line break', () => {
    // "முருகன்" in UTF-8, split over two lines with a soft break.
    const card = [
      'BEGIN:VCARD',
      'VERSION:2.1',
      'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:;=E0=AE=AE=E0=AF=81=E0=AE=B0=E0=AF=81=',
      '=E0=AE=95=E0=AE=A9=E0=AF=8D;;;',
      'FN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=E0=AE=AE=E0=AF=81=E0=AE=B0=E0=AF=81=E0=AE=95=E0=AE=A9=E0=AF=8D',
      'TEL;CELL;PREF:+919962012345',
      'END:VCARD',
    ].join('\r\n')
    expect(parseVCards(card)).toEqual([
      { name: 'முருகன்', phones: ['9962012345'] },
    ])
  })

  test('2.1 bare QUOTED-PRINTABLE parameter and =3D', () => {
    expect(decodeQuotedPrintable('a=3Db')).toBe('a=b')
    const card =
      'BEGIN:VCARD\nVERSION:2.1\nFN;QUOTED-PRINTABLE:Ravi =26 Sons\nEND:VCARD'
    expect(parseVCards(card)[0]!.name).toBe('Ravi & Sons')
  })

  test('escapes in 3.0/4.0 values', () => {
    const card =
      'BEGIN:VCARD\nVERSION:3.0\nFN:Sai Motors\\, Adyar\nN:Motors\\;Adyar;Sai;;;\nEND:VCARD'
    expect(parseVCards(card)[0]!.name).toBe('Sai Motors, Adyar')
  })

  test('several contacts in one file; no name and no phone', () => {
    const file =
      'BEGIN:VCARD\nFN:One\nEND:VCARD\nBEGIN:VCARD\nTEL:9840011223\nEND:VCARD\nBEGIN:VCARD\nEND:VCARD'
    expect(parseVCards(file)).toEqual([
      { name: 'One', phones: [] },
      { name: null, phones: ['9840011223'] },
      { name: null, phones: [] },
    ])
  })

  test('not a vCard: nothing', () => {
    expect(parseVCards('hello')).toEqual([])
    expect(parseVCards('')).toEqual([])
    expect(looksLikeVCard('  BEGIN:VCARD\n')).toBe(true)
    expect(looksLikeVCard('Hi')).toBe(false)
  })
})

describe('sharedToPrefill', () => {
  test('a shared contact: its name and mobile, source Shared', () => {
    expect(
      sharedToPrefill({
        vcards: ['BEGIN:VCARD\nFN:Priya\nTEL:+91 98400-11223\nEND:VCARD'],
      })
    ).toEqual({
      name: 'Priya',
      phone: '9840011223',
      note: '',
      source: 'shared',
    })
  })

  test('a contact sent as text (some apps share the vCard itself as text)', () => {
    expect(
      sharedToPrefill({
        text: 'BEGIN:VCARD\nFN:Arun\nTEL:9840011223\nEND:VCARD',
      })
    ).toMatchObject({
      name: 'Arun',
      phone: '9840011223',
      note: '',
    })
  })

  test('a plain message is the note; a mobile in it fills the phone', () => {
    expect(
      sharedToPrefill({
        text: 'Ceramic price for Creta? Call me on +91 98400 11223',
      })
    ).toEqual({
      name: '',
      phone: '9840011223',
      note: 'Ceramic price for Creta? Call me on +91 98400 11223',
      source: 'shared',
    })
    expect(sharedToPrefill({ text: 'Price for 14999 package?' }).phone).toBe('')
  })

  test('WhatsApp chat lines: from WhatsApp, the sender as the name, the messages as the note', () => {
    const iphone =
      '[06/12/26, 10:41:05 AM] Priya Raman: Need interior cleaning\n[06/12/26, 10:42:11 AM] Priya Raman: Baleno, pickup possible?'
    expect(sharedToPrefill({ text: iphone })).toEqual({
      name: 'Priya Raman',
      phone: '',
      note: 'Need interior cleaning · Baleno, pickup possible?',
      source: 'whatsapp',
    })
    const android =
      '06/12/2026, 10:41 am - Karthik: Ceramic coating\nfor Creta?'
    expect(sharedToPrefill({ text: android })).toEqual({
      name: 'Karthik',
      phone: '',
      note: 'Ceramic coating for Creta?',
      source: 'whatsapp',
    })
  })

  test('a sender saved only as a number is the phone, not the name', () => {
    expect(
      sharedToPrefill({ text: '06/12/2026, 10:41 am - +91 98400 11223: Hi' })
    ).toMatchObject({
      name: '',
      phone: '9840011223',
      source: 'whatsapp',
    })
  })

  test('a contact and a message together; the contact wins for name and phone', () => {
    expect(
      sharedToPrefill({
        text: 'Wants a foam wash Saturday',
        vcards: ['BEGIN:VCARD\nFN:Meena\nTEL:9841022334\nEND:VCARD'],
      })
    ).toEqual({
      name: 'Meena',
      phone: '9841022334',
      note: 'Wants a foam wash Saturday',
      source: 'shared',
    })
  })

  test('fields are cut to their limits', () => {
    const prefill = sharedToPrefill({ text: 'x'.repeat(900) })
    expect(prefill.note.length).toBe(500)
  })

  test('prefillPath carries each field', () => {
    expect(
      prefillPath({
        name: 'Priya R',
        phone: '9840011223',
        note: 'Hi & bye',
        source: 'whatsapp',
      })
    ).toBe(
      '/book/enquiries/new?name=Priya+R&phone=9840011223&note=Hi+%26+bye&source=whatsapp'
    )
    expect(
      prefillPath({ name: '', phone: '', note: '', source: 'shared' })
    ).toBe('/book/enquiries/new?source=shared')
  })
})

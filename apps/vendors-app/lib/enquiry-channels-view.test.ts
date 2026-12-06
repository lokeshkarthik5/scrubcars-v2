import { describe, expect, test } from 'bun:test';

import { compactCount, connectReturnFromParams, connectReturnFromUrl, contactFiles, isShareExtensionLink, sharePrefill, shareStep } from './enquiry-channels-view';

const PENDING = 'p'.repeat(20) + '_-' + 'A1'.repeat(10) + 'z'; // 43 characters

describe('coming back to the Connect screen', () => {
  test('from the deep link the router opened', () => {
    expect(PENDING).toHaveLength(43);
    expect(connectReturnFromParams({ ig: 'finish', pending: PENDING })).toEqual({ kind: 'finish', channel: 'instagram', pending: PENDING });
    expect(connectReturnFromParams({ wa: ['finish'], pending: [PENDING] })).toEqual({ kind: 'finish', channel: 'whatsapp', pending: PENDING });
    expect(connectReturnFromParams({ error: 'ig_messages_off' })).toEqual({ kind: 'error', error: 'ig_messages_off' });
    expect(connectReturnFromParams({ error: 'something_new' })).toEqual({ kind: 'error', error: 'ig_failed' });
    // The old answers, and a pending id that is not one, are nothing.
    expect(connectReturnFromParams({ ig: 'ok' })).toBeNull();
    expect(connectReturnFromParams({ ig: 'choose' })).toBeNull();
    expect(connectReturnFromParams({ ig: 'finish', pending: 'pend_12345678' })).toBeNull();
    expect(connectReturnFromParams({ ig: 'finish' })).toBeNull();
    expect(connectReturnFromParams({})).toBeNull();
  });

  test('from the address the login browser closed on', () => {
    expect(connectReturnFromUrl(`detliogarages://book/enquiries/connect?ig=finish&pending=${PENDING}`)).toEqual({ kind: 'finish', channel: 'instagram', pending: PENDING });
    expect(connectReturnFromUrl(`detliogarages://book/enquiries/connect?wa=finish&pending=${PENDING}`)).toEqual({ kind: 'finish', channel: 'whatsapp', pending: PENDING });
    expect(connectReturnFromUrl('detliogarages://book/enquiries/connect?error=ig_not_professional')).toEqual({ kind: 'error', error: 'ig_not_professional' });
    expect(connectReturnFromUrl('detliogarages://book/enquiries/connect?ig=ok')).toBeNull();
    expect(connectReturnFromUrl('detliogarages://book/enquiries/connect')).toBeNull();
    expect(connectReturnFromUrl('not a url')).toBeNull();
    expect(connectReturnFromUrl(null)).toBeNull();
  });
});

describe('Share to Detlio', () => {
  test("iOS's share-extension link is told apart from a real one", () => {
    expect(isShareExtensionLink('detliogarages://dataUrl=detliogaragesShareKey?nonce=1#text')).toBe(true);
    expect(isShareExtensionLink('dataUrl=detliogaragesShareKey#file')).toBe(true);
    expect(isShareExtensionLink('detliogarages://book/enquiries/new')).toBe(false);
    expect(isShareExtensionLink('dataUrl=otherShareKey')).toBe(false);
  });

  test('only contact files are read', () => {
    const files = [
      { path: 'file:///a.vcf', mimeType: 'text/x-vcard', fileName: 'a.vcf' },
      { path: 'file:///b', mimeType: 'text/vcard', fileName: 'Ravi' },
      { path: 'content://c', mimeType: 'application/octet-stream', fileName: 'Ravi.VCF' },
      { path: 'file:///d.jpg', mimeType: 'image/jpeg', fileName: 'd.jpg' },
      { path: '', mimeType: 'text/vcard', fileName: 'e.vcf' },
    ];
    expect(contactFiles(files).map((file) => file.path)).toEqual(['file:///a.vcf', 'file:///b', 'content://c']);
    expect(contactFiles(null)).toEqual([]);
  });

  test('a shared contact or message fills Add an enquiry; nothing of use is null', () => {
    const card = 'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Ravi Kumar\r\nTEL;TYPE=CELL:+91 98400 12345\r\nEND:VCARD';
    expect(sharePrefill({ vcards: [card] })).toMatchObject({ name: 'Ravi Kumar', phone: '9840012345', source: 'shared' });
    expect(sharePrefill({ text: 'Price for ceramic coating?' })).toMatchObject({ note: 'Price for ceramic coating?', source: 'shared' });
    expect(sharePrefill({ text: '   ' })).toBeNull();
    expect(sharePrefill({})).toBeNull();
  });

  test('a share waits for the sign-in and for Enquiries to be known, then opens, or is let go when off', () => {
    const on = { on: true, known: true };
    expect(shareStep({ ready: true, signedIn: true, hasGarage: true, enquiries: on })).toBe('open');
    expect(shareStep({ ready: true, signedIn: false, hasGarage: false, enquiries: { on: false, known: false } })).toBe('wait');
    expect(shareStep({ ready: false, signedIn: true, hasGarage: true, enquiries: on })).toBe('wait');
    expect(shareStep({ ready: true, signedIn: true, hasGarage: false, enquiries: on })).toBe('wait');
    expect(shareStep({ ready: true, signedIn: true, hasGarage: true, enquiries: { on: false, known: false } })).toBe('wait');
    expect(shareStep({ ready: true, signedIn: true, hasGarage: true, enquiries: { on: false, known: true } })).toBe('off');
  });
});

test('a compact tab count stays short', () => {
  expect(compactCount(0)).toBe('0');
  expect(compactCount(99)).toBe('99');
  expect(compactCount(100)).toBe('99+');
});

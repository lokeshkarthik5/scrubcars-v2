import type { Enquiry, EnquiryImportRead, EnquiryPatch, EnquirySlots } from '@repo/core/api/enquiries';
import { ENQUIRY_TABS, isOpen, prefillPhone, type EnquiryImportField, type EnquiryStatus, type EnquiryTab } from '@repo/core/enquiries';

/**
 * The Enquiries screens' rules that are not drawing (0088, part A): pure, so they are tested
 * here. The web's pages hold the same lines inline (apps/vendors/app/book/enquiries); keep the two
 * alike.
 */

/** Whether /app-config says Enquiries is on: the server's ENQUIRIES with Garage Book. Anything else is off. */
export function enquiriesSwitch(answer: unknown): boolean {
  if (!answer || typeof answer !== 'object') return false;
  const config = answer as { enquiries?: unknown; garageBook?: unknown };
  return config.enquiries === true && config.garageBook === true;
}

/**
 * Whether GET /vendors/me says Enquiries is on for this garage (0089): `enquiries.enabled` is the
 * server's switch and the garage's pilot switch (the admin's) together. Anything else is off.
 */
export function vendorEnquiriesSwitch(answer: unknown): boolean {
  if (!answer || typeof answer !== 'object') return false;
  const enquiries = (answer as { enquiries?: unknown }).enquiries;
  return Boolean(enquiries && typeof enquiries === 'object' && (enquiries as { enabled?: unknown }).enabled === true);
}

/**
 * Enquiries on for this garage: the server's switch (/app-config) first, then the garage's pilot
 * switch (/vendors/me), each the answer or the one remembered on the phone. `known` once both are
 * known (or the server's is off, which settles it), or one of them failed with nothing remembered.
 */
export function enquiriesOnNow(server: { value?: boolean; failed: boolean }, pilot: { value?: boolean; failed: boolean }): { on: boolean; known: boolean } {
  if (server.value === false) return { on: false, known: true };
  if (server.value === undefined) return { on: false, known: server.failed };
  if (pilot.value !== undefined) return { on: pilot.value, known: true };
  return { on: false, known: pilot.failed };
}

/** The inbox's tab from its route param: New when there is none or it is not one. */
export function tabFromParam(param: string | string[] | undefined): EnquiryTab {
  const value = Array.isArray(param) ? param[0] : param;
  return (ENQUIRY_TABS as readonly string[]).includes(value ?? '') ? (value as EnquiryTab) : 'new';
}

/**
 * The More sheet's choices for one enquiry. The server refuses a status change once a job was
 * made from it (409 ENQUIRY_HAS_JOB), so those are not offered then.
 */
export function moreChoices(status: EnquiryStatus, hasJob: boolean): { markBooked: boolean; markLost: boolean; openAgain: boolean } {
  const open = isOpen(status);
  return {
    markBooked: open && !hasJob,
    markLost: (open && !hasJob) || (status === 'booked' && !hasJob),
    openAgain: !open && !hasJob,
  };
}

export interface TypedDetails {
  name: string;
  phone: string;
  car: string;
  service: string;
  wanted: string;
  note: string;
}

/** Edit details: only what changed, trimmed; an emptied field is sent empty, which clears it. */
export function editPatch(enquiry: Pick<Enquiry, 'name' | 'phone' | 'car' | 'service' | 'wanted' | 'note'>, typed: TypedDetails): EnquiryPatch {
  const keep = (next: string, before: string | null) => (next.trim() === (before ?? '') ? undefined : next.trim());
  const fields = {
    name: keep(typed.name, enquiry.name),
    phone: keep(prefillPhone(typed.phone), enquiry.phone),
    car: keep(typed.car, enquiry.car),
    service: keep(typed.service, enquiry.service),
    wanted: keep(typed.wanted, enquiry.wanted),
    note: keep(typed.note, enquiry.note),
  };
  const patch: Record<string, string> = {};
  for (const [key, value] of Object.entries(fields)) if (value !== undefined) patch[key] = value;
  return patch as EnquiryPatch;
}

/** Book it's times: the free ones and the booked-up ones (crossed out), in time order. */
export function bookTimes(slots: Pick<EnquirySlots, 'slots' | 'taken'> | undefined): Array<{ at: string; free: boolean }> {
  if (!slots) return [];
  return [...slots.slots.map((at) => ({ at, free: true })), ...slots.taken.map((at) => ({ at, free: false }))].sort((a, b) => a.at.localeCompare(b.at));
}

/** Bring in a list: the columns after one is matched to a field. A field taken by this column is let go by any other. */
export function remapColumns(headers: EnquiryImportRead['headers'], index: number, field: EnquiryImportField | null): Array<EnquiryImportField | null> {
  return headers.map((header, i) => (i === index ? field : header.field === field && field !== null ? null : header.field));
}

/** Bring in a list: the rows "Add N" sends (not already in, and with a name or a phone). */
export function rowsToAdd(read: EnquiryImportRead | null) {
  if (!read) return [];
  return read.rows
    .filter((row) => !row.duplicate && (row.name || row.phone))
    .map(({ name, phone, car, service, note, askedOn, followUp }) => ({ name, phone, car, service, note, askedOn, followUp }));
}

/** The first word of a name ("Ravi" of "Ravi Kumar"), as the cards and the thread name people. */
export function firstName(name: string | null | undefined): string | null {
  const first = name?.trim().split(/\s+/)[0];
  return first || null;
}

/**
 * "Pick from my contacts": the phone to fill in from a contact's numbers, as ten digits. An
 * Indian mobile first (+91, spaces and dashes taken off), else the first number as its digits;
 * empty when the contact has none.
 */
export function contactPhone(numbers: ReadonlyArray<{ number?: string | null; digits?: string | null }> | null | undefined): string {
  const all = (numbers ?? []).map((entry) => prefillPhone(entry.number || entry.digits)).filter((digits) => digits.length > 0);
  return all.find((digits) => /^[6-9]\d{9}$/.test(digits)) ?? all[0] ?? '';
}

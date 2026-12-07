import type { Context } from 'hono'
import {
  getTenant,
  type TenantVariables,
} from '../../middleware/tenant.middleware.js'
import type { Viewer } from '../garage-book/garage-book.viewer.js'
import { enquiriesService } from './enquiries.service.js'
import type {
  BookInput,
  CreateEnquiryInput,
  ImportCommitInput,
  ImportExtractInput,
  ListQuery,
  PayLinkInput,
  SlotsQuery,
  UpdateEnquiryInput,
} from './enquiries.validation.js'

type GarageContext = Context<{ Variables: TenantVariables }>

/** The garage resolveTenant produced, the person and their seat: never a parameter. */
function viewer(c: GarageContext): Viewer {
  const tenant = getTenant(c)
  return {
    vendorId: tenant.vendorId,
    userId: c.get('auth').sub,
    role: tenant.role,
  }
}

// Names and phone numbers are never cached on a shared device or proxy.
function noStore(c: Context) {
  c.header('Cache-Control', 'private, no-store')
}

export async function list(c: GarageContext, query: ListQuery) {
  noStore(c)
  return c.json({
    success: true,
    data: await enquiriesService.list(viewer(c), query),
  })
}

export async function people(c: GarageContext) {
  noStore(c)
  return c.json({
    success: true,
    data: await enquiriesService.people(viewer(c)),
  })
}

export async function get(c: GarageContext, id: string) {
  noStore(c)
  return c.json({
    success: true,
    data: await enquiriesService.get(viewer(c), id),
  })
}

export async function create(c: GarageContext, input: CreateEnquiryInput) {
  noStore(c)
  const data = await enquiriesService.create(viewer(c), input)
  return c.json({ success: true, data }, data.created ? 201 : 200)
}

export async function update(
  c: GarageContext,
  id: string,
  input: UpdateEnquiryInput
) {
  noStore(c)
  return c.json({
    success: true,
    data: await enquiriesService.update(viewer(c), id, input),
  })
}

export async function remove(c: GarageContext, id: string) {
  return c.json({
    success: true,
    data: await enquiriesService.remove(viewer(c), id),
  })
}

export async function addNote(c: GarageContext, id: string, body: string) {
  noStore(c)
  return c.json(
    {
      success: true,
      data: await enquiriesService.addNote(viewer(c), id, body),
    },
    201
  )
}

export async function slots(c: GarageContext, id: string, query: SlotsQuery) {
  noStore(c)
  return c.json({
    success: true,
    data: await enquiriesService.slots(viewer(c), id, query),
  })
}

export async function book(c: GarageContext, id: string, input: BookInput) {
  noStore(c)
  const data = await enquiriesService.book(viewer(c), id, input)
  return c.json({ success: true, data }, data.created ? 201 : 200)
}

export async function payLink(
  c: GarageContext,
  id: string,
  input: PayLinkInput
) {
  noStore(c)
  return c.json({
    success: true,
    data: await enquiriesService.payLink(viewer(c), id, input),
  })
}

export async function importExtract(
  c: GarageContext,
  input: ImportExtractInput
) {
  noStore(c)
  return c.json({
    success: true,
    data: await enquiriesService.importExtract(viewer(c), input),
  })
}

export async function importCommit(c: GarageContext, input: ImportCommitInput) {
  noStore(c)
  return c.json(
    {
      success: true,
      data: await enquiriesService.importCommit(viewer(c), input),
    },
    201
  )
}

export async function stats(c: GarageContext, month: string | undefined) {
  noStore(c)
  return c.json({
    success: true,
    data: await enquiriesService.stats(viewer(c), month),
  })
}

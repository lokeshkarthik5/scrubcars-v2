import { apiClient } from './client'
import { mapService } from './mappers'
import type { ApiService } from './types'
import type { PricingType, Service, ServiceCategory } from '@repo/core/types'

export interface ServiceMutationInput {
  name: string
  description?: string
  category: ServiceCategory
  pricingType: PricingType
  price?: number
  priceHatchback?: number | null
  priceSedan?: number | null
  priceSuv?: number | null
  /** On inspection only (0073): the optional approx price; empty clears it. */
  approxPrice?: number | null
  /**
   * Its top as a range (0090, P-09), "Up to"; empty clears it. Sent only
   * with an approx price, and dropped when not above it (the API stores an
   * equal pair as one price).
   */
  approxPriceMax?: number | null
  durationMins: number
}

// Build a payload carrying only the price fields that match the pricing type,
// so we never send price:0 or stray tiers. On inspection the fee is optional
// (an empty one is a free inspection: the API stores 0), and so is the approx
// price (null clears it).
function pricingPayload(data: ServiceMutationInput) {
  const positive = (v: number | null | undefined) =>
    typeof v === 'number' && v > 0 ? v : undefined

  if (data.pricingType === 'per_vehicle') {
    return {
      pricingType: data.pricingType,
      priceHatchback: positive(data.priceHatchback),
      priceSedan: positive(data.priceSedan),
      priceSuv: positive(data.priceSuv),
    }
  }
  if (data.pricingType === 'on_inspection') {
    const approx = positive(data.approxPrice) ?? null
    const top = positive(data.approxPriceMax)
    return {
      pricingType: data.pricingType,
      price: positive(data.price) ?? 0,
      approxPrice: approx,
      // Left out by a form that has no "Up to" (the garage app before
      // 0090): the API then keeps the stored range rather than clearing it.
      ...(data.approxPriceMax !== undefined && {
        approxPriceMax: approx !== null && top !== undefined && top > approx ? top : null,
      }),
    }
  }
  // flat carries a single positive price.
  return { pricingType: data.pricingType, price: positive(data.price) }
}

/** GET /vendors/:vendorId/services */
export async function getVendorServices(vendorId: string): Promise<Service[]> {
  const services = await apiClient<ApiService[]>(`/vendors/${vendorId}/services`, {
    auth: false,
  })
  return services.map((s) => mapService(s, vendorId))
}

/** GET /vendors/me/services */
export async function getMyServices(): Promise<Service[]> {
  const services = await apiClient<ApiService[]>('/vendors/me/services')
  return services.map((s) => mapService(s, ''))
}

/** POST /vendors/me/services */
export async function createService(
  data: ServiceMutationInput
): Promise<Service> {
  const service = await apiClient<ApiService>('/vendors/me/services', {
    method: 'POST',
    body: JSON.stringify({
      name: data.name,
      ...(data.description?.trim() && { description: data.description.trim() }),
      category: data.category,
      durationMins: data.durationMins,
      ...pricingPayload(data),
    }),
  })
  return mapService(service, '')
}

/** PATCH /vendors/me/services/:id */
export async function updateService(
  id: string,
  data: ServiceMutationInput
): Promise<Service> {
  const service = await apiClient<ApiService>(`/vendors/me/services/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({
      name: data.name,
      // Always sent so clearing the field persists (null wipes the description).
      description: data.description?.trim() ? data.description.trim() : null,
      category: data.category,
      // Left out when empty, so a service admin left without a duration
      // (0064) can still be changed; the API keeps what is stored.
      ...(data.durationMins > 0 && { durationMins: data.durationMins }),
      ...pricingPayload(data),
    }),
  })
  return mapService(service, '')
}

/** PATCH /vendors/me/services/:id/active */
export async function toggleServiceActive(
  id: string,
  isActive: boolean
): Promise<Service> {
  const service = await apiClient<ApiService>(`/vendors/me/services/${id}/active`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  })
  return mapService(service, '')
}

/** DELETE /vendors/me/services/:id */
export async function deleteService(id: string): Promise<Service> {
  const service = await apiClient<ApiService>(`/vendors/me/services/${id}`, {
    method: 'DELETE',
  })
  return mapService(service, '')
}

// ─── Service photos and video ────────────────────────────────────────────────
//
// In @repo/core/api/service-media (garageMediaApi), shared with admin: every
// upload now carries the privacy tick, and a service can have a video.

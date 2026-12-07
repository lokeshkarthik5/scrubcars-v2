import { createMiddleware } from 'hono/factory'
import { AppError } from '../../lib/errors.js'
import { getTenant, type TenantVariables } from '../../middleware/tenant.middleware.js'
import { enquiriesRepository } from './enquiries.repository.js'

/**
 * Enquiries is a pilot (0089): only garages Detlio has switched it on for
 * (vendors.enquiries_enabled) see it. For every other garage each
 * Enquiries route is the same 404 as an unknown path. After resolveTenant,
 * so it is the tenant's own garage that is asked; one indexed read.
 */
export const garageEnquiriesOn = createMiddleware<{ Variables: TenantVariables }>(async (c, next) => {
  if (!(await enquiriesRepository.enabledFor(getTenant(c).vendorId))) {
    throw new AppError(404, 'Not found', 'NOT_FOUND')
  }
  await next()
})

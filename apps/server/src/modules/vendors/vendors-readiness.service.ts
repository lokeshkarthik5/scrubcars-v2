import { isDocumentStorageConfigured } from '../../lib/document-storage.js'
import { AppError } from '../../lib/errors.js'
import { todayDateKey } from '../../lib/slots.js'
import { documentModesOf, summariseDocuments } from '../../lib/vendor-documents.js'
import { garageChecklist, vendorReadiness, type GarageChecklist } from '../../lib/vendor-readiness.js'
import { adminRepository } from '../admin/admin.repository.js'
import { vendorDocumentsRepository } from '../vendor-documents/vendor-documents.repository.js'

export type VendorDetail = NonNullable<Awaited<ReturnType<typeof adminRepository.findVendorDetailById>>>

/**
 * One garage's readiness facts, read one way for both readers (P-08): admin's
 * garage editor (adminService.getVendor) and the garage's own checklist
 * (GET /vendors/me/readiness). The Garages list reads the same facts for
 * every garage at once in its own grouped reads (adminService.listVendors).
 *
 * Reads run one after another, never together (the API's one-connection
 * rule).
 */
export const vendorReadinessService = {
  /** The facts lib/vendor-readiness.ts reads, from the garage's detail row plus two reads. */
  async factsFor(vendor: VendorDetail) {
    const documentsOn = isDocumentStorageConfigured()
    const hasDoorstepArea = await adminRepository.hasDoorstepArea(vendor.id)
    const documentRows = documentsOn ? await vendorDocumentsRepository.listDocuments(vendor.id) : []
    const documents = documentsOn ? summariseDocuments(documentRows, documentModesOf(vendor)) : null
    return {
      ...vendor,
      hasDoorstepArea,
      photoCount: vendor.photos.length,
      services: vendor.services,
      workingHours: vendor.workingHours,
      documents,
    }
  },

  /** The garage's own "x of y" checklist (lib/vendor-readiness.ts garageChecklist). */
  async garageChecklist(vendorId: string): Promise<GarageChecklist> {
    const vendor = await adminRepository.findVendorDetailById(vendorId, todayDateKey())
    if (!vendor || vendor.purgedAt) throw new AppError(404, 'Vendor not found', 'VENDOR_NOT_FOUND')
    const facts = await this.factsFor(vendor)
    return garageChecklist(vendorReadiness(facts), facts)
  },
}

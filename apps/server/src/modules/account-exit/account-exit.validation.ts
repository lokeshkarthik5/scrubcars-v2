import { z } from 'zod'
import { signedActorName } from '../../lib/admin-actor.js'

/** Leave this garage, or delete the login (0084). */
export const EXIT_KINDS = ['leave', 'delete'] as const
export type ExitKind = (typeof EXIT_KINDS)[number]

/** The staff login asks, with why in their words (3–500 characters, as the CHECK). */
export const requestExitSchema = z
  .object({
    kind: z.enum(EXIT_KINDS),
    reason: z.string().trim().min(3, 'Say why, in a few words').max(500),
  })
  .strict()

/** The person takes back their open request of this kind. */
export const cancelExitSchema = z.object({ kind: z.enum(EXIT_KINDS) }).strict()

/** Admin: Approve signs with the session's name. */
export const approveExitSchema = z.object({ actorName: signedActorName }).strict()

/** Admin: Decline, with a short note the person reads word for word. */
export const declineExitSchema = z
  .object({
    note: z.string().trim().min(1, 'Write the person a short note.').max(500),
    actorName: signedActorName,
  })
  .strict()

export const requestIdParamSchema = z.object({ id: z.string().uuid() })
export const vendorIdParamSchema = z.object({ id: z.string().uuid() })

export type RequestExitInput = z.infer<typeof requestExitSchema>
export type DeclineExitInput = z.infer<typeof declineExitSchema>

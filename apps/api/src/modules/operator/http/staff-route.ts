import type { Endpoint, OperatorRole, ResponseInput } from '@mubinflow/contracts'
import type { z } from 'zod'
import { notFound, unauthenticated } from '../../../platform/errors.ts'
import type { Implement, PublicCtx, RequestInput } from '../../../platform/http.ts'
import { asStaff, type StaffCtx } from '../application/staff-context.ts'

type Any = Endpoint<z.ZodType, z.ZodType, z.ZodType, z.ZodType>

/** A venue's own server has no console: the seller works in the cloud. */
export const onlyInCloud = (nodeKind: 'cloud' | 'venue') => {
  if (nodeKind === 'venue') throw notFound('Page')
}

/** Endpoints of the console. The platform has checked that a member of staff is signed in. */
export function forStaff(implement: Implement) {
  return <E extends Any>(
    endpoint: E,
    handler: (
      ctx: StaffCtx,
      input: RequestInput<E>,
      http: Pick<PublicCtx, 'request' | 'reply'>,
    ) => Promise<ResponseInput<E>>,
  ) => {
    implement.public(endpoint, async ({ services, now, request, reply }, input, actor) => {
      onlyInCloud(services.config.nodeKind)
      if (!actor?.id) throw unauthenticated()
      const staff = {
        id: actor.id,
        name: actor.name,
        role: actor.data.staffRole as OperatorRole,
        sessionId: actor.sessionId,
        resellerId: (actor.data.resellerId as string | null) ?? null,
      }
      return asStaff(services, now, staff, (ctx) => handler(ctx, input, { request, reply }))
    })
  }
}

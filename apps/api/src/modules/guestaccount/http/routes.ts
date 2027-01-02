import { guestAccountApi as api } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import { readAccount, saveAccount, signOut } from '../application/account.ts'
import { sendCode, signIn } from '../application/sign-in.ts'
import { atVenue } from '../application/venue.ts'

export function guestAccountRoutes(implement: Implement): void {
  implement.public(api.sendCode, (ctx, { params, body }) =>
    atVenue(ctx, params.slug, (c) => sendCode(c, body)),
  )
  implement.public(api.signIn, (ctx, { params, body }) => atVenue(ctx, params.slug, (c) => signIn(c, body)))
  implement.public(api.read, (ctx, { params, body }) =>
    atVenue(ctx, params.slug, (c) => readAccount(c, body.session)),
  )
  implement.public(api.save, (ctx, { params, body }) =>
    atVenue(ctx, params.slug, (c) => saveAccount(c, body)),
  )
  implement.public(api.signOut, (ctx, { params, body }) => atVenue(ctx, params.slug, (c) => signOut(c, body)))
}

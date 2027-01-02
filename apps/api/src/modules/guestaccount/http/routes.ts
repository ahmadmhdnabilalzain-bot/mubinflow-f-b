import { guestAccountApi as api } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import {
  downloadData,
  eraseData,
  readAccount,
  readPrefill,
  saveAccount,
  saveAllergies,
  signOut,
} from '../application/account.ts'
import { sendCode, signIn } from '../application/sign-in.ts'
import { atSignedInBranch, atVenue } from '../application/venue.ts'

export function guestAccountRoutes(implement: Implement): void {
  implement.public(api.prefill, (ctx, { params, body }) =>
    atSignedInBranch(ctx, body.session, params.branchId, (c) => readPrefill(c, body.session)),
  )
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
  implement.public(api.download, (ctx, { params, body }) =>
    atVenue(ctx, params.slug, (c) => downloadData(c, body.session)),
  )
  implement.public(api.erase, (ctx, { params, body }) =>
    atVenue(ctx, params.slug, (c) => eraseData(c, body.session)),
  )
  implement.public(api.allergies, (ctx, { params, body }) =>
    atVenue(ctx, params.slug, (c) => saveAllergies(c, body)),
  )
  implement.public(api.signOut, (ctx, { params, body }) => atVenue(ctx, params.slug, (c) => signOut(c, body)))
}

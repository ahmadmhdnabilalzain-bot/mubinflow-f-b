import type { BodyOf, GuestAppInfo, guestOrderingApi } from '@mubinflow/contracts'
import { CONSENT_WORDING } from '@mubinflow/contracts'
import { brandStyle } from '@mubinflow/core'
import { z } from 'zod'
import { SYSTEM_ACTOR } from '../../../../platform/actor.ts'
import type { Ctx } from '../../../../platform/context.ts'
import { withSystem } from '../../../../platform/db.ts'
import { conflict } from '../../../../platform/errors.ts'
import { runAs } from '../../../../platform/http.ts'
import { serverKeys } from '../../../../platform/notices/push-key.ts'
import type { Services } from '../../../../platform/services.ts'
import { appOffersOpen, joinPath, subscribeApp, unsubscribeApp } from '../../../guests/index.ts'
import { getCompany } from '../../../identity/index.ts'
import { bookingPagePath } from '../../../reservations/index.ts'
import type { AppIdentity } from '../../domain/guest-app.ts'
import { guestBrand } from './brand.ts'
import { peekVisit, visitData } from './visit.ts'

const PLAIN = '#0e6b56'

/** The name, colour and logo a branch's app wears. Null when there is no such branch. */
export async function appIdentity(
  services: Services,
  branchId: string,
): Promise<(AppIdentity & { logoFileId: string | null }) | null> {
  const branch = z.uuid().safeParse(branchId).success
    ? await withSystem(services.db, (tx) =>
        tx
          .selectFrom('identity.branch')
          .select('companyId')
          .where('id', '=', branchId)
          .where('deletedAt', 'is', null)
          .executeTakeFirst(),
      )
    : undefined
  if (!branch) return null
  return runAs(services, { companyId: branch.companyId, branchId, actor: SYSTEM_ACTOR }, async (ctx) => {
    const brand = await guestBrand(ctx, { channel: 'web' })
    return {
      name: brand?.name ?? (await getCompany(ctx)).name,
      nameAr: brand?.nameAr ?? null,
      // The same darkened colour the pages use, so that white text on it can be read.
      color: brandStyle(brand?.color)['--c-brand'] ?? PLAIN,
      logoFileId: brand?.logoFileId ?? null,
    }
  })
}

/** What the shop page needs to be an app: where its other pages are, and whether offers can be asked for. */
export async function appInfo(ctx: Ctx): Promise<GuestAppInfo> {
  return {
    bookingPath: await bookingPagePath(ctx),
    joinPath: await joinPath(ctx),
    offers: (await appOffersOpen(ctx))
      ? { publicKey: (await serverKeys(ctx.services)).publicKey, wording: CONSENT_WORDING.marketing }
      : null,
  }
}

export async function askForOffers(
  ctx: Ctx,
  input: BodyOf<typeof guestOrderingApi.appOffers>,
): Promise<{ ok: true }> {
  // Consent is a person's: only a guest who proved their number can give it.
  const guestId = (await peekVisit(ctx))?.guestId ?? visitData(ctx).guestId
  if (!guestId) throw conflict('guest_unknown', 'Confirm your phone number first')
  if (!(await appOffersOpen(ctx))) throw conflict('offers_off', 'Offers are not available here')
  await subscribeApp(ctx, guestId, { ...input.subscription, path: visitData(ctx).path }, input.language)
  return { ok: true }
}

export async function stopOffers(
  ctx: Ctx,
  input: BodyOf<typeof guestOrderingApi.stopAppOffers>,
): Promise<{ ok: true }> {
  await unsubscribeApp(ctx, input.endpoint, input.language)
  return { ok: true }
}

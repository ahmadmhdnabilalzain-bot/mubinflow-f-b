import { factsOf, type LibraryDish } from '@mubinflow/dish-library'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { listBranches } from '../../identity/index.ts'

/** Alcohol and shisha are offered only to companies with a branch licensed for them, and sold only there. */
export interface Licences {
  /** Open branches without the licence, which therefore do not offer such a dish. */
  withoutAlcohol: string[]
  withoutShisha: string[]
  alcohol: boolean
  shisha: boolean
}

export async function licencesOf(ctx: Ctx): Promise<Licences> {
  const open = (await listBranches(ctx)).filter((b) => b.status !== 'closed')
  // Neither is licensed anywhere in Sharjah, whatever a branch record says.
  const licensed = (pick: 'alcoholLicensed' | 'shishaLicensed') =>
    new Set(open.filter((b) => b.emirate !== 'SHJ' && b[pick]).map((b) => b.id))
  const alcohol = licensed('alcoholLicensed')
  const shisha = licensed('shishaLicensed')
  return {
    alcohol: alcohol.size > 0,
    shisha: shisha.size > 0,
    withoutAlcohol: open.filter((b) => !alcohol.has(b.id)).map((b) => b.id),
    withoutShisha: open.filter((b) => !shisha.has(b.id)).map((b) => b.id),
  }
}

export function mayOffer(licences: Licences, dish: LibraryDish): boolean {
  const { type } = factsOf(dish)
  return type === 'alcohol' ? licences.alcohol : type === 'shisha' ? licences.shisha : true
}

export function withoutLicence(licences: Licences, dish: LibraryDish): string[] {
  const { type } = factsOf(dish)
  return type === 'alcohol' ? licences.withoutAlcohol : type === 'shisha' ? licences.withoutShisha : []
}

export async function requireLicence(ctx: Ctx, dishes: readonly LibraryDish[]): Promise<void> {
  const licences = await licencesOf(ctx)
  const refused = dishes.find((d) => !mayOffer(licences, d))
  if (refused) {
    throw invalid('library_no_licence', `No branch is licensed to serve ${refused.name}`, {
      about: refused.name,
    })
  }
}

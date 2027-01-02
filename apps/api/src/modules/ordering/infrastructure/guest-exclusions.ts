import type { Ctx } from '../../../platform/context.ts'

/**
 * Items another module sells only its own way, such as a sunbed by booking a place: guests are not offered them from a
 * menu. The other module plugs in here, so that ordering does not have to know it.
 */
type NotFromMenu = (ctx: Ctx) => Promise<ReadonlySet<string>>

const sources: NotFromMenu[] = []

export const leaveOffGuestMenus = (source: NotFromMenu): void => {
  sources.push(source)
}

export async function offGuestMenus(ctx: Ctx): Promise<Set<string>> {
  const found = await Promise.all(sources.map((source) => source(ctx)))
  return new Set(found.flatMap((ids) => [...ids]))
}

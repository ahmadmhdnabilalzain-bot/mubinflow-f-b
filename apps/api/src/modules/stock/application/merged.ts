import type { Ctx } from '../../../platform/context.ts'

/** Which ingredient each joined one now means. A chain of joins is followed to its end. */
export async function mergedInto(ctx: Ctx): Promise<Map<string, string>> {
  const rows = await ctx.tx
    .selectFrom('stock.ingredient')
    .select(['id', 'mergedInto'])
    .where('mergedInto', 'is not', null)
    .execute()
  const direct = new Map(rows.map((r) => [r.id, r.mergedInto as string]))
  return new Map(
    [...direct.keys()].map((id) => {
      let to = id
      const seen = new Set<string>()
      for (let next = direct.get(to); next && !seen.has(next); next = direct.get(to)) {
        seen.add(to)
        to = next
      }
      return [id, to]
    }),
  )
}

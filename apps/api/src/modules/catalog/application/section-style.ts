import type { ShownSectionStyle, Subgroup } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { notFound } from '../../../platform/errors.ts'
import { blankToNull } from './shared.ts'

/** The columns of catalog.section that say how it is set out. */
export interface SectionStyleRow {
  note: string | null
  noteAr: string | null
  layout: string
  addGroupId: string | null
  pictureFileId: string | null
  featuredItemId: string | null
  subgroups: unknown
}

export type StyleInput = {
  [K in Exclude<keyof SectionStyleRow, 'subgroups'>]?:
    | (K extends 'layout' ? string : SectionStyleRow[K])
    | undefined
} & { subgroups?: Subgroup[] | undefined }

export const styleOf = (row: SectionStyleRow) => ({
  note: row.note,
  noteAr: row.noteAr,
  layout: row.layout as 'list' | 'grid' | 'framed',
  addGroupId: row.addGroupId,
  pictureFileId: row.pictureFileId,
  featuredItemId: row.featuredItemId,
  subgroups: row.subgroups as Subgroup[],
})

/** What to write: a field left out stays as it is. */
export function styleColumns(input: StyleInput) {
  return {
    ...(input.note === undefined ? {} : { note: blankToNull(input.note) }),
    ...(input.noteAr === undefined ? {} : { noteAr: blankToNull(input.noteAr) }),
    ...(input.layout === undefined ? {} : { layout: input.layout as 'list' | 'grid' | 'framed' }),
    ...(input.addGroupId === undefined ? {} : { addGroupId: input.addGroupId }),
    ...(input.pictureFileId === undefined ? {} : { pictureFileId: input.pictureFileId }),
    ...(input.featuredItemId === undefined ? {} : { featuredItemId: input.featuredItemId }),
    ...(input.subgroups === undefined ? {} : { subgroups: json(input.subgroups) }),
  }
}

export async function assertStyleReferences(ctx: Ctx, input: StyleInput): Promise<void> {
  if (input.addGroupId) {
    const group = await ctx.tx
      .selectFrom('catalog.optionGroup')
      .select('id')
      .where('id', '=', input.addGroupId)
      .executeTakeFirst()
    if (!group) throw notFound('Option group')
  }
  if (input.featuredItemId) {
    const item = await ctx.tx
      .selectFrom('catalog.item')
      .select('id')
      .where('id', '=', input.featuredItemId)
      .executeTakeFirst()
    if (!item) throw notFound('Item')
  }
}

/** For guests and paper: only what was set, with the choices told once written out. */
export async function shownStyles(
  ctx: Ctx,
  sections: readonly (SectionStyleRow & { id: string })[],
): Promise<Map<string, ShownSectionStyle>> {
  const groups = [...new Set(sections.flatMap((s) => s.addGroupId ?? []))]
  const options =
    groups.length === 0
      ? []
      : await ctx.tx
          .selectFrom('catalog.option')
          .select(['groupId', 'name', 'nameAr', 'priceFils'])
          .where('groupId', 'in', groups)
          .where('status', '=', 'active')
          .orderBy('position')
          .execute()
  const adds = Map.groupBy(options, (o) => o.groupId)
  return new Map(
    sections.map((s) => {
      const told = (adds.get(s.addGroupId ?? '') ?? []).map(({ groupId: _, ...o }) => o)
      return [
        s.id,
        {
          ...(s.note ? { note: s.note } : {}),
          ...(s.noteAr ? { noteAr: s.noteAr } : {}),
          ...(s.layout === 'list' ? {} : { layout: s.layout as 'grid' | 'framed' }),
          ...(told.length > 0 ? { adds: told } : {}),
          ...(s.pictureFileId ? { pictureFileId: s.pictureFileId } : {}),
          ...(s.featuredItemId ? { featuredItemId: s.featuredItemId } : {}),
          ...((s.subgroups as Subgroup[]).length > 0 ? { subgroups: s.subgroups as Subgroup[] } : {}),
        },
      ]
    }),
  )
}

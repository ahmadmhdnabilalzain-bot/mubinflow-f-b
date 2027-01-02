import { GroupInput, IMPORT_FIELDS, type ImportField, type ItemDetail } from '@mubinflow/contracts'
import type { Ctx } from '../../../../platform/context.ts'
import {
  archiveGroup,
  createMenu,
  getItem,
  importItems,
  listGroups,
  listMenus,
  saveGroup,
  setItemStatus,
  setMenuStatus,
  updateItem,
} from '../../../catalog/index.ts'
import { listBrands } from '../../../identity/index.ts'
import { type CellGroup, knownAnswer, readGroups, signature } from '../../domain/options.ts'
import { same } from '../../domain/parse.ts'
import type { Importer, Written } from './types.ts'

const isField = (key: string): key is ImportField => (IMPORT_FIELDS as readonly string[]).includes(key)

/** Gives dishes their sizes, choices and extras, using a question that is there already when it is the same. */
async function questionsOf(ctx: Ctx, written: Written[]) {
  const known = new Map(
    (await listGroups(ctx)).map((g) => [
      signature({
        kind: g.kind,
        name: g.name,
        options: g.options.map((o) => ({ name: o.name, fils: o.priceFils })),
      }),
      g.id,
    ]),
  )
  async function groupFor(group: CellGroup): Promise<string> {
    const found = known.get(signature(group))
    if (found) return found
    const id = ctx.newId()
    const size = group.kind === 'size'
    await saveGroup(
      ctx,
      id,
      GroupInput.parse({
        kind: group.kind,
        name: group.name,
        nameAr: knownAnswer(group.name)?.nameAr ?? group.nameAr,
        min: group.kind === 'extra' ? 0 : 1,
        max: group.kind === 'extra' ? group.options.length : 1,
        options: group.options.map((o, i) => ({
          id: ctx.newId(),
          name: o.name,
          nameAr: knownAnswer(o.name)?.nameAr ?? null,
          priceFils: o.fils,
          // The usual answer is chosen already, so that the cashier taps once for most guests.
          isDefault:
            (size || same(group.name) === 'milk') && group.options.findIndex((x) => x.fils === 0) === i,
          maxQty: 1,
          addsAllergens: knownAnswer(o.name)?.adds ?? [],
          removesAllergens: [],
          removesTag: null,
          calories: null,
        })),
      }),
    )
    known.set(signature(group), id)
    written.push({ what: 'group', recordId: id, name: group.name, action: 'created' })
    return id
  }
  return {
    async ask(itemId: string, groups: CellGroup[]): Promise<void> {
      if (groups.length === 0) return
      const ids: string[] = []
      for (const group of groups) ids.push(await groupFor(group))
      const { id: _, status: __, version: ___, placements: ____, ...item } = await getItem(ctx, itemId)
      await updateItem(ctx, itemId, { ...item, groupIds: [...new Set([...item.groupIds, ...ids])] })
    },
  }
}

/** The menu goes through the catalog's own import, so a dish from here is checked like any other. */
export const menuImporter: Importer = {
  permission: 'catalog.manage_menu',

  async run(ctx, input) {
    const read = input.rows.map((cells) => readGroups(cells))
    const rows = input.rows.map((cells, i) => {
      // A row whose sizes cannot be read stays out as a whole, and keeps its place in the count.
      if (read[i]?.bad) return {}
      const row = Object.fromEntries(
        Object.entries(cells).filter(([key, value]) => isField(key) && value.trim()),
      )
      const base = read[i]?.basePriceFils
      return base === null || base === undefined ? row : { ...row, price: String(base / 100) }
    })
    const written: Written[] = []
    const menus = await listMenus(ctx)
    const chosen = menus.find((m) => m.id === input.menuId)
    const brandId = chosen?.brandId ?? (await listBrands(ctx))[0]?.id ?? ''
    let menuId = chosen?.id ?? null
    // Dishes with sections need a menu to stand on. A new one stays a draft until the owner has looked at it.
    if (!menuId && rows.some((r) => r.section)) {
      const made = await createMenu(ctx, {
        brandId,
        ...(input.fileName.startsWith('sample:')
          ? { name: 'Sample menu', nameAr: 'قائمة تجريبية' }
          : { name: 'Imported menu', nameAr: 'القائمة المستوردة' }),
        channels: [],
        branchIds: null,
        schedule: null,
      })
      menuId = made.id
      written.push({ what: 'menu', recordId: made.id, name: 'Imported menu', action: 'created' })
    }
    const questions = await questionsOf(ctx, written)
    const result = await importItems(
      ctx,
      { brandId, menuId, apply: true, rows },
      async ({ row, id, before }) => {
        // Before the dish is noted, so that undoing meets the dish first and then the question it asked.
        await questions.ask(id, read[row - 1]?.groups ?? [])
        written.push({
          what: 'item',
          recordId: id,
          name: rows[row - 1]?.name ?? before?.name ?? '',
          action: before ? 'updated' : 'created',
          data: before ? { before } : {},
        })
      },
    )
    // A menu made for rows that all failed would be an empty shell.
    const kept = written.some((w) => w.what === 'item') ? written : []
    const answered = result.rows.map((r) => {
      const bad = read[r.row - 1]?.bad
      const name = input.rows[r.row - 1]?.name ?? r.name
      return bad
        ? {
            row: r.row,
            name,
            action: 'skip' as const,
            problems: [{ field: bad, code: 'options_unreadable' }],
          }
        : r
    })
    return { rows: answered, written: kept }
  },

  async undo(ctx: Ctx, change) {
    if (change.what === 'group') {
      // A question that a dish from elsewhere asks by now stays.
      const group = (await listGroups(ctx)).find((g) => g.id === change.recordId)
      if (!group) return 'removed'
      if (group.usedBy > 0) return 'used'
      await archiveGroup(ctx, change.recordId)
      return 'removed'
    }
    if (change.what === 'menu') {
      await setMenuStatus(ctx, change.recordId, 'archived')
      return 'removed'
    }
    if (change.action === 'created') {
      // Archived and not deleted: what was sold keeps its name.
      await setItemStatus(ctx, change.recordId, 'archived')
      return 'removed'
    }
    const { id: _, status: __, version: ___, placements: ____, ...before } = change.data.before as ItemDetail
    await getItem(ctx, change.recordId)
    await updateItem(ctx, change.recordId, before)
    return 'restored'
  },
}

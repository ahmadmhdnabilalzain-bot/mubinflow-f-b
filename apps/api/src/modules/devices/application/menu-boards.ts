import type {
  MenuBoard,
  MenuBoardInput,
  MenuBoardItem,
  MenuBoardView,
  SellableMenu,
} from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { menuRules } from '@mubinflow/uae-rules'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { sellableMenu } from '../../catalog/index.ts'
import { getBranch, getCompany, listDevices } from '../../identity/index.ts'

const screensOf = async (ctx: Ctx) =>
  (await listDevices(ctx)).filter((device) => device.kind === 'menu_board')

async function boards(ctx: Ctx): Promise<MenuBoard[]> {
  const rows = await ctx.tx
    .selectFrom('devices.menuBoard')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .orderBy('name')
    .orderBy('id')
    .execute()
  const placed = await ctx.tx
    .selectFrom('devices.menuBoardScreen')
    .select(['boardId', 'deviceId'])
    .where('branchId', '=', ctx.branch)
    .orderBy('position')
    .execute()
  // A screen that was disconnected is no longer part of its board.
  const here = new Set((await screensOf(ctx)).map((device) => device.id))
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    channel: row.channel as MenuBoard['channel'],
    sectionIds: row.sectionIds,
    orientation: row.orientation as MenuBoard['orientation'],
    language: row.language as MenuBoard['language'],
    pageSeconds: row.pageSeconds,
    pictures: row.pictures,
    screens: placed.filter((p) => p.boardId === row.id && here.has(p.deviceId)).map((p) => p.deviceId),
  }))
}

const sectionsOf = (menu: SellableMenu) => menu.menus.flatMap((m) => m.sections)

export async function menuBoards(ctx: Ctx) {
  const eatingIn = await sellableMenu(ctx, { channel: 'waiter' })
  const takeaway = await sellableMenu(ctx, { channel: 'takeaway' })
  const sections = new Map(
    [...sectionsOf(eatingIn), ...sectionsOf(takeaway)].map((s) => [
      s.id,
      { id: s.id, name: s.name, nameAr: s.nameAr },
    ]),
  )
  return {
    boards: await boards(ctx),
    screens: (await screensOf(ctx)).map((d) => ({ id: d.id, name: d.name, paired: d.pairedAt !== null })),
    sections: [...sections.values()],
  }
}

export async function saveMenuBoard(ctx: Ctx, id: string, input: MenuBoardInput) {
  await ctx.lock(`devices.menu_boards:${ctx.branch}`)
  const screens = [...new Set(input.screens)]
  const known = new Set((await screensOf(ctx)).map((device) => device.id))
  if (screens.some((screen) => !known.has(screen))) {
    throw invalid('not_a_menu_screen', 'Choose screens that are connected as menu boards')
  }
  const { screens: _, sectionIds, ...values } = input
  const kept = { ...values, sectionIds: sql<string[]>`${sectionIds}::uuid[]` }
  const saved = await ctx.tx
    .insertInto('devices.menuBoard')
    .values({ id, companyId: ctx.companyId, branchId: ctx.branch, ...kept })
    .onConflict((c) => c.column('id').doUpdateSet(kept).where('devices.menuBoard.branchId', '=', ctx.branch))
    .returning('id')
    .executeTakeFirst()
  if (!saved) throw notFound('Menu board')
  // The screens leave whatever board they were on.
  await ctx.tx
    .deleteFrom('devices.menuBoardScreen')
    .where('branchId', '=', ctx.branch)
    .where((eb) =>
      eb.or([eb('boardId', '=', id), ...(screens.length ? [eb('deviceId', 'in', screens)] : [])]),
    )
    .execute()
  for (const [position, deviceId] of screens.entries()) {
    await ctx.tx
      .insertInto('devices.menuBoardScreen')
      .values({
        id: sql<string>`platform.stable_id(${ctx.companyId}::text, 'devices.menu_board_screen', ${ctx.branch}::text, ${deviceId}::text)`,
        companyId: ctx.companyId,
        branchId: ctx.branch,
        boardId: id,
        deviceId,
        position,
      })
      .onConflict((c) => c.doNothing())
      .execute()
  }
  await ctx.audit('devices.menu_board_saved', {
    entity: 'menu_board',
    entityId: id,
    details: { name: input.name },
  })
  await ctx.live('catalog')
  return { ok: true as const }
}

export async function removeMenuBoard(ctx: Ctx, id: string) {
  await ctx.tx
    .deleteFrom('devices.menuBoard')
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .execute()
  await ctx.audit('devices.menu_board_removed', { entity: 'menu_board', entityId: id })
  await ctx.live('catalog')
  return { ok: true as const }
}

/** What the screen that is asking shows now: prices of this minute and what has run out. */
export async function shownOnBoard(ctx: Ctx): Promise<MenuBoardView> {
  const deviceId = ctx.actor.deviceId
  const device = (await screensOf(ctx)).find((d) => d.id === deviceId)
  if (!device) throw notFound('Screen')
  const board = (await boards(ctx)).find((b) => b.screens.includes(device.id)) ?? null
  const company = await getCompany(ctx)
  const branch = await getBranch(ctx)
  const calories = menuRules(branch, localDate(ctx.now)).some((rule) => rule.requirement === 'calories')
  const shown: MenuBoardView = {
    board,
    position: board?.screens.indexOf(device.id) ?? 0,
    venueName: company.name,
    venueNameAr: company.legalNameAr,
    calories,
    sections: [],
  }
  if (!board) return shown
  const menu = await sellableMenu(ctx, { channel: board.channel })
  const items = new Map(menu.items.map((item) => [item.id, item]))
  const wanted = new Set(board.sectionIds)
  shown.sections = sectionsOf(menu)
    .filter((section) => wanted.size === 0 || wanted.has(section.id))
    .map((section) => ({
      id: section.id,
      name: section.name,
      nameAr: section.nameAr,
      items: section.itemIds.flatMap((itemId): MenuBoardItem[] => {
        const item = items.get(itemId)
        if (!item) return []
        return [
          {
            id: item.id,
            name: item.name,
            nameAr: item.nameAr,
            priceFils: item.priceFils,
            usualPriceFils: item.usualPriceFils,
            byWeight: item.soldBy === 'weight',
            soldOut: item.soldOut,
            calories: calories ? item.calories : null,
            pictureFileId: board.pictures ? item.imageFileId : null,
          },
        ]
      }),
    }))
  return shown
}

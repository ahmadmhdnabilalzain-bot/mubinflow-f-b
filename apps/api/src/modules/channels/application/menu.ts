/** The menu as one app sees it: our dishes, its prices, and what is left out. */
import {
  type AppMenu,
  type AppMenuItem,
  type BodyOf,
  type channelsApi,
  creditToShow,
  type OrderLineRequest,
} from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { menuPictures, sellableMenu } from '../../catalog/index.ts'
import { mayServe } from '../../compliance/index.ts'
import { appPrice } from '../domain/rules.ts'
import { queueReply } from './replies.ts'
import { type Account, account, stableId } from './shared.ts'

type Sellable = Awaited<ReturnType<typeof sellableMenu>>
type Item = Sellable['items'][number]

export interface Priced extends AppMenuItem {
  item: Item
}

export interface BuiltMenu {
  items: Priced[]
  byId: Map<string, Item>
}

/** Apps sell by the portion: nothing weighed and no open prices. */
export async function buildMenu(ctx: Ctx, app: Account): Promise<BuiltMenu> {
  const menu = await sellableMenu(ctx, { channel: 'aggregator' })
  const byId = new Map(menu.items.map((i) => [i.id, i]))
  const placed = new Map<string, { section: string; sectionAr: string | null }>()
  for (const section of menu.menus.flatMap((m) => m.sections)) {
    for (const id of section.itemIds) {
      if (!placed.has(id)) placed.set(id, { section: section.name, sectionAr: section.nameAr })
    }
  }
  const ids = [...placed.keys()].filter((id) => byId.get(id)?.soldBy === 'portion')
  const own = await ctx.tx.selectFrom('channels.menuItem').selectAll().where('appId', '=', app.id).execute()
  const settings = new Map(own.map((s) => [s.menuItemId, s]))
  const pictures = new Map((await menuPictures(ctx, ids)).map((p) => [p.menuItemId, p]))
  const serves = {
    alcohol: (await mayServe(ctx, { kind: 'alcohol', channel: 'aggregator' })).allowed,
    shisha: (await mayServe(ctx, { kind: 'shisha', channel: 'aggregator' })).allowed,
  }
  const items = ids.flatMap((id): Priced[] => {
    const item = byId.get(id)
    const where = placed.get(id)
    if (!item || !where) return []
    const setting = settings.get(id)
    const picture = pictures.get(id)
    const base = item.usualPriceFils ?? item.priceFils
    const price = setting?.priceFils ?? appPrice(base, app.pricing)
    const notAllowed =
      (item.containsAlcohol && !serves.alcohol) ||
      ((item.type === 'shisha' || item.prepArea === 'shisha') && !serves.shisha)
    const problems: AppMenuItem['problems'] = []
    if (!item.nameAr) problems.push('no_arabic_name')
    // A drawing from the dish library is not a photo of the dish. A licensed photo that asks for a credit cannot be
    // given to an app, which has nowhere to show one.
    const credit = picture ? creditToShow(picture.origin, picture.credit) : null
    if (!picture || picture.drawing) problems.push('no_picture')
    else if (picture.origin === 'ai') problems.push('ai_picture')
    else if (credit) problems.push('picture_needs_credit')
    if (price === 0) problems.push('no_price')
    const options: AppMenuItem['options'] = [
      ...item.groups.flatMap((group) =>
        group.options.map((o) => ({
          optionId: o.id,
          group: group.name,
          name: o.name,
          nameAr: o.nameAr,
          priceFils: appPrice(o.priceFils, app.pricing),
          required: group.min > 0,
          isDefault: o.isDefault,
          soldOut: o.soldOut,
        })),
      ),
      // The dishes to pick in a set menu are offered as options, as the apps do.
      ...item.comboSteps.flatMap((step) =>
        step.choices.flatMap((choice, i) => {
          const dish = byId.get(choice.itemId)
          if (!dish) return []
          return [
            {
              optionId: dish.id,
              group: step.name,
              name: dish.name,
              nameAr: dish.nameAr,
              priceFils: appPrice(choice.surchargeFils, app.pricing),
              required: step.min > 0,
              isDefault: i === 0,
              soldOut: dish.soldOut,
            },
          ]
        }),
      ),
    ]
    return [
      {
        item,
        menuItemId: id,
        name: item.name,
        nameAr: item.nameAr,
        ...where,
        basePriceFils: base,
        priceFils: price,
        ownPriceFils: setting?.priceFils ?? null,
        leftOut: setting?.leftOut ?? false,
        notAllowed,
        soldOut: item.soldOut || item.remaining === 0,
        // Nothing made by AI, drawn by us or owing a credit is given to an app.
        pictureFileId:
          picture && !picture.drawing && picture.origin !== 'ai' && !credit ? picture.fileId : null,
        allergens: item.allergens,
        problems,
        options,
      },
    ]
  })
  return { items, byId }
}

export const onApp = (items: readonly Priced[]) => items.filter((i) => !i.leftOut && !i.notAllowed)

/**
 * A dish with the chosen options and set dishes as ordering wants it. Anything required that was not chosen gets the
 * usual choice.
 */
export function lineFor(
  menu: BuiltMenu,
  menuItemId: string,
  optionIds: readonly string[],
): { request: Pick<OrderLineRequest, 'menuItemId' | 'options' | 'choices'>; unitFils: number } | null {
  const entry = menu.items.find((i) => i.menuItemId === menuItemId)
  if (!entry) return null
  const { item } = entry
  const options: { optionId: string; qty: number }[] = []
  let extra = 0
  const priceOf = (id: string) => entry.options.find((o) => o.optionId === id)?.priceFils ?? 0
  const pickedFrom = (ids: readonly string[], min: number, usual: readonly string[]) => {
    const picked = optionIds.filter((id) => ids.includes(id))
    return picked.length >= min
      ? picked
      : [...picked, ...usual.filter((id) => !picked.includes(id))].slice(0, Math.max(min, picked.length))
  }
  for (const group of item.groups) {
    const all = group.options.map((o) => o.id)
    const usual = [...group.options]
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
      .map((o) => o.id)
    for (const id of pickedFrom(all, group.min, usual)) {
      options.push({ optionId: id, qty: 1 })
      extra += priceOf(id)
    }
  }
  const choices: NonNullable<OrderLineRequest['choices']> = []
  for (const step of item.comboSteps) {
    const all = step.choices.map((c) => c.itemId)
    for (const id of pickedFrom(all, step.min, all)) {
      const dish = menu.byId.get(id)
      // A dish inside a set comes as it usually does.
      const usual = (dish?.groups ?? []).flatMap((g) =>
        [...g.options]
          .sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
          .slice(0, g.min)
          .map((o) => ({ optionId: o.id, qty: 1 })),
      )
      choices.push({ stepId: step.id, menuItemId: id, options: usual })
      extra += priceOf(id)
    }
  }
  return { request: { menuItemId, options, choices }, unitFils: entry.priceFils + extra }
}

export async function menuView(ctx: Ctx, appId: string): Promise<AppMenu> {
  const app = await account(ctx, appId)
  const { items } = await buildMenu(ctx, app)
  const unmatched = await ctx.tx
    .selectFrom('channels.itemMatch')
    .select(['externalId', 'externalName'])
    .where('appId', '=', appId)
    .where('menuItemId', 'is', null)
    .orderBy('externalName')
    .execute()
  const matched = await ctx.tx
    .selectFrom('channels.itemMatch')
    .select(['externalId', 'externalName', 'menuItemId'])
    .where('appId', '=', appId)
    .where('menuItemId', 'is not', null)
    .orderBy('externalName')
    .execute()
  const dishes = new Map(items.map((i) => [i.menuItemId, i.name]))
  const seen = await ctx.tx
    .selectFrom('channels.appSeen')
    .select('menuSentAt')
    .where('appId', '=', appId)
    .executeTakeFirst()
  return {
    items: items.map(({ item: _item, ...rest }) => rest),
    unmatched: unmatched.map((u) => ({ externalId: u.externalId, name: u.externalName })),
    // A match to something no longer on the menu says nothing any more.
    matches: matched.flatMap((u) => {
      const dish = dishes.get(u.menuItemId as string)
      return dish
        ? [{ externalId: u.externalId, name: u.externalName, menuItemId: u.menuItemId as string, dish }]
        : []
    }),
    sentAt: seen?.menuSentAt ?? null,
  }
}

export async function setMenuItem(
  ctx: Ctx,
  appId: string,
  itemId: string,
  body: BodyOf<typeof channelsApi.setMenuItem>,
): Promise<void> {
  const app = await account(ctx, appId)
  const { items } = await buildMenu(ctx, app)
  const entry = items.find((i) => i.menuItemId === itemId)
  if (!entry) throw notFound('Menu item')
  await ctx.tx
    .insertInto('channels.menuItem')
    .values({
      id: await stableId(ctx, 'item', appId, itemId),
      companyId: ctx.companyId,
      branchId: app.branchId,
      appId,
      menuItemId: itemId,
      leftOut: body.leftOut,
      priceFils: body.priceFils,
    })
    .onConflict((c) =>
      c.columns(['appId', 'menuItemId']).doUpdateSet({ leftOut: body.leftOut, priceFils: body.priceFils }),
    )
    .execute()
  await ctx.audit('channels.item_changed', {
    entity: 'delivery_app',
    entityId: appId,
    details: { app: app.name, name: entry.name, leftOut: body.leftOut, priceFils: body.priceFils },
  })
  await ctx.live('channels')
}

export async function sendMenu(ctx: Ctx, appId: string): Promise<void> {
  const app = await account(ctx, appId)
  if (app.mode !== 'test') throw invalid('app_by_hand', 'This app takes the menu through its own website')
  const { items } = await buildMenu(ctx, app)
  const site = ctx.services.guestUrl()
  const content = {
    items: onApp(items).map((i) => ({
      // Our own id is the number the app sends back with an order.
      sku: i.menuItemId,
      name: i.name,
      nameAr: i.nameAr,
      section: i.section,
      priceFils: i.priceFils,
      picture: i.pictureFileId ? `${site}/api/files/${i.pictureFileId}?w=1280&crop=app` : null,
      allergens: i.allergens,
      soldOut: i.soldOut,
      options: i.options.map((o) => ({
        sku: o.optionId,
        group: o.group,
        name: o.name,
        priceFils: o.priceFils,
      })),
    })),
  }
  await queueReply(ctx, app, 'menu', ctx.now.toISOString(), content)
  await ctx.tx
    .insertInto('channels.appSeen')
    .values({
      id: await stableId(ctx, 'seen', appId),
      companyId: ctx.companyId,
      branchId: app.branchId,
      appId,
      menuSentAt: ctx.now.toISOString(),
    })
    .onConflict((c) => c.column('id').doUpdateSet({ menuSentAt: ctx.now.toISOString() }))
    .execute()
  await ctx.audit('channels.menu_sent', {
    entity: 'delivery_app',
    entityId: appId,
    details: { app: app.name, items: content.items.length },
  })
}

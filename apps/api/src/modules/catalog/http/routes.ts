import { catalogApi as api } from '@mubinflow/contracts'
import { ALLERGENS, localDate } from '@mubinflow/core'
import { mandatoryAllergens } from '@mubinflow/uae-rules'
import type { Implement } from '../../../platform/http.ts'
import { availabilityBoard, getSettings, saveSettings, setAvailability } from '../application/availability.ts'
import { branchMenu, freedoms, saveBranchItem, saveFreedom } from '../application/branch-menu.ts'
import { dayPrices, setDayPrice } from '../application/day-prices.ts'
import { archiveGroup, listGroups, saveGroup } from '../application/groups.ts'
import { importItems } from '../application/import.ts'
import { itemIndex } from '../application/item-index.ts'
import { copyItem, createItem, getItem, itemRows, setItemStatus, updateItem } from '../application/items.ts'
import * as itemsEdit from '../application/items-edit.ts'
import * as made from '../application/made-pictures.ts'
import { applyMenuReading, menuReading, readMenu } from '../application/menu-reading.ts'
import { menuStyle, saveMenuStyle } from '../application/menu-style.ts'
import * as menus from '../application/menus.ts'
import * as prices from '../application/prices.ts'
import { printableMenu } from '../application/print.ts'
import * as promotions from '../application/promotions.ts'
import { sellableMenu } from '../application/sellable-menu.ts'
import { agreeGone, setNeverFollow, stockFollow } from '../application/stock-follow.ts'
import * as translated from '../application/translations.ts'
import { saveUpsell, upsells } from '../application/upsells.ts'
import * as versions from '../application/versions.ts'
import { confirmDishes, waitingDishes } from '../application/waiting.ts'

export function catalogRoutes(implement: Implement): void {
  implement(api.branchFreedoms, (ctx) => freedoms(ctx))
  implement(api.saveBranchFreedom, (ctx, { body }) => saveFreedom(ctx, body))
  implement(api.branchMenu, (ctx) => branchMenu(ctx))
  implement(api.saveBranchItem, (ctx, { params, body }) => saveBranchItem(ctx, params.id, body))
  implement(api.itemIndex, itemIndex)
  implement(api.madePictures, (ctx) => made.madePictures(ctx))
  implement(api.saveMadePictures, (ctx, { body }) => made.saveMadePictures(ctx, body))
  implement(api.makePictures, (ctx, { body }) => made.queuePictures(ctx, body.itemIds))
  implement(api.improvePicture, (ctx, { params }) => made.queueImprovement(ctx, params.id))
  implement(api.approvePicture, (ctx, { params, body }) => made.approvePicture(ctx, params.id, body.fileId))
  implement(api.refusePicture, (ctx, { params }) => made.refusePicture(ctx, params.id))
  implement(api.translationSettings, (ctx) => translated.translationSettings(ctx))
  implement(api.saveTranslationSettings, (ctx, { body }) => translated.saveTranslationSettings(ctx, body))
  implement(api.translations, (ctx, { query }) => translated.translations(ctx, query.lang))
  implement(api.saveTranslations, (ctx, { body }) => translated.saveTranslations(ctx, body))
  implement(api.draftTranslations, (ctx, { body }) => translated.draftTranslations(ctx, body.lang))
  implement(api.translationJob, (ctx, { params }) => translated.translationJob(ctx, params.id))
  implement(api.approveTranslations, (ctx, { body }) => translated.approveTranslations(ctx, body))
  implement(api.stockFollow, (ctx) => stockFollow(ctx))
  implement(api.answerStockFollow, async (ctx, { body }) => {
    const target = { itemId: body.itemId ?? null, optionId: body.optionId ?? null }
    if (body.out) await agreeGone(ctx, target)
    else await setAvailability(ctx, { ...target, action: 'available', for: 'today' })
    return { ok: true as const }
  })
  implement(api.neverFollowStock, (ctx, { params, body }) => setNeverFollow(ctx, params.id, body.never))
  implement(api.sellableMenu, (ctx, { query }) => sellableMenu(ctx, query))

  implement(api.listMenus, (ctx) => menus.listMenus(ctx))
  implement(api.getMenu, (ctx, { params }) => menus.getMenu(ctx, params.id))
  implement(api.createMenu, (ctx, { body }) => menus.createMenu(ctx, body))
  implement(api.updateMenu, (ctx, { params, body }) => menus.updateMenu(ctx, params.id, body))
  implement(api.copyMenu, (ctx, { params }) => menus.copyMenu(ctx, params.id))
  implement(api.publishMenu, (ctx, { params }) => menus.publishMenu(ctx, params.id))
  implement(api.menuChanges, (ctx, { params }) => versions.menuChanges(ctx, params.id))
  implement(api.menuVersions, (ctx, { params }) => versions.listVersions(ctx, params.id))
  implement(api.restoreVersion, (ctx, { params }) =>
    versions.restoreVersion(ctx, params.id, params.versionId),
  )
  implement(api.editItems, (ctx, { body }) => itemsEdit.editItems(ctx, body))
  implement(api.plannedChanges, (ctx) => itemsEdit.listPlanned(ctx))
  implement(api.cancelPlanned, (ctx, { params }) => itemsEdit.cancelPlanned(ctx, params.id))
  implement(api.unpublishMenu, (ctx, { params }) => menus.setMenuStatus(ctx, params.id, 'draft'))
  implement(api.archiveMenu, (ctx, { params }) => menus.setMenuStatus(ctx, params.id, 'archived'))
  implement(api.reorderMenus, (ctx, { body }) => menus.reorderMenus(ctx, body.ids))
  implement(api.checkMenu, (ctx, { params }) => menus.checkOneMenu(ctx, params.id))
  implement(api.upsells, (ctx) => upsells(ctx))
  implement(api.saveUpsell, (ctx, { params, body }) => saveUpsell(ctx, params.id, body))
  implement(api.createSection, (ctx, { params, body }) => menus.createSection(ctx, params.id, body))
  implement(api.updateSection, (ctx, { params, body }) => menus.updateSection(ctx, params.id, body))
  implement(api.deleteSection, (ctx, { params }) => menus.deleteSection(ctx, params.id))
  implement(api.reorderSections, (ctx, { params, body }) => menus.reorderSections(ctx, params.id, body.ids))
  implement(api.addToSection, (ctx, { params, body }) => menus.addToSection(ctx, params.id, body.itemIds))
  implement(api.removeFromSection, (ctx, { params, body }) =>
    menus.removeFromSection(ctx, params.id, body.itemId),
  )
  implement(api.reorderItems, (ctx, { params, body }) => menus.reorderItems(ctx, params.id, body.ids))

  implement(api.listItems, (ctx) => itemRows(ctx))
  implement(api.getItem, (ctx, { params }) => getItem(ctx, params.id))
  implement(api.createItem, (ctx, { body }) => createItem(ctx, body))
  implement(api.updateItem, (ctx, { params, body }) => updateItem(ctx, params.id, body))
  implement(api.copyItem, (ctx, { params }) => copyItem(ctx, params.id))
  implement(api.archiveItem, (ctx, { params }) => setItemStatus(ctx, params.id, 'archived'))
  implement(api.restoreItem, (ctx, { params }) => setItemStatus(ctx, params.id, 'active'))

  implement(api.listGroups, (ctx) => listGroups(ctx))
  implement(api.saveGroup, (ctx, { params, body }) => saveGroup(ctx, params.id, body))
  implement(api.archiveGroup, (ctx, { params }) => archiveGroup(ctx, params.id))

  implement(api.listPriceRules, (ctx) => prices.listPriceRules(ctx))
  implement(api.savePriceRule, (ctx, { params, body }) => prices.savePriceRule(ctx, params.id, body))
  implement(api.archivePriceRule, (ctx, { params }) => prices.archivePriceRule(ctx, params.id))
  implement(api.listPromotions, (ctx) => promotions.listPromotions(ctx))
  implement(api.savePromotion, (ctx, { params, body }) => promotions.savePromotion(ctx, params.id, body))
  implement(api.archivePromotion, (ctx, { params }) => promotions.archivePromotion(ctx, params.id))
  implement(api.previewPrices, (ctx, { body }) => prices.previewPrices(ctx, body))
  implement(api.applyPrices, (ctx, { body }) => prices.applyPrices(ctx, body.change, body.expected))
  implement(api.priceHistory, (ctx, { query }) => prices.priceHistory(ctx, query.itemId))

  implement(api.availability, (ctx) => availabilityBoard(ctx))
  implement(api.setAvailability, (ctx, { body }) => setAvailability(ctx, body))
  implement(api.allergenRules, async (ctx) => {
    const mandatory = mandatoryAllergens(localDate(ctx.now))
    return { mandatory, other: ALLERGENS.filter((a) => !mandatory.includes(a)) }
  })
  implement(api.menuStyle, (ctx) => menuStyle(ctx))
  implement(api.saveMenuStyle, (ctx, { body }) => saveMenuStyle(ctx, body))
  implement(api.dayPrices, (ctx) => dayPrices(ctx))
  implement(api.setDayPrice, (ctx, { body }) => setDayPrice(ctx, body))
  implement(api.getSettings, (ctx) => getSettings(ctx))
  implement(api.saveSettings, (ctx, { body }) => saveSettings(ctx, body))

  implement(api.waitingDishes, (ctx) => waitingDishes(ctx))
  implement(api.confirmDishes, (ctx, { body }) => confirmDishes(ctx, body.ids))
  implement(api.importItems, (ctx, { body }) => importItems(ctx, body))
  implement(api.readMenu, (ctx, { body }) => readMenu(ctx, body.fileId))
  implement(api.menuReading, (ctx, { params }) => menuReading(ctx, params.id))
  implement(api.applyMenuReading, (ctx, { params, body }) => applyMenuReading(ctx, params.id, body))
  implement(api.printableMenu, (ctx, { params }) => printableMenu(ctx, params.id))
}

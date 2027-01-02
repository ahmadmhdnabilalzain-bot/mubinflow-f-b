import type { AppModule } from '../../platform/module.ts'
import { on } from '../../platform/module.ts'
import { describeCatalogApprovals } from './application/approval-subjects.ts'
import { endExpired } from './application/availability.ts'
import { applyDueChanges } from './application/items-edit.ts'
import { noteStock } from './application/stock-follow.ts'
import { catalogRoutes } from './http/routes.ts'

export { allergensNow, type OrderedDish } from './application/allergens-now.ts'
/** The only file other modules may import from catalog. */
export {
  type PortionLine,
  returnPortions,
  setAvailability,
  takePortions,
} from './application/availability.ts'
export { childrenDishes } from './application/children.ts'
export { friedDishes } from './application/fried.ts'
export { addLibraryItem, libraryItems, lockMenus } from './application/from-library.ts'
export { archiveGroup, listGroups, saveGroup } from './application/groups.ts'
export { ensureHouseItems, type HouseItem } from './application/house-items.ts'
export { importItems } from './application/import.ts'
export {
  alcoholicItems,
  barcodeOfItem,
  calorieMethods,
  itemByBarcode,
  itemIndex,
} from './application/item-index.ts'
export {
  bareLibraryItems,
  clearHealthyApproval,
  getItem,
  setItemPicture,
  setItemStatus,
  updateItem,
} from './application/items.ts'
export { editItems } from './application/items-edit.ts'
export { pictureService } from './application/made-pictures.ts'
export { menuStyle } from './application/menu-style.ts'
export { createMenu, listMenus, publishMenu, setMenuStatus } from './application/menus.ts'
export { type MenuPicture, menuPictures } from './application/pictures.ts'
export {
  applyPrices,
  archivePriceRule,
  previewPrices,
  priceHistory,
  savePriceRule,
} from './application/prices.ts'
export {
  addOrderCode,
  couponByCode,
  type OfferDiscount,
  type OfferLine,
  offerDiscountIds,
  offersFor,
  offersMayMatter,
  recordUses,
  singleDrinksHere,
} from './application/promotions.ts'
export { marksOfItems } from './application/recipe-marks.ts'
export {
  type ResolvedLine,
  type ResolvedOption,
  type ResolvedPart,
  resolveLines,
} from './application/resolve-lines.ts'
export { sellableMenu } from './application/sellable-menu.ts'
export { setStockAllergens } from './application/stock-allergens.ts'
export { followsStock } from './application/stock-follow.ts'
export { approvedTranslations } from './application/translations.ts'
export { type HouseStyle, picturePrompt, STYLE_VERSION } from './domain/house-style.ts'
export { type LineRequest, lineAmount } from './domain/selection.ts'
export { makePictures, type PictureProvider, setImageFetch } from './infrastructure/image-maker.ts'
export { setTranslator, type Translator } from './infrastructure/translator.ts'

describeCatalogApprovals()

export const catalogModule: AppModule = {
  name: 'catalog',
  routes: catalogRoutes,
  handlers: [
    on('stock.portions_changed', 'catalog.follow_stock', (ctx, payload, event) =>
      noteStock(ctx, payload.dishes, event.occurredAt),
    ),
  ],
  schedules: [
    { name: 'catalog.sold_out_ends', every: { minutes: 5 }, each: 'branch', run: endExpired },
    // The menu is the company's, so the change is made once, in the cloud.
    { name: 'catalog.planned_changes', every: { minutes: 1 }, each: 'company', run: applyDueChanges },
  ],
}

import { type AppModule, on } from '../../platform/module.ts'
import { useRecipeMarks } from '../../platform/recipe-marks.ts'
import { alertColdRisk } from './application/cold.ts'
import { askOwner, moveJoinedStock } from './application/decisions.ts'
import { dishMarks } from './application/dish-marks.ts'
import { alertLow } from './application/ingredients.ts'
import { levelsChanged, linkSoldAsBought, reportPortions } from './application/portions.ts'
import { onBatchBlocked, onBatchDisposed } from './application/recalls.ts'
import {
  alertExpiring,
  onBillPosted,
  onConsignmentReturned,
  onGoodsReceived,
  onLinesSent,
  onLineVoided,
  onPricesArrived,
  onSupplierCredit,
} from './application/sales.ts'
import { onTransfersArrived } from './application/transfers.ts'
import { stockRoutes } from './http/routes.ts'

useRecipeMarks(dishMarks)

/** The only file other modules may import from stock. */
export { assertStorable } from './application/apart.ts'
export { type DishRecipe, recipeAsOrdered } from './application/cards.ts'
export { type SaleCost, type SaleReturn, saleCostsFor } from './application/export.ts'
export {
  consignedUsedWorth,
  dailyUse,
  type ImportedIngredient,
  importRows,
  ingredientIndex,
  recentUse,
  saveIngredient,
  saveLevel,
  stockList,
  stockWorth,
  takeBackOpening,
  usedInRecipes,
} from './application/ingredients.ts'
export { type JobNeeds, jobCost, jobNeeds, useForJob } from './application/jobs.ts'
export {
  allergensOf,
  costOf,
  dishCosts,
  expectedCost,
  getRecipe,
  ingredientsOfDishes,
  saveRecipe,
} from './application/recipes.ts'
export { variance } from './application/reports.ts'
export { createTransfer, moveTransfer } from './application/transfers.ts'
export { recordUsage } from './application/usage.ts'
export { type CostChanges, type CostIf, costsIf } from './application/what-if.ts'

export const stockModule: AppModule = {
  name: 'stock',
  routes: stockRoutes,
  handlers: [
    on('stock.levels_changed', 'stock.work_out_portions', (ctx, event) =>
      reportPortions(ctx, event.ingredientIds),
    ),
    on('catalog.stock_follow_changed', 'stock.portions_for_menu', async (ctx) => {
      await linkSoldAsBought(ctx)
      await reportPortions(ctx, [])
    }),
    // A new thing delivered may be what a dish is sold as.
    on('purchasing.goods_received', 'stock.sold_as_bought', (ctx) => linkSoldAsBought(ctx)),
    // Stock that reached this server from another one changes its menu too.
    on('sync.rows_arrived', 'stock.portions_after_sync', async (ctx, event) => {
      if (['stock.movement', 'stock.recipe_version', 'platform.setting'].includes(event.table)) {
        await levelsChanged(ctx, [])
      }
    }),
    on('ordering.lines_sent', 'stock.deduct_on_send', (ctx, event) => onLinesSent(ctx, event)),
    on('ordering.line_voided', 'stock.return_on_void', (ctx, event, { id }) => onLineVoided(ctx, event, id)),
    on('purchasing.goods_received', 'stock.take_in_delivery', (ctx, event) => onGoodsReceived(ctx, event)),
    on('purchasing.consignment_returned', 'stock.consignment_returned', (ctx, event) =>
      onConsignmentReturned(ctx, event),
    ),
    on('purchasing.bill_posted', 'stock.price_from_bill', (ctx, event) => onBillPosted(ctx, event)),
    on('purchasing.supplier_credit_posted', 'stock.return_to_supplier', (ctx, event) =>
      onSupplierCredit(ctx, event),
    ),
    on('compliance.unit_too_warm', 'stock.cold_risk', (ctx, e) => alertColdRisk(ctx, e.equipmentId)),
    on('compliance.batch_blocked', 'stock.stop_using', (ctx, event) => onBatchBlocked(ctx, event, 'blocked')),
    on('compliance.batch_released', 'stock.use_again', (ctx, event) =>
      onBatchBlocked(ctx, event, 'released'),
    ),
    on('compliance.batch_disposed', 'stock.take_out_recalled', (ctx, event) => onBatchDisposed(ctx, event)),
    on('sync.rows_arrived', 'stock.average_prices', (ctx, event) => onPricesArrived(ctx, event)),
    on('sync.rows_arrived', 'stock.settle_transfers', (ctx, event) => onTransfersArrived(ctx, event)),
    on('sync.rows_arrived', 'stock.settle_joined', async (ctx, event) => {
      // A venue learns that two ingredients became one, and moves what it counted under the old name.
      if (event.table === 'stock.ingredient') await moveJoinedStock(ctx)
    }),
    on('sync.rows_arrived', 'stock.ask_owner', async (ctx, event) => {
      if (event.table === 'stock.ingredient' || event.table === 'stock.recipe_version') await askOwner(ctx)
    }),
  ],
  // Each branch on its own, so a venue warns its kitchen also when the line is down.
  schedules: [
    { name: 'stock.expiring', every: { day: '07:00' }, each: 'branch', run: alertExpiring },
    // A change set aside by sync announces nothing, so the cloud also looks for itself.
    { name: 'stock.decisions', every: { minutes: 15 }, each: 'company', run: askOwner },
    // One list, early enough to order the same day.
    { name: 'stock.low', every: { day: '09:00' }, each: 'branch', run: alertLow },
  ],
}
export { refuseUnderAge as refuseUnderAgeAlcohol } from './application/under-age.ts'

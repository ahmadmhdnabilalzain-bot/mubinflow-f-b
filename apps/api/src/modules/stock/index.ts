import { type AppModule, on } from '../../platform/module.ts'
import { onBatchBlocked, onBatchDisposed } from './application/recalls.ts'
import {
  alertExpiring,
  onBillPosted,
  onGoodsReceived,
  onLinesSent,
  onLineVoided,
  onPricesArrived,
  onSupplierCredit,
} from './application/sales.ts'
import { onTransfersArrived } from './application/transfers.ts'
import { stockRoutes } from './http/routes.ts'

/** The only file other modules may import from stock. */
export { type SaleCost, type SaleReturn, saleCostsFor } from './application/export.ts'
export {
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
export { allergensOf, costOf, expectedCost, getRecipe, saveRecipe } from './application/recipes.ts'
export { recordUsage } from './application/usage.ts'

export const stockModule: AppModule = {
  name: 'stock',
  routes: stockRoutes,
  handlers: [
    on('ordering.lines_sent', 'stock.deduct_on_send', (ctx, event) => onLinesSent(ctx, event)),
    on('ordering.line_voided', 'stock.return_on_void', (ctx, event, { id }) => onLineVoided(ctx, event, id)),
    on('purchasing.goods_received', 'stock.take_in_delivery', (ctx, event) => onGoodsReceived(ctx, event)),
    on('purchasing.bill_posted', 'stock.price_from_bill', (ctx, event) => onBillPosted(ctx, event)),
    on('purchasing.supplier_credit_posted', 'stock.return_to_supplier', (ctx, event) =>
      onSupplierCredit(ctx, event),
    ),
    on('compliance.batch_blocked', 'stock.stop_using', (ctx, event) => onBatchBlocked(ctx, event, 'blocked')),
    on('compliance.batch_released', 'stock.use_again', (ctx, event) =>
      onBatchBlocked(ctx, event, 'released'),
    ),
    on('compliance.batch_disposed', 'stock.take_out_recalled', (ctx, event) => onBatchDisposed(ctx, event)),
    on('sync.rows_arrived', 'stock.average_prices', (ctx, event) => onPricesArrived(ctx, event)),
    on('sync.rows_arrived', 'stock.settle_transfers', (ctx, event) => onTransfersArrived(ctx, event)),
  ],
  // Each branch on its own, so a venue warns its kitchen also when the line is down.
  schedules: [{ name: 'stock.expiring', every: { day: '07:00' }, each: 'branch', run: alertExpiring }],
}

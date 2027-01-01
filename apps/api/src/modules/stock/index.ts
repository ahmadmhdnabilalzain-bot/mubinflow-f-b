import { type AppModule, on } from '../../platform/module.ts'
import {
  alertExpiring,
  onBillPosted,
  onGoodsReceived,
  onLinesSent,
  onLineVoided,
  onSupplierCredit,
} from './application/sales.ts'
import { stockRoutes } from './http/routes.ts'

/** The only file other modules may import from stock. */
export { ingredientIndex, recentUse, stockList } from './application/ingredients.ts'
export { costOf, expectedCost } from './application/recipes.ts'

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
  ],
  schedules: [{ name: 'stock.expiring', every: { day: '07:00' }, run: alertExpiring }],
}

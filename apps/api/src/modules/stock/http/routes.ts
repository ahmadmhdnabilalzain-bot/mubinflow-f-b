import { stockApi as api } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import { alternatives } from '../application/alternatives.ts'
import { costingSettings } from '../application/book.ts'
import { coldReport, setUnitPlace } from '../application/cold.ts'
import * as counts from '../application/counts.ts'
import * as decisions from '../application/decisions.ts'
import * as ingredients from '../application/ingredients.ts'
import { portionChoices, portionReport, recordPortionCheck } from '../application/portion-checks.ts'
import { checkPrice } from '../application/price-check.ts'
import { priceShock } from '../application/price-shock.ts'
import * as cooks from '../application/recipe-book.ts'
import * as recipes from '../application/recipes.ts'
import { menuEngineering, variance } from '../application/reports.ts'
import * as substitutes from '../application/substitutes.ts'
import * as transfers from '../application/transfers.ts'
import * as usage from '../application/usage.ts'
import { useToday } from '../application/use-today.ts'
import { applyYield, recordYield, yieldBook } from '../application/yield.ts'

export function stockRoutes(implement: Implement): void {
  implement(api.list, (ctx) => ingredients.stockList(ctx))
  implement(api.detail, (ctx, { params }) => ingredients.ingredientDetail(ctx, params.id))
  implement(api.saveIngredient, (ctx, { params, body }) => ingredients.saveIngredient(ctx, params.id, body))
  implement(api.saveLevel, (ctx, { params, body }) => ingredients.saveLevel(ctx, params.id, body))
  implement(api.places, (ctx) => ingredients.listPlaces(ctx))
  implement(api.cold, (ctx) => coldReport(ctx))
  implement(api.setUnitPlace, async (ctx, { params, body }) => {
    await setUnitPlace(ctx, params.id, body.placeId)
    return { ok: true as const }
  })
  implement(api.savePlace, (ctx, { params, body }) => ingredients.savePlace(ctx, params.id, body))
  implement(api.importRows, (ctx, { body }) => ingredients.importRows(ctx, body.rows))

  implement(api.dishes, (ctx) => recipes.dishCosts(ctx))
  implement(api.recipe, (ctx, { params }) => recipes.getRecipe(ctx, params.kind, params.id))
  implement(api.recipeBook, (ctx) => cooks.recipeBook(ctx))
  implement(api.recipeBookPage, (ctx, { params }) => cooks.recipeBookPage(ctx, params.id))
  implement(api.yieldBook, (ctx, { params }) => yieldBook(ctx, params.id))
  implement(api.recordYield, (ctx, { params, body }) => recordYield(ctx, params.id, body))
  implement(api.applyYield, (ctx, { params, body }) => applyYield(ctx, params.id, body.usableBp))
  implement(api.saveRecipeSteps, (ctx, { params, body }) =>
    cooks.saveRecipeSteps(ctx, params.id, params.language, body.text),
  )
  implement(api.approveRecipe, (ctx, { params, body }) => cooks.approveRecipe(ctx, params.id, body.approved))
  implement(api.addRecipePhoto, (ctx, { params, body }) => cooks.addRecipePhoto(ctx, params.id, body.fileId))
  implement(api.removeRecipePhoto, (ctx, { params }) => cooks.removeRecipePhoto(ctx, params.id))
  implement(api.saveRecipe, (ctx, { params, body }) => recipes.saveRecipe(ctx, params.kind, params.id, body))
  implement(api.priceCheck, (ctx, { params, query }) =>
    checkPrice(ctx, { ingredientId: params.id, ...query }),
  )
  implement(api.withdrawRecipe, (ctx, { params, body }) =>
    recipes.withdrawRecipe(ctx, params.kind, params.id, body.effectiveFrom),
  )
  implement(api.priceShock, (ctx) => priceShock(ctx))
  implement(api.alternatives, (ctx, { params }) => alternatives(ctx, params.id))
  implement(api.substitutes, (ctx) => substitutes.listSubstitutes(ctx))
  implement(api.saveSubstitute, (ctx, { params, body }) => substitutes.saveSubstitute(ctx, params.id, body))
  implement(api.startSubstitute, (ctx, { params }) => substitutes.startSubstitute(ctx, params.id))
  implement(api.stopSubstitute, (ctx, { params }) => substitutes.stopSubstitute(ctx, params.id))
  implement(api.costing, (ctx) => costingSettings(ctx))
  implement(api.previewCosting, (ctx, { body }) => recipes.previewCosting(ctx, body.method))
  implement(api.saveCosting, (ctx, { body }) => recipes.saveCosting(ctx, body))

  implement(api.counts, (ctx) => counts.listCounts(ctx))
  implement(api.portionChoices, (ctx) => portionChoices(ctx))
  implement(api.recordPortionCheck, (ctx, { body }) => recordPortionCheck(ctx, body))
  implement(api.portionReport, (ctx) => portionReport(ctx))
  implement(api.useToday, (ctx) => useToday(ctx))
  implement(api.startCount, (ctx, { body }) => counts.startCount(ctx, body))
  implement(api.countSheet, (ctx, { params }) => counts.countSheet(ctx, params.id))
  implement(api.countLine, (ctx, { params, body }) => counts.enterLine(ctx, params.id, body))
  implement(api.arrangeShelf, (ctx, { body }) => counts.arrangeShelf(ctx, body.ingredientIds))
  implement(api.linkBarcode, (ctx, { params, body }) =>
    counts.linkBarcode(ctx, params.code, body.ingredientId),
  )
  implement(api.submitCount, (ctx, { params }) => counts.submitCount(ctx, params.id))
  implement(api.reviewCount, (ctx, { params }) => counts.reviewCount(ctx, params.id))
  implement(api.closeCount, (ctx, { params, body }) => counts.closeCount(ctx, params.id, body.action))

  implement(api.log, (ctx) => usage.recentLog(ctx))
  implement(api.recordUsage, (ctx, { body }) => usage.recordUsage(ctx, body))
  implement(api.produce, (ctx, { body }) => usage.produce(ctx, body))
  implement(api.choices, (ctx) => usage.choices(ctx))

  implement(api.transfers, (ctx) => transfers.listTransfers(ctx))
  implement(api.createTransfer, (ctx, { body }) => transfers.createTransfer(ctx, body))
  implement(api.moveTransfer, (ctx, { params, body }) =>
    transfers.moveTransfer(ctx, params.id, body.action, body.lines, {
      reason: body.reason,
      photoFileIds: body.photoFileIds,
    }),
  )

  implement(api.decisions, (ctx) => decisions.decisions(ctx))
  implement(api.decideRecipe, (ctx, { body }) => decisions.decideRecipe(ctx, body))
  implement(api.decideIngredient, (ctx, { body }) => decisions.decideIngredient(ctx, body))
  implement(api.joinIngredients, (ctx, { body }) => decisions.join(ctx, body))
  implement(api.movePlace, (ctx, { body }) => usage.movePlace(ctx, body))
  implement(api.variance, (ctx, { query }) => variance(ctx, query))
  implement(api.menuEngineering, (ctx, { query }) => menuEngineering(ctx, query))
}

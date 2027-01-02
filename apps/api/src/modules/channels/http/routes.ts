import { channelsApi as api } from '@mubinflow/contracts'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import { infoOf } from '../../../platform/connectors/connector.ts'
import { withSystem } from '../../../platform/db.ts'
import { notFound } from '../../../platform/errors.ts'
import type { Implement } from '../../../platform/http.ts'
import { runAs } from '../../../platform/http.ts'
import { addAdSpend, adSpend, reverseAdSpend } from '../application/ads.ts'
import { complaints, saveComplaint } from '../application/complaints.ts'
import * as couriers from '../application/couriers.ts'
import { dishProfit } from '../application/dish-profit.ts'
import * as work from '../application/driver-work.ts'
import * as drivers from '../application/drivers.ts'
import { menuView, sendMenu, setMenuItem } from '../application/menu.ts'
import * as orders from '../application/orders.ts'
import * as payouts from '../application/payouts.ts'
import * as setup from '../application/setup.ts'
import { courierCompanies } from '../infrastructure/riders/registry.ts'

const done = { ok: true as const }

export function channelsRoutes(implement: Implement): void {
  implement(api.apps, (ctx) => setup.listApps(ctx))
  implement(api.saveApp, async (ctx, { params, body }) => {
    await setup.saveApp(ctx, params.id, body)
    return done
  })
  implement(api.newWebhookSecret, (ctx, { params }) => setup.newSecret(ctx, params.id))
  implement(api.setStore, async (ctx, { params, body }) => {
    await setup.setStore(ctx, params.id, body.state, body.busyMinutes ?? null)
    return done
  })
  implement(api.menu, (ctx, { params }) => menuView(ctx, params.id))
  implement(api.setMenuItem, async (ctx, { params, body }) => {
    await setMenuItem(ctx, params.id, params.itemId, body)
    return done
  })
  implement(api.sendMenu, async (ctx, { params }) => {
    await sendMenu(ctx, params.id)
    return done
  })
  implement(api.match, async (ctx, { params, body }) => {
    await orders.matchItem(ctx, params.id, body.externalId, body.menuItemId)
    return done
  })
  implement(api.testOrder, async (ctx, { params }) => {
    await setup.testOrder(ctx, params.id)
    return done
  })

  implement(api.queue, (ctx) => orders.queue(ctx, (app) => setup.describe(ctx, app)))
  implement(api.typeOrder, (ctx, { body }) => orders.typeOrder(ctx, body))
  implement(api.accept, (ctx, { params, body }) => orders.accept(ctx, params.id, body))
  implement(api.reject, (ctx, { params, body }) => orders.reject(ctx, params.id, body.reason))
  implement(api.ready, (ctx, { params }) => orders.ready(ctx, params.id))
  implement(api.handOver, (ctx, { params }) => orders.handOver(ctx, params.id))
  implement(api.cancel, (ctx, { params, body }) => orders.cancelTyped(ctx, params.id, body))

  implement(api.accounts, (ctx) => payouts.accounts(ctx))
  implement(api.statements, (ctx) => payouts.statements(ctx))
  implement(api.readStatement, (ctx, { body }) => payouts.readStatement(ctx, body))
  implement(api.statement, (ctx, { params }) => payouts.statement(ctx, params.id))
  implement(api.removeStatement, async (ctx, { params }) => {
    await payouts.removeStatement(ctx, params.id)
    return done
  })
  implement(api.bookStatement, (ctx, { params }) => payouts.bookStatement(ctx, params.id))
  implement(api.acceptDifference, async (ctx, { params }) => {
    await payouts.acceptDifference(ctx, params.id)
    return done
  })
  implement(api.reverseSale, async (ctx, { params }) => {
    await payouts.reverseSale(ctx, params.id)
    return done
  })
  implement(api.adSpend, (ctx, { query }) => adSpend(ctx, query))
  implement(api.addAdSpend, async (ctx, { params, body }) => {
    await addAdSpend(ctx, params.id, body)
    return { ok: true as const }
  })
  implement(api.reverseAdSpend, async (ctx, { params }) => {
    await reverseAdSpend(ctx, params.id)
    return { ok: true as const }
  })
  implement(api.profit, (ctx, { query }) => payouts.profit(ctx, query))
  implement(api.dishProfit, (ctx, { query }) => dishProfit(ctx, query))

  implement(api.complaints, (ctx) => complaints(ctx))
  implement(api.saveComplaint, async (ctx, { params, body }) => {
    await saveComplaint(ctx, params.id, body)
    return done
  })
  implement(api.deliveries, (ctx) => drivers.board(ctx))
  implement(api.assign, async (ctx, { params, body }) => {
    await drivers.assign(ctx, params.id, body.driverId)
    return done
  })
  implement(api.courierCompanies, async () => courierCompanies.map(infoOf))
  implement(api.courierOffers, (ctx, { params }) => couriers.courierOffers(ctx, params.id))
  implement(api.bookBestCourier, (ctx, { params, body }) =>
    couriers.bookBestCourier(ctx, params.id, body.upToFils),
  )
  implement(api.courierRule, async (ctx) => ({ rule: await couriers.courierRule(ctx) }))
  implement(api.saveCourierRule, async (ctx, { body }) => {
    await couriers.saveCourierRule(ctx, body.rule)
    return done
  })
  implement(api.couriers, (ctx) => couriers.courierAccounts(ctx))
  implement(api.saveCourier, async (ctx, { params, body }) => {
    await couriers.saveCourier(ctx, params.id, body)
    return done
  })
  implement(api.courierQuote, (ctx, { params, body }) =>
    couriers.quoteCourier(ctx, params.id, body.courierId),
  )
  implement(api.bookCourier, async (ctx, { params, body }) => {
    await couriers.bookCourier(ctx, params.id, body.courierId, body.feeFils)
    return done
  })
  implement(api.cancelCourier, async (ctx, { params }) => {
    await couriers.cancelCourier(ctx, params.id)
    return done
  })
  implement(api.courierCosts, (ctx, { query }) => couriers.courierCosts(ctx, query))
  implement(api.checkCourierInvoice, (ctx, { params, body }) => couriers.checkInvoice(ctx, params.id, body))
  implement(api.deliveryState, async (ctx, { params, body }) => {
    await drivers.setState(
      ctx,
      params.id,
      body.state,
      body.reason || null,
      { name: body.proofName, fileId: body.proofFileId },
      body.anyway,
    )
    return done
  })
  implement(api.leave, async (ctx, { params, body }) => {
    await drivers.leave(ctx, params.id, body.orderIds, body.anyway)
    return done
  })
  implement(api.duty, async (ctx, { params, body }) => {
    await work.setDuty(ctx, params.id, body.on)
    return done
  })
  implement(api.giveFloat, async (ctx, { params, body }) => {
    await work.giveFloat(ctx, params.id, body.amountFils)
    return done
  })
  implement(api.driverPay, (ctx, { query }) => work.driverPay(ctx, query))
  implement(api.saveDriverSettings, async (ctx, { body }) => {
    await drivers.saveDriverSettings(ctx, body)
    return done
  })
  implement(api.handInCash, (ctx, { params, body }) => drivers.handInCash(ctx, params.id, body))
  implement(api.saveDriver, async (ctx, { params, body }) => {
    await drivers.saveDriver(ctx, params.id, body)
    return done
  })
  implement(api.kitCheck, async (ctx, { params }) => {
    await drivers.kitCheck(ctx, params.id)
    return done
  })
  implement(api.driverRules, (ctx) => drivers.driverRules(ctx))
  implement(api.saveDriverRules, async (ctx, { body }) => {
    await drivers.saveDriverRules(ctx, body)
    return done
  })
  implement(api.driverUsers, (ctx) => drivers.driverUsers(ctx))
  implement.public(api.track, async ({ services }, { params }) => {
    // The link says nothing about the company: find it from the token first.
    const row = await withSystem(services.db, (tx) =>
      tx
        .selectFrom('channels.delivery')
        .select(['companyId', 'branchId'])
        .where('trackingToken', '=', params.token)
        .executeTakeFirst(),
    )
    if (!row) throw notFound('Delivery')
    return runAs(services, { companyId: row.companyId, branchId: row.branchId, actor: SYSTEM_ACTOR }, (ctx) =>
      drivers.tracking(ctx, params.token),
    )
  })
}

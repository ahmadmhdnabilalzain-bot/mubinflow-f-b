import {
  customersApi,
  demosApi,
  leavingApi,
  licenceApi,
  operatorAuthApi,
  operatorStaffApi,
  resellerApi,
  statusApi,
  subscriptionApi,
  supportAccessApi,
  textsApi,
} from '@mubinflow/contracts'
import { isSupport } from '../../../platform/actor.ts'
import type { Implement } from '../../../platform/http.ts'
import { setSessionCookie } from '../../../platform/session.ts'
import { getBranch } from '../../identity/index.ts'
import { accountIn, asState } from '../application/account.ts'
import { chargeInvoice } from '../application/billing.ts'
import { ensureSeller, saveBooksLogin, saveSellerBusiness, sellerBusiness } from '../application/business.ts'
import * as customers from '../application/customers.ts'
import { demos, makeDemo } from '../application/demos.ts'
import * as leaving from '../application/leaving.ts'
import * as licence from '../application/licence.ts'
import * as notices from '../application/notices.ts'
import * as resellers from '../application/resellers.ts'
import * as ruleChanges from '../application/rule-changes.ts'
import { operatorEnrol, operatorLogin } from '../application/sign-in.ts'
import * as staff from '../application/staff.ts'
import * as subscriptions from '../application/subscriptions.ts'
import * as support from '../application/support.ts'
import * as texts from '../application/texts.ts'
import * as wholesale from '../application/wholesale.ts'
import { forStaff, onlyInCloud } from './staff-route.ts'

export function operatorRoutes(implement: Implement): void {
  const console = forStaff(implement)

  implement.public(operatorAuthApi.operatorLogin, (ctx, { body }) => {
    onlyInCloud(ctx.services.config.nodeKind)
    return operatorLogin(ctx, body)
  })
  implement.public(operatorAuthApi.operatorEnrol, (ctx, { body }) => {
    onlyInCloud(ctx.services.config.nodeKind)
    return operatorEnrol(ctx, body)
  })

  console(operatorStaffApi.operatorLogout, (ctx) => staff.signOut(ctx))
  console(operatorStaffApi.operatorMe, (ctx) => staff.me(ctx))
  console(operatorStaffApi.changeOperatorPassword, (ctx, { body }) => staff.changePassword(ctx, body))
  console(operatorStaffApi.listStaff, (ctx) => staff.listStaff(ctx))
  console(operatorStaffApi.createStaff, (ctx, { body }) => staff.createStaff(ctx, body))
  console(operatorStaffApi.updateStaff, (ctx, { params, body }) => staff.updateStaff(ctx, params.id, body))

  console(resellerApi.resellerStatement, (ctx, { params }) => wholesale.statement(ctx, params.id))
  console(resellerApi.setResellerShare, (ctx, { params, body }) =>
    wholesale.setShare(ctx, params.id, body.sharePercent),
  )
  console(resellerApi.billReseller, (ctx, { params }) => wholesale.billReseller(ctx, params.id))
  console(resellerApi.recordResellerPayment, (ctx, { params, body }) =>
    wholesale.recordResellerPayment(ctx, params.id, body),
  )
  console(resellerApi.listResellers, (ctx) => resellers.listResellers(ctx))
  console(resellerApi.createReseller, (ctx, { body }) => resellers.createReseller(ctx, body))
  console(resellerApi.endReseller, (ctx, { params }) => resellers.endReseller(ctx, params.id))

  console(demosApi.demos, (ctx) => demos(ctx))
  console(demosApi.makeDemo, (ctx, { body }) => makeDemo(ctx, body.kind))

  console(customersApi.listCustomers, (ctx) => customers.listCustomers(ctx))
  console(customersApi.customer, (ctx, { params }) => customers.customer(ctx, params.id))
  console(customersApi.restoreDrills, (ctx) => customers.restoreDrills(ctx))
  console(customersApi.createCustomer, async (ctx, { body }) => {
    ctx.require('customers_create')
    const { id } = await customers.createCustomer(ctx.services, body, ctx.services.side)
    await customers.takeOn(ctx, id)
    await ctx.log('customer_created', { companyId: id })
    return { id }
  })
  console(customersApi.setCustomerPlan, (ctx, { params, body }) => customers.setPlan(ctx, params.id, body))
  console(customersApi.setCustomerTrial, (ctx, { params, body }) =>
    customers.setTrial(ctx, params.id, body.endsOn),
  )
  console(customersApi.suspendCustomer, (ctx, { params, body }) => customers.suspend(ctx, params.id, body))
  console(customersApi.unsuspendCustomer, (ctx, { params }) => customers.unsuspend(ctx, params.id))
  console(customersApi.openCharges, (ctx) => customers.openCharges(ctx))
  console(customersApi.billCustomer, (ctx, { params }) => customers.billCustomer(ctx, params.id))
  console(customersApi.recordPayment, (ctx, { params, body }) => customers.pay(ctx, params.id, body))
  console(customersApi.cancelCharge, (ctx, { params, body }) => customers.cancel(ctx, params.id, body))
  console(customersApi.operatorPlans, (ctx) => customers.listPlans(ctx))
  console(customersApi.savePlanPrice, (ctx, { params, body }) =>
    customers.savePlanPrice(ctx, params.code, body),
  )
  console(customersApi.sellerBusiness, async (ctx) =>
    sellerBusiness(ctx, (await licence.signingKey(ctx.services)).publicKey),
  )
  console(customersApi.saveBooksLogin, (ctx, { body }) => saveBooksLogin(ctx, body))
  console(customersApi.saveSellerBusiness, async (ctx, { body }) => {
    ctx.require('business')
    await ensureSeller(ctx.services, body, ctx.staff.resellerId)
    return saveSellerBusiness(ctx, body)
  })

  implement(subscriptionApi.accountState, async (ctx) => {
    const branch = await getBranch(ctx)
    const account = await accountIn(ctx.tx, ctx.services, ctx.now, branch.closingHour)
    return asState(account, {
      notices: await notices.current(ctx.tx, ctx.now),
      support: isSupport(ctx.actor),
    })
  })
  implement(supportAccessApi.supportAccess, (ctx) => support.supportAccess(ctx))
  implement(supportAccessApi.allowSupport, (ctx, { body }) => support.allowSupport(ctx, body))
  implement(supportAccessApi.endSupport, (ctx, { params }) => support.endSupport(ctx, params.id))

  console(customersApi.enterAccount, async (ctx, { params }, { request, reply }) => {
    const session = await customers.enterAccount(ctx, params.id)
    const secure = request.protocol === 'https'
    setSessionCookie(reply, 'user', session.token, new Date(session.expiresAt), secure)
    return session
  })

  implement(licenceApi.licence, (ctx) => licence.licenceState(ctx))
  implement(licenceApi.importLicence, (ctx, { body }) => licence.importLicence(ctx, body))
  console(customersApi.issueLicence, async (ctx, { body }) => {
    ctx.require('subscriptions')
    // A reseller writes licences for its own customers only.
    if (ctx.staff.resellerId) await customers.mustBeCustomer(ctx, body.installationId)
    const file = await licence.issueOffline(ctx.services, body)
    await ctx.log('licence_written', { details: { ...body } })
    return file
  })

  implement(leavingApi.closure, (ctx) => leaving.closure(ctx))
  implement(leavingApi.leave, (ctx, { body }) => leaving.leave(ctx, body))
  implement(leavingApi.holdRecords, (ctx, { body }) => leaving.holdRecords(ctx, body.reason))
  implement(leavingApi.stay, (ctx) => leaving.stay(ctx))
  implement.public(statusApi.status, ({ services, now }) => notices.status(services, now))
  console(textsApi.checkedTexts, (ctx, { params }) => texts.checkedTexts(ctx, params.lang))
  console(textsApi.confirmTexts, (ctx, { params, body }) => texts.confirmTexts(ctx, params.lang, body))
  console(textsApi.unconfirmTexts, (ctx, { params, body }) =>
    texts.unconfirmTexts(ctx, params.lang, body.keys),
  )
  console(customersApi.rules, (ctx) => ruleChanges.listRules(ctx))
  console(customersApi.saveRule, (ctx, { params, body }) => ruleChanges.saveRule(ctx, params.id, body))
  console(customersApi.withdrawRule, (ctx, { params }) => ruleChanges.withdrawRule(ctx, params.id))
  implement(subscriptionApi.rulesForMe, (ctx) => ruleChanges.myRules(ctx))
  implement(subscriptionApi.confirmRule, async (ctx, { params, body }) => {
    await ruleChanges.confirmRule(ctx, params.id, body.branchId)
    return { ok: true as const }
  })
  console(customersApi.operatorNotices, (ctx) => notices.listNotices(ctx))
  console(customersApi.saveNotice, (ctx, { params, body }) => notices.saveNotice(ctx, params.id, body))
  console(customersApi.resolveNotice, (ctx, { params }) => notices.resolveNotice(ctx, params.id))

  implement(subscriptionApi.subscription, (ctx) => subscriptions.viewSubscription(ctx))
  implement(subscriptionApi.choosePlan, (ctx, { body }) => subscriptions.choosePlan(ctx, body))
  implement(subscriptionApi.pauseSubscription, (ctx, { body }) => subscriptions.pause(ctx, body))
  implement(subscriptionApi.chargeInvoice, (ctx, { params }) => chargeInvoice(ctx, params.id))
  implement(subscriptionApi.resumeSubscription, (ctx) => subscriptions.resume(ctx))
}

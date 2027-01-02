import { noticesApi } from '@mubinflow/contracts'
import { type AppModule, on } from '../module.ts'
import { runsCompanyWork } from '../responsibility.ts'
import { planNotice } from './plan.ts'
import { startNoticeDelivery } from './send.ts'
import { myNotices, saveChoice, saveQuiet, subscribe, unsubscribe } from './store.ts'

const ok = { ok: true as const }

/**
 * Alerts for people whose app is closed. Planned where the alert is raised when that server can send; a venue with a
 * cloud leaves both to the cloud, which plans them as the alerts arrive.
 */
export const noticesModule: AppModule = {
  name: 'notices',
  routes: (implement) => {
    implement(noticesApi.mine, (ctx) => myNotices(ctx))
    implement(noticesApi.saveChoice, async (ctx, { body }) => {
      await saveChoice(ctx, body)
      return ok
    })
    implement(noticesApi.saveQuiet, async (ctx, { body }) => {
      await saveQuiet(ctx, body)
      return ok
    })
    implement(noticesApi.subscribe, async (ctx, { body }) => {
      await subscribe(ctx, body)
      return ok
    })
    implement(noticesApi.unsubscribe, async (ctx, { body }) => {
      await unsubscribe(ctx, body.endpoint)
      return ok
    })
  },
  handlers: [
    on('identity.notification_raised', 'notices.plan', async (ctx, { notificationId }) => {
      if (await runsCompanyWork(ctx)) await planNotice(ctx, notificationId)
    }),
    on('sync.rows_arrived', 'notices.plan_arrived', async (ctx, { table, ids }) => {
      if (table !== 'platform.notification' || !(await runsCompanyWork(ctx))) return
      for (const id of ids) await planNotice(ctx, id)
    }),
  ],
  start: async (services) => startNoticeDelivery(services),
}

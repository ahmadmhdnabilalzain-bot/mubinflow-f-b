import { createHmac } from 'node:crypto'
import { inboxApi } from '@mubinflow/contracts'
import { normalisePhone } from '@mubinflow/core'
import type { DemoGuest } from './guests.ts'
import { at, type DemoVenue } from './venue.ts'

/** Calls and messages: the numbers are connected when the venue opens, so every booking is confirmed. */

const APP_SECRET = 'demo-app-secret'
const NUMBER_ID = '100000000000001'

export async function connectInbox({ owner, branchId }: DemoVenue): Promise<void> {
  const params = { branchId }
  await owner.call(inboxApi.saveAccount, {
    params,
    body: { channel: 'whatsapp', provider: 'test', phoneNumberId: NUMBER_ID, appSecret: APP_SECRET },
  })
  await owner.call(inboxApi.saveAccount, {
    params,
    body: { channel: 'sms', provider: 'test', senderId: 'PALM' },
  })
  await owner.call(inboxApi.saveSettings, {
    body: { chatBooking: true, menuUrl: 'https://example.com/palm-kitchen-menu' },
  })
}

const REPLIES = [
  {
    title: 'Parking',
    titleAr: 'المواقف',
    bodyEn: 'Parking is free for two hours in the Marina Walk car park.',
    bodyAr: 'المواقف مجانية لمدة ساعتين في مواقف ممشى المارينا.',
  },
  {
    title: 'Opening hours',
    titleAr: 'أوقات العمل',
    bodyEn: 'We are open from 12 noon until 1 am, every day.',
    bodyAr: 'نفتح يومياً من 12 ظهراً حتى 1 بعد منتصف الليل.',
  },
]

/** This morning: a few guests wrote and called, and not all of it has been answered. */
export async function talkToGuests(venue: DemoVenue, guests: DemoGuest[], today: string): Promise<void> {
  const { owner, app, clock } = venue
  const now = clock.now()
  const {
    items: [account],
  } = await owner.call(inboxApi.accounts, { params: { branchId: venue.branchId } })
  const hook = new URL(account?.webhookUrl ?? '').pathname
  for (const reply of REPLIES) {
    await owner.call(inboxApi.saveReply, { params: { id: crypto.randomUUID() }, body: reply })
  }

  let n = 0
  const writes = async (time: string, from: string, name: string, body: string) => {
    clock.moveTo(at(today, time))
    const raw = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: NUMBER_ID },
                contacts: [{ wa_id: from.replace('+', ''), profile: { name } }],
                messages: [
                  {
                    from: from.replace('+', ''),
                    id: `wamid.demo.${++n}`,
                    timestamp: String(Math.floor(clock.now().getTime() / 1_000)),
                    type: 'text',
                    text: { body },
                  },
                ],
              },
            },
          ],
        },
      ],
    })
    await app.http.inject({
      method: 'POST',
      url: hook,
      payload: raw,
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`,
      },
    })
    await venue.settle()
  }
  const threadOf = async (phone: string) => (await owner.call(inboxApi.start, { body: { phone } })).id
  const phoneOf = (name: string) =>
    normalisePhone(guests.find((g) => g.name === name)?.phone ?? '') ?? '+971500000000'

  await writes('09:10', phoneOf('James Carter'), 'James Carter', 'Can we have the terrace on Friday?')
  const james = await threadOf(phoneOf('James Carter'))
  clock.moveTo(at(today, '09:25'))
  await owner.call(inboxApi.reply, {
    params: { id: james },
    body: { text: 'Of course, James. I have kept a table outside for you.' },
  })
  await owner.call(inboxApi.note, {
    params: { id: james },
    body: { text: 'Business dinner. Ask Ravi to serve.' },
  })

  await writes('10:05', phoneOf('فاطمة الزعابي'), 'فاطمة الزعابي', 'صباح الخير، هل يوجد كرسي أطفال؟')
  await writes('10:40', '+971529998877', 'Maria', 'Do you do birthday cakes? It is for ten people.')

  clock.moveTo(at(today, '11:15'))
  await owner.call(inboxApi.incomingCall, { body: { phone: '+971561234567', missed: true } })
  clock.moveTo(at(today, '11:32'))
  await owner.call(inboxApi.incomingCall, { body: { phone: phoneOf('Sara Haddad'), missed: true } })
  clock.moveTo(now)
  await venue.settle()
}

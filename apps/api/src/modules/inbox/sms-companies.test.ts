import { describe, expect, it } from 'vitest'
import type { Answer, Request, Transport } from '../../platform/connectors/connector.ts'
import { SendError } from './infrastructure/providers.ts'
import { smsCompanies } from './infrastructure/sms/registry.ts'

/**
 * The same questions to every company that carries text messages, each answered by a stand-in written from the same
 * sources as its driver. It proves the driver is consistent with them, not that the company agrees.
 */
const STANDINS: Record<
  string,
  { values: Record<string, string>; took: unknown; refused: Answer; host: string }
> = {
  twilio: {
    values: { accountSid: 'AC123', authToken: 'secret-token' },
    took: { sid: 'SM1', status: 'queued' },
    refused: { status: 400, headers: {}, text: '{"code":21211,"message":"Invalid To"}' },
    host: 'api.twilio.com',
  },
  unifonic: {
    values: { appSid: 'secret-token' },
    took: { success: 'true', data: { MessageID: 'U1' } },
    // It says no with a 200.
    refused: { status: 200, headers: {}, text: '{"success":"false","errorCode":"ER-03"}' },
    host: 'el.cloud.unifonic.com',
  },
  infobip: {
    values: { baseUrl: 'https://abc.api.infobip.com', apiKey: 'secret-token' },
    took: { bulkId: 'b', messages: [{ messageId: 'I1', status: { groupName: 'PENDING' } }] },
    refused: {
      status: 200,
      headers: {},
      text: '{"messages":[{"messageId":"x","status":{"groupName":"REJECTED"}}]}',
    },
    host: 'abc.api.infobip.com',
  },
  messente: {
    values: { username: 'u', password: 'secret-token' },
    took: { omnimessage_id: 'o', messages: [{ message_id: 'M1' }] },
    refused: { status: 400, headers: {}, text: '{"errors":[{"code":"102"}]}' },
    host: 'api.messente.com',
  },
  http: {
    values: { url: 'https://sms.example.com/send', accessToken: 'secret-token' },
    took: { id: 'H1' },
    refused: { status: 401, headers: {}, text: '' },
    host: 'sms.example.com',
  },
}

const message = { to: '+971501234567', text: 'Your table is ready', sender: 'PALM' }

function network(answer: () => Answer | Promise<Answer>) {
  const calls: { url: URL; request: Request }[] = []
  const send: Transport = async (url, request) => {
    calls.push({ url: new URL(url), request })
    return answer()
  }
  return { calls, send }
}

describe.each(smsCompanies.map((c) => [c.id, c] as const))('%s', (id, company) => {
  const standin = STANDINS[id]
  if (!standin) throw new Error(`No stand-in for ${id}`)
  const taken = () => ({ status: 200, headers: {}, text: JSON.stringify(standin.took) })

  it('declares its account, its sources, and that it was never tried', () => {
    expect(company.fields.length).toBeGreaterThan(0)
    expect(company.fields.some((f) => f.secret)).toBe(true)
    expect(company.sources.length).toBeGreaterThan(0)
    expect(company.confirmed).toBe(false)
    expect(Object.keys(standin.values).sort()).toEqual(company.fields.map((f) => f.key).sort())
  })

  it('sends to the company and nowhere else, with the sender, the number and the words', async () => {
    const net = network(taken)
    const { providerId } = await company.connect(standin.values, net.send).send(message)
    expect(providerId).not.toBe('')
    expect(net.calls).toHaveLength(1)
    const [{ url, request } = { url: new URL('https://x'), request: {} as Request }] = net.calls
    expect([url.protocol, url.host]).toEqual(['https:', standin.host])
    const sent = decodeURIComponent((request.body ?? '').replaceAll('+', ' '))
    expect(sent).toContain('Your table is ready')
    expect(sent).toContain('PALM')
    expect(sent.replaceAll(' ', '')).toContain('971501234567')
    expect(url.href).not.toContain('secret-token')
  })

  it('takes a refusal as a refusal', async () => {
    const net = network(() => standin.refused)
    await expect(company.connect(standin.values, net.send).send(message)).rejects.toBeInstanceOf(SendError)
  })

  it('does not call a broken or missing answer a sent message where an id is due', async () => {
    const broken = network(() => ({ status: 502, headers: {}, text: '<html>Bad gateway</html>' }))
    await expect(company.connect(standin.values, broken.send).send(message)).rejects.toBeInstanceOf(SendError)
    const silent = network(() => Promise.reject(new Error('timed out')))
    await expect(company.connect(standin.values, silent.send).send(message)).rejects.toThrow('timed out')
    expect(silent.calls).toHaveLength(1)
  })
})

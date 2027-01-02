import { createHash, createHmac } from 'node:crypto'
import { field, json, ok } from '../../connectors/connector.ts'
import type { EmailCompany } from '../company.ts'
import { EmailError } from '../sender.ts'
import { mimeMessage } from '../smtp.ts'

const sha = (value: string) => createHash('sha256').update(value).digest('hex')
const mac = (key: string | Buffer, value: string) => createHmac('sha256', key).update(value).digest()

/** AWS Signature Version 4 for one POST with a JSON body. */
export function signSes(
  account: { region: string; accessKeyId: string; secretKey: string },
  path: string,
  body: string,
  now: Date,
): Record<string, string> {
  const host = `email.${account.region}.amazonaws.com`
  const at = now.toISOString().replace(/[-:]|\.\d{3}/g, '')
  const day = at.slice(0, 8)
  const headers = { 'content-type': 'application/json', host, 'x-amz-date': at }
  const signed = Object.keys(headers).join(';')
  const canonical = [
    'POST',
    path,
    '',
    ...Object.entries(headers).map(([k, v]) => `${k}:${v}`),
    '',
    signed,
    sha(body),
  ].join('\n')
  const scope = `${day}/${account.region}/ses/aws4_request`
  const toSign = ['AWS4-HMAC-SHA256', at, scope, sha(canonical)].join('\n')
  const key = [day, account.region, 'ses', 'aws4_request'].reduce<string | Buffer>(
    (k, part) => mac(k, part),
    `AWS4${account.secretKey}`,
  )
  return {
    'content-type': 'application/json',
    'x-amz-date': at,
    authorization: `AWS4-HMAC-SHA256 Credential=${account.accessKeyId}/${scope}, SignedHeaders=${signed}, Signature=${mac(key, toSign).toString('hex')}`,
  }
}

const company: EmailCompany = {
  id: 'ses',
  name: { en: 'Amazon SES', ar: 'Amazon SES' },
  fields: [
    field('region', 'Region', 'المنطقة', { hint: { en: 'Such as me-central-1.', ar: 'مثل me-central-1.' } }),
    field('accessKeyId', 'Access key ID', 'معرّف مفتاح الوصول'),
    field('secretKey', 'Secret access key', 'مفتاح الوصول السري', { secret: true }),
  ],
  abilities: ['send', 'attachments'],
  confirmed: false,
  sources: ['npm @aws-sdk/client-sesv2 3.1200.0 and @smithy/signature-v4 5.8.0, read 2027-01-02'],
  connect({ region = '', accessKeyId = '', secretKey = '' }, { send, now }) {
    return {
      async send(email) {
        // The region becomes part of the address, so it is nothing but a region.
        if (!/^[a-z]{2}(-[a-z]+)+-\d$/.test(region)) throw new EmailError('bad_region')
        const path = '/v2/email/outbound-emails'
        // The whole message, so that attachments and Arabic go as with any server.
        const raw = Buffer.from(mimeMessage(email, crypto.randomUUID(), now)).toString('base64')
        const body = JSON.stringify({
          FromEmailAddress: email.from,
          Destination: { ToAddresses: [email.to] },
          Content: { Raw: { Data: raw } },
        })
        const answer = await send(`https://email.${region}.amazonaws.com${path}`, {
          method: 'POST',
          headers: signSes({ region, accessKeyId, secretKey }, path, body, now),
          body,
        })
        if (!ok(answer)) throw new EmailError(String(answer.status))
        const id = json(answer).MessageId
        if (typeof id !== 'string') throw new EmailError('no_id')
        return { providerId: id }
      },
    }
  },
}
export default company

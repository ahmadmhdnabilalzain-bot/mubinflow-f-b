import { z } from 'zod'
import { field, form, json, ok, type Transport } from '../../../../../platform/connectors/connector.ts'
import type { ReviewCompany } from '../site.ts'

const STARS = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 } as const

const Review = z.object({
  reviewId: z.string().min(1).max(500),
  reviewer: z
    .object({ displayName: z.string().max(200).optional(), isAnonymous: z.boolean().optional() })
    .optional(),
  starRating: z.enum(['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE']),
  comment: z.string().optional(),
  createTime: z.iso.datetime({ offset: true }),
  reviewReply: z.object({ comment: z.string(), updateTime: z.iso.datetime({ offset: true }) }).optional(),
})

const ID = /^[A-Za-z0-9_-]{1,100}$/

function client(values: Record<string, string>, send: Transport) {
  let token = ''
  const signIn = async () => {
    if (token) return token
    const answer = await send('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form({
        grant_type: 'refresh_token',
        client_id: values.clientId ?? '',
        client_secret: values.clientSecret ?? '',
        refresh_token: values.refreshToken ?? '',
      }),
    })
    const got = json(answer).access_token
    if (!ok(answer) || typeof got !== 'string') throw new Error(`Google refused the key (${answer.status})`)
    token = got
    return token
  }
  return async (method: 'GET' | 'PUT', path: string, body?: object) => {
    const { accountId = '', locationId = '' } = values
    // Both become part of the address, so they are nothing but numbers and names.
    if (!ID.test(accountId) || !ID.test(locationId)) throw new Error('The account or location ID is not one')
    const answer = await send(
      `https://mybusiness.googleapis.com/v4/accounts/${accountId}/locations/${locationId}/reviews${path}`,
      {
        method,
        headers: {
          authorization: `Bearer ${await signIn()}`,
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      },
    )
    if (!ok(answer)) throw new Error(`Google answered ${answer.status}`)
    return json(answer)
  }
}

const company: ReviewCompany = {
  id: 'google',
  name: { en: 'Google reviews', ar: 'تقييمات Google' },
  fields: [
    field('clientId', 'OAuth client ID', 'معرّف عميل OAuth'),
    field('clientSecret', 'OAuth client secret', 'سر عميل OAuth', { secret: true }),
    field('refreshToken', 'Refresh token', 'رمز التحديث', { secret: true }),
    field('accountId', 'Business Profile account ID', 'معرّف حساب الملف التجاري'),
    field('locationId', 'Location ID', 'معرّف الموقع'),
  ],
  abilities: ['read', 'reply'],
  confirmed: false,
  note: {
    en: 'Google must first approve your project for the Business Profile APIs. The business must be verified.',
    ar: 'يجب أن توافق Google أولاً على مشروعكم لاستخدام واجهات الملف التجاري، وأن يكون النشاط موثّقاً.',
  },
  sources: [
    'developers.google.com/my-business reference v4 accounts.locations.reviews (list, updateReply), seen only as search summaries 2027-01-02: the site cannot be opened from here',
    'No official client library with these methods was found',
  ],
  connect(values, { send }) {
    const call = client(values, send)
    return {
      async list() {
        const answer = await call('GET', '?pageSize=50&orderBy=updateTime%20desc')
        // A place with no reviews answers with nothing at all.
        const reviews = z.array(Review).parse(answer.reviews ?? [])
        return reviews.map((r) => ({
          id: r.reviewId,
          author: r.reviewer?.isAnonymous ? null : (r.reviewer?.displayName ?? null),
          rating: STARS[r.starRating],
          comment: r.comment?.slice(0, 4000) ?? null,
          at: r.createTime,
          reply: r.reviewReply ? { text: r.reviewReply.comment, at: r.reviewReply.updateTime } : null,
        }))
      },
      async reply(reviewId, text) {
        if (!ID.test(reviewId)) throw new Error('Not a review of theirs')
        await call('PUT', `/${reviewId}/reply`, { comment: text })
      },
    }
  },
}
export default company

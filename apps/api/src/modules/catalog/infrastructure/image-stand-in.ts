/**
 * Answers as fal.ai and Google do, for tests: the same addresses, headers and shapes, with the picture the test
 * gives. Nothing leaves the machine.
 */
export interface PictureAsked {
  provider: 'fal' | 'gemini'
  model: string
  key: string
  prompt: string
  count: number
  /** Whether a photo was sent along. */
  photo: boolean
}

export type PictureReply = { pictures: Buffer[] } | { status: number } | { refused: true } | { down: true }

export function pictureStandIn(reply: (asked: PictureAsked) => PictureReply) {
  const asked: PictureAsked[] = []
  const queued = new Map<string, Buffer[]>()
  const files = new Map<string, Buffer>()
  const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })
  const take = (request: PictureAsked) => {
    asked.push(request)
    const r = reply(request)
    if ('down' in r) throw new TypeError('fetch failed')
    return r
  }

  const fetcher = (async (url: string, init?: { headers?: Record<string, string>; body?: string }) => {
    if (url.includes('generativelanguage.googleapis.com')) {
      const body = JSON.parse(init?.body ?? '{}')
      const parts = body.contents[0].parts as { text?: string; inlineData?: unknown }[]
      const r = take({
        provider: 'gemini',
        model: decodeURIComponent(/models\/([^:]+):/.exec(url)?.[1] ?? ''),
        key: init?.headers?.['x-goog-api-key'] ?? '',
        prompt: parts[0]?.text ?? '',
        count: 1,
        photo: parts.some((p) => p.inlineData),
      })
      if ('status' in r) return json({ error: {} }, r.status)
      if ('refused' in r) return json({ promptFeedback: { blockReason: 'SAFETY' } })
      const picture = r.pictures[0] as Buffer
      return json({
        candidates: [
          {
            finishReason: 'STOP',
            content: { parts: [{ inlineData: { mimeType: 'image/png', data: picture.toString('base64') } }] },
          },
        ],
      })
    }
    if (url.startsWith('https://v3.fal.media/')) {
      const file = files.get(url)
      return file ? new Response(new Uint8Array(file)) : json({}, 404)
    }
    const key = (init?.headers?.authorization ?? '').replace('Key ', '')
    const request = /\/requests\/([^/]+)(\/status)?$/.exec(url)
    if (!request) {
      const body = JSON.parse(init?.body ?? '{}')
      const r = take({
        provider: 'fal',
        model: url.replace('https://queue.fal.run/', ''),
        key,
        prompt: body.prompt,
        count: body.num_images,
        photo: typeof body.image_url === 'string',
      })
      if ('status' in r) return json({ detail: 'no' }, r.status)
      if ('refused' in r) return json({ detail: 'refused' }, 422)
      const id = `req-${asked.length}`
      queued.set(id, r.pictures)
      return json({ request_id: id })
    }
    const [, id = '', status] = request
    if (status) return json({ status: 'COMPLETED' })
    return json({
      images: (queued.get(id) ?? []).map((picture, i) => {
        const address = `https://v3.fal.media/files/${id}-${i}.jpg`
        files.set(address, picture)
        return { url: address }
      }),
    })
  }) as unknown as typeof fetch
  return { fetcher, asked }
}

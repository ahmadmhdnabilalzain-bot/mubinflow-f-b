import { describe, expect, it } from 'vitest'
import { CLAUDE_URL, claudeReader, parsePractice, practiceReader, ReadError } from './bill-reader.ts'

const answer = {
  is_bill: true,
  supplier_name: 'Gulf Foods',
  supplier_trn: null,
  invoice_number: 'A-7',
  invoice_date: '2027-01-02',
  net_total: 180,
  vat_total: 9,
  grand_total: 189,
  lines: [{ description: 'Chicken', quantity: 10, unit: 'kg', net_amount: 180, vat_amount: 9 }],
}

/** Stands in for the network: remembers what was asked and answers as the API does. */
function api(body: object, status = 200) {
  const asked: { url: string; headers: Record<string, string>; body: Record<string, never> }[] = []
  const fetcher = (async (url: string, init: RequestInit) => {
    asked.push({ url, headers: init.headers as never, body: JSON.parse(String(init.body)) })
    return new Response(JSON.stringify(body), { status })
  }) as typeof fetch
  return { asked, reader: claudeReader('test-key', fetcher) }
}
const done = (value: object) => ({
  stop_reason: 'end_turn',
  content: [{ type: 'text', text: JSON.stringify(value) }],
})
const picture = { data: Buffer.from('abc'), mime: 'image/webp' }

describe('the Claude reader', () => {
  it('sends the document with a strict schema and gives back what is printed', async () => {
    const { asked, reader } = api(done(answer))
    await expect(reader.read(picture)).resolves.toMatchObject({
      number: 'A-7',
      totalAed: 189,
      lines: [{ text: 'Chicken', quantity: 10, netAed: 180 }],
    })
    expect(asked[0]?.url).toBe(CLAUDE_URL)
    expect(asked[0]?.headers['x-api-key']).toBe('test-key')
    const sent = JSON.stringify(asked[0]?.body)
    expect(sent).toContain(
      '"type":"image","source":{"type":"base64","media_type":"image/webp","data":"YWJj"}',
    )
    expect(sent).toContain('"additionalProperties":false')
    await reader.read({ data: Buffer.from('%PDF'), mime: 'application/pdf' })
    expect(JSON.stringify(asked[1]?.body)).toContain('"type":"document"')
  })

  it.each([
    [done({ ...answer, is_bill: false }), 200, 'not_a_bill'],
    [{ stop_reason: 'refusal', content: [] }, 200, 'refusal'],
    [{ stop_reason: 'max_tokens', content: [] }, 200, 'max_tokens'],
    [{}, 401, 'wrong_key'],
    [{}, 529, 'provider_529'],
  ])('says why it could not read', async (body, status, code) => {
    await expect(api(body, status).reader.read(picture)).rejects.toMatchObject({ code })
  })
})

describe('the practice reader', () => {
  it('reads its own simple form, and answers a picture with the example', async () => {
    const read = parsePractice('Number: X1\nLine: Rice | 5 | kg | 1,000.50 | \nTotal: 1000.50')
    expect(read).toMatchObject({ number: 'X1', totalAed: 1000.5, supplierName: null })
    expect(read.lines).toEqual([{ text: 'Rice', quantity: 5, unit: 'kg', netAed: 1000.5, vatAed: null }])
    await expect(practiceReader.read(picture)).resolves.toMatchObject({ number: 'PRACTICE-1' })
    expect(() => parsePractice('hello')).toThrow(ReadError)
  })
})
